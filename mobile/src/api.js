import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { logEvent } from "./logbuffer";

// The server address is configured at runtime from the login screen and stored
// in AsyncStorage, so the SAME build can target any server. Its default is the
// company server (app.json extra.API_URL, checked in the APK by android.yml),
// pre-filled on the login screen; EXPO_PUBLIC_API_URL overrides it in dev.
const ENV_DEFAULT =
  process.env.EXPO_PUBLIC_API_URL || Constants.expoConfig?.extra?.API_URL || "";
const BASE_KEY = "chat_api_base";

// In-memory, read synchronously by request()/socket; hydrated from storage at
// startup via loadApiBaseUrl() (AsyncStorage is async).
let currentBaseUrl = ENV_DEFAULT;

export function normalizeBaseUrl(raw) {
  let s = (raw || "").trim();
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s.replace(/\/+$/, "");
}

export function getApiBaseUrl() {
  return currentBaseUrl;
}

export function getDefaultBaseUrl() {
  return ENV_DEFAULT;
}

// Call once at startup, before any authenticated request.
export async function loadApiBaseUrl() {
  try {
    const stored = await AsyncStorage.getItem(BASE_KEY);
    const n = normalizeBaseUrl(stored);
    if (n) currentBaseUrl = n;
  } catch {}
  return currentBaseUrl;
}

export async function setApiBaseUrl(url) {
  const n = normalizeBaseUrl(url);
  currentBaseUrl = n || ENV_DEFAULT;
  try {
    if (n) await AsyncStorage.setItem(BASE_KEY, n);
    else await AsyncStorage.removeItem(BASE_KEY);
  } catch {}
  return currentBaseUrl;
}

// Hard ceiling on any single request. Without it, an unreachable "black hole"
// server (no RST, just a hanging TCP connect — dropped VPN, unroutable IP, Wi-Fi
// off) leaves fetch() pending until the OS TCP timeout, which can be minutes and
// is what froze the cold-start splash (issue #42).
const REQUEST_TIMEOUT_MS = 10000;
const LIST_TIMEOUT_MS = 25000;

// fetch() with a hard timeout. We use AbortController (universally available in
// RN) rather than AbortSignal.timeout() which isn't on every Hermes runtime.
async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  if (!timeoutMs) timeoutMs = REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Reachability probe for the "Tester" button on the login screen.
// Returns the full /health payload so the caller can also inspect needsBootstrap.
export async function pingServer(url) {
  const base = normalizeBaseUrl(url) || currentBaseUrl;
  if (!base) throw new Error("adresse vide");
  let res;
  try {
    res = await fetchWithTimeout(`${base}/health`, { method: "GET" });
  } catch {
    throw new Error("délai dépassé ou injoignable");
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json().catch(() => ({}));
  if (!data || data.ok !== true) throw new Error("réponse inattendue");
  return data;
}

const TOKEN_KEY = "chat_token";
let cachedToken = null;

export async function getToken() {
  if (cachedToken) return cachedToken;
  cachedToken = await AsyncStorage.getItem(TOKEN_KEY);
  return cachedToken;
}
export async function setToken(t) {
  cachedToken = t || null;
  if (t) await AsyncStorage.setItem(TOKEN_KEY, t);
  else await AsyncStorage.removeItem(TOKEN_KEY);
}

// Turn a server error payload into a human-readable string. Most endpoints
// return { error: "some_code" }, but Zod validation failures return a
// flatten() object ({ formErrors, fieldErrors }) — an object that, if handed
// straight to `new Error()`, stringifies to the useless "[object Object]".
// Pull the first real message out of either shape (fields first, then form),
// falling back to the HTTP status text.
export function errorMessage(error, fallback) {
  if (typeof error === "string" && error) return error;
  if (error && typeof error === "object") {
    const fieldMsg = Object.values(error.fieldErrors || {})
      .flat()
      .find((m) => typeof m === "string" && m);
    if (fieldMsg) return fieldMsg;
    const formMsg = (error.formErrors || []).find((m) => typeof m === "string" && m);
    if (formMsg) return formMsg;
  }
  return fallback;
}

async function request(path, { method = "GET", body, auth = true, timeoutMs } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let res;
  try {
    res = await fetchWithTimeout(
      `${getApiBaseUrl()}${path}`,
      {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      },
      timeoutMs
    );
  } catch (e) {
    // No HTTP response: timeout (abort) or transport failure. Flag it so callers
    // can distinguish "server unreachable" from an auth rejection and avoid
    // destroying a still-valid session over a transient network blip (#42).
    logEvent("error", `API network error ${method} ${path}: ${e?.message || e}`);
    throw Object.assign(new Error("Serveur injoignable"), { network: true, cause: e });
  }
  const text = await res.text();
  let data = {};
  try {
    if (text) data = JSON.parse(text);
  } catch (e) {
    // Pas du JSON : page d'erreur d'un proxy (502 pendant un redéploiement),
    // ancien serveur sans la route (404), portail Wi-Fi… L'état HTTP est joint
    // sous `httpStatus`, pas `status` : `status` reste celui d'une réponse du
    // serveur du chat (runBootstrap efface la session sur son 401/403, pas sur
    // celui d'un proxy).
    throw Object.assign(e, { httpStatus: res.status });
  }
  // Carry the HTTP status so callers can react to 401/403 specifically.
  if (!res.ok) {
    const message = errorMessage(data.error, res.statusText);
    logEvent("warn", `API ${res.status} ${method} ${path}${message ? ` (${message})` : ""}`);
    throw Object.assign(new Error(message), { data, status: res.status });
  }
  return data;
}

export async function uploadFile(file) {
  // file: web -> Blob/File ; native -> { uri, name, type }
  const fd = new FormData();
  fd.append("file", file);
  const token = await getToken();
  const res = await fetch(`${getApiBaseUrl()}/uploads`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: fd,
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(errorMessage(data.error, res.statusText)), { data });
  return data.attachment;
}

export function attachmentUrl(id) {
  return `${getApiBaseUrl()}/uploads/${id}?token=${encodeURIComponent(cachedToken || "")}`;
}

export const api = {
  get url() {
    return getApiBaseUrl();
  },
  register: (body) => request("/auth/register", { method: "POST", body, auth: false }),
  login: (body) => request("/auth/login", { method: "POST", body, auth: false }),
  me: () => request("/auth/me"),
  // Connexion Keycloak (SSO) : déroulé dans src/sso.js. `config` dit si le
  // serveur la propose et si le mot de passe reste permis (valeur effective).
  ssoConfig: () => request("/auth/sso/config", { auth: false }),
  // `link` (« Relier mon compte Keycloak ») : envoyée avec le jeton de la
  // session, le seul compte auquel la connexion pourra mener. Sans `link`
  // (écran de connexion) : ni jeton, ni `link`.
  ssoStart: (returnTo, client, { link = false } = {}) =>
    request("/auth/sso/start", {
      method: "POST",
      body: link ? { returnTo, client, link: true } : { returnTo, client },
      auth: !!link,
    }),
  ssoExchange: (loginId, code, secret) =>
    request("/auth/sso/exchange", {
      method: "POST",
      body: { loginId, code, secret },
      auth: false,
    }),
  version: () => request("/version", { auth: false }),
  updateProfile: (body) => request("/auth/me", { method: "PATCH", body }),
  forgotPassword: (emailOrUsername) =>
    request("/auth/forgot-password", {
      method: "POST",
      body: { emailOrUsername },
      auth: false,
    }),
  getPasswordReset: (token) =>
    request(`/auth/password-reset/${encodeURIComponent(token)}`, { auth: false }),
  resetPassword: (token, password) =>
    request("/auth/reset-password", {
      method: "POST",
      body: { token, password },
      auth: false,
    }),
  listAdminUsers: ({ page = 1, pageSize = 50, q = "" } = {}) => {
    const params = new URLSearchParams();
    if (page > 1) params.set("page", String(page));
    if (pageSize !== 50) params.set("pageSize", String(pageSize));
    if (q) params.set("q", q);
    const qs = params.toString();
    return request(`/auth/users${qs ? `?${qs}` : ""}`);
  },
  search: ({ q, channelId, limit } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (channelId) params.set("channelId", channelId);
    if (limit) params.set("limit", String(limit));
    return request(`/search?${params.toString()}`);
  },
  patchUser: (id, patch) =>
    request(`/auth/users/${encodeURIComponent(id)}`, { method: "PATCH", body: patch }),
  transferOwnership: (targetUserId) =>
    request("/auth/transfer-ownership", { method: "POST", body: { targetUserId } }),
  createInvitation: (email) =>
    request("/auth/invitations", { method: "POST", body: { email } }),
  listInvitations: () => request("/auth/invitations"),
  getInvitation: (token) =>
    request(`/auth/invitations/${encodeURIComponent(token)}`, { auth: false }),
  setDnd: (minutes) => request("/auth/dnd", { method: "POST", body: { minutes } }),
  setDndSchedule: (enabled, start, end) =>
    request("/auth/dnd-schedule", { method: "POST", body: { enabled, start, end } }),
  listUsers: (q) => request(`/users${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  // Listes plus lourdes (jusqu'à 200 messages) : plus de marge que les 10 s par
  // défaut sur un réseau lent, l'écran montrant un chargement pendant ce temps.
  listChannels: () => request("/channels", { timeoutMs: LIST_TIMEOUT_MS }),
  createChannel: (body) => request("/channels", { method: "POST", body }),
  publicChannels: (q) =>
    request(`/channels/public${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  joinChannel: (id) => request(`/channels/${id}/join`, { method: "POST" }),
  addMembers: (id, userIds) =>
    request(`/channels/${id}/members`, { method: "POST", body: { userIds } }),
  leaveChannel: (id) => request(`/channels/${id}/leave`, { method: "POST" }),
  removeMember: (id, userId) =>
    request(`/channels/${id}/members/${userId}`, { method: "DELETE" }),
  openDm: (userIds) => request("/channels/dm", { method: "POST", body: { userIds } }),
  messages: (channelId) =>
    request(`/channels/${channelId}/messages`, { timeoutMs: LIST_TIMEOUT_MS }),
  react: (id, emoji) =>
    request(`/channels/messages/${id}/reactions`, { method: "POST", body: { emoji } }),
  editMessage: (id, body) =>
    request(`/channels/messages/${id}`, { method: "PATCH", body: { body } }),
  deleteMessage: (id) => request(`/channels/messages/${id}`, { method: "DELETE" }),
  // Sondages (salons seulement). La création renvoie { message } ; les trois
  // autres renvoient { messageId, channelId, poll }, comme l'évènement
  // `poll:update` diffusé au salon.
  createPoll: ({ channelId, question, options, multiple, allowAddOptions }) =>
    request("/polls", {
      method: "POST",
      body: { channelId, question, options, multiple, allowAddOptions },
    }),
  // Remplace les votes de l'appelant par `optionIds` (vide : retire son vote).
  votePoll: (pollId, optionIds) =>
    request(`/polls/${encodeURIComponent(pollId)}/votes`, {
      method: "PUT",
      body: { optionIds },
    }),
  addPollOption: (pollId, text) =>
    request(`/polls/${encodeURIComponent(pollId)}/options`, { method: "POST", body: { text } }),
  closePoll: (pollId) =>
    request(`/polls/${encodeURIComponent(pollId)}/close`, { method: "POST" }),
  scheduled: (channelId) => request(`/channels/${channelId}/scheduled`),
  deleteScheduled: (id) => request(`/channels/scheduled/${id}`, { method: "DELETE" }),
  updateScheduled: (id, body) =>
    request(`/channels/scheduled/${id}`, { method: "PATCH", body }),
  registerPushToken: (token, platform) =>
    request("/auth/push-token", { method: "POST", body: { token, platform } }),
  removePushToken: (token) =>
    request("/auth/push-token", { method: "DELETE", body: { token } }),
  // Bug reports: any user can file one; admins consult/triage them.
  reportBug: (body) => request("/bug-reports", { method: "POST", body }),
  listBugReports: ({ page = 1, pageSize = 30, status = "" } = {}) => {
    const params = new URLSearchParams();
    if (page > 1) params.set("page", String(page));
    if (pageSize !== 30) params.set("pageSize", String(pageSize));
    if (status) params.set("status", status);
    const qs = params.toString();
    return request(`/bug-reports${qs ? `?${qs}` : ""}`);
  },
  updateBugReport: (id, status) =>
    request(`/bug-reports/${encodeURIComponent(id)}`, { method: "PATCH", body: { status } }),
  deleteBugReport: (id) =>
    request(`/bug-reports/${encodeURIComponent(id)}`, { method: "DELETE" }),
  // GIF picker (GIPHY proxied server-side). Empty q → trending.
  gifSearch: ({ q = "", pos = 0 } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (pos) params.set("pos", String(pos));
    const qs = params.toString();
    return request(`/gifs/search${qs ? `?${qs}` : ""}`);
  },
  importGif: (url) => request("/gifs/import", { method: "POST", body: { url } }),
};
