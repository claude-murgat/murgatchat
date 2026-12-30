import type { ZodType } from "zod";
import type {
  Attachment,
  Channel,
  Message,
  NotifyLevel,
  PollUpdateEvent,
  SalonRole,
  SearchResult,
  SsoConfig,
  SsoDirectory,
  SsoStartResponse,
  User,
} from "./types.ts";
import { isTauri, openExternal } from "./desktop.ts";
import { logEvent } from "./logbuffer.ts";
import { MessagesResponseSchema, SsoDirectorySchema } from "../../shared/contracts.ts";

// The server address is configurable at runtime from the login screen and
// persisted in localStorage, so the same build can point at any server.
// Default precedence:
//   1. VITE_API_URL baked at build time: the Docker web image (compose) and the
//      desktop builds (desktop-build.yml: the company server), pre-filled on the
//      login screen and still editable there
//   2. localhost:4000 ONLY during local dev (`vite dev`)
//   3. otherwise empty: the address must be typed on the login screen.
const DEFAULT_API_URL =
  import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://localhost:4000" : "");
const API_BASE_KEY = "chat_api_base";

export function normalizeBaseUrl(raw: string | null | undefined) {
  let s = (raw || "").trim();
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s.replace(/\/+$/, "");
}

export function getDefaultBaseUrl() {
  return DEFAULT_API_URL;
}

export function getApiBaseUrl() {
  const stored =
    typeof localStorage !== "undefined" ? localStorage.getItem(API_BASE_KEY) : null;
  return normalizeBaseUrl(stored) || DEFAULT_API_URL;
}

export function setApiBaseUrl(url: string | null | undefined) {
  const normalized = normalizeBaseUrl(url);
  if (typeof localStorage !== "undefined") {
    if (normalized) localStorage.setItem(API_BASE_KEY, normalized);
    else localStorage.removeItem(API_BASE_KEY);
  }
  return normalized;
}

// Quick reachability probe for the "Tester" button on the login screen.
// Returns the full /health payload so the caller can also inspect needsBootstrap.
export async function pingServer(url: string | null | undefined) {
  const base = normalizeBaseUrl(url) || DEFAULT_API_URL;
  const res = await fetch(`${base}/health`, { method: "GET" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json().catch(() => ({}));
  if (!data || data.ok !== true) throw new Error("réponse inattendue");
  return data;
}

export function getToken() {
  return localStorage.getItem("chat_token");
}
export function setToken(t: string | null | undefined) {
  if (t) localStorage.setItem("chat_token", t);
  else localStorage.removeItem("chat_token");
}

// Turn a server error payload into a human-readable string. Most endpoints
// return { error: "some_code" }, but Zod validation failures return a
// flatten() object ({ formErrors, fieldErrors }) — an object that, if handed
// straight to `new Error()`, stringifies to the useless "[object Object]".
// Pull the first real message out of either shape (fields first, then form),
// falling back to the HTTP status text.
export function errorMessage(error: unknown, fallback: string): string {
  if (typeof error === "string" && error) return error;
  if (error && typeof error === "object") {
    // Le payload n'est pas typé à la source (JSON.parse) : on décrit ici la forme
    // d'un flatten() zod pour lire les deux tableaux sans élargir en `any`.
    const flat = error as { formErrors?: string[]; fieldErrors?: Record<string, string[]> };
    const fieldMsg = Object.values(flat.fieldErrors || ({} as Record<string, string[]>))
      .flat()
      .find((m) => typeof m === "string" && m);
    if (fieldMsg) return fieldMsg;
    const formMsg = (flat.formErrors || ([] as string[])).find(
      (m) => typeof m === "string" && m
    );
    if (formMsg) return formMsg;
  }
  return fallback;
}

interface RequestOptions {
  method?: string;
  /** Corps sérialisé en JSON — sa forme est propre à chaque endpoint. */
  body?: unknown;
  auth?: boolean;
  /** Délai maximal d'une lecture (GET), en ms ; sans effet sur les écritures. */
  timeoutMs?: number;
  /** Autre serveur que celui enregistré (adresse en cours de saisie à la connexion). */
  base?: string;
}

// Délai maximal des lectures (GET). Sans lui, une connexion morte — réveil de
// veille, changement de réseau, session TSE reprise, démarrage avant que le
// réseau soit prêt — laisse `fetch` en attente plusieurs minutes : la
// conversation restait sur « Chargement… » pour toujours. Même parade que
// l'appli mobile (mobile/src/api.js, fetchWithTimeout). Les écritures n'en ont
// pas : abandonnée côté client, une écriture peut avoir abouti côté serveur, et
// la rejouer la ferait deux fois.
export const GET_TIMEOUT_MS = 15_000;
// Listes plus lourdes (fil d'une conversation, liste des conversations) : de
// quoi passer sur un réseau lent avant de conclure à une panne.
export const LIST_TIMEOUT_MS = 25_000;

// Lecture abandonnée faute de réponse dans le délai : tracée (elle apparaît
// dans les journaux joints aux signalements), puis rejetée comme une panne
// réseau — les appelants la traitent déjà ainsi.
function timeoutError(path: string, ms: number) {
  logEvent("error", `API timeout GET ${path} after ${ms} ms`);
  return Object.assign(new Error(`Le serveur ne répond pas (${Math.round(ms / 1000)} s).`), {
    timeout: true,
  });
}

async function request(
  path: string,
  { method = "GET", body, auth = true, timeoutMs, base }: RequestOptions = {}
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  // Le délai couvre la requête ET la lecture du corps : une réponse qui
  // commence puis s'arrête au milieu reste, elle aussi, sans fin.
  const limit = method === "GET" ? (timeoutMs ?? GET_TIMEOUT_MS) : 0;
  const controller = limit ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), limit) : undefined;
  const timedOut = () => !!controller?.signal.aborted;
  try {
    let res;
    try {
      res = await fetch(`${base || getApiBaseUrl()}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller?.signal,
      });
    } catch (e) {
      if (timedOut()) throw timeoutError(path, limit);
      // Transport failure (offline, DNS, CORS). Breadcrumb the method+path only —
      // never the body — then rethrow for the caller to handle.
      logEvent(
        "error",
        `API network error ${method} ${path}: ${(e as { message?: string } | null)?.message || e}`
      );
      throw e;
    }
    let text;
    try {
      text = await res.text();
    } catch (e) {
      if (timedOut()) throw timeoutError(path, limit);
      throw e;
    }
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) {
      const message = errorMessage(data.error, res.statusText);
      logEvent("warn", `API ${res.status} ${method} ${path}${message ? ` (${message})` : ""}`);
      // Le statut permet à l'appelant de distinguer un refus (401) d'une panne.
      throw Object.assign(new Error(message), { data, status: res.status });
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function uploadFile(file: File | Blob) {
  const fd = new FormData();
  fd.append("file", file);
  const token = getToken();
  const res = await fetch(`${getApiBaseUrl()}/uploads`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: fd,
  });
  // Parse défensif : un upload trop lourd rejeté par un reverse-proxy (nginx
  // client_max_body_size) ou une passerelle revient en page d'erreur HTML, pas
  // en JSON — un res.json() aveugle jetterait « Unexpected token '<' » (l'erreur
  // que voyait le desktop). On tolère donc un corps non-JSON.
  let data;
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    // 413 (notre API ou un proxy) = fichier trop lourd ; normalise le code pour
    // que l'UI affiche un message clair même quand le corps n'est pas du JSON.
    if (res.status === 413 && !data.error) data.error = "file_too_large";
    throw Object.assign(new Error(errorMessage(data.error, res.statusText)), {
      data,
      status: res.status,
    });
  }
  return data.attachment;
}

export function attachmentUrl(id: string) {
  const token = getToken();
  return `${getApiBaseUrl()}/uploads/${id}?token=${encodeURIComponent(token || "")}`;
}

// Déclenche le téléchargement d'une pièce jointe (le serveur renvoie alors un
// Content-Disposition: attachment grâce à `&download=1`). Partagé par l'aperçu
// (AttachmentModal) et le bouton de téléchargement direct de la liste de messages,
// pour garder un seul comportement. Sous Tauri, la navigation http(s) de la
// webview est avalée (#43) : on route vers l'ouvreur système, qui laisse le
// navigateur de l'OS effectuer le téléchargement.
export function downloadAttachment(attachment: Attachment) {
  const downloadUrl = `${attachmentUrl(attachment.id)}&download=1`;
  if (isTauri()) {
    openExternal(downloadUrl);
    return;
  }
  const a = document.createElement("a");
  a.href = downloadUrl;
  a.download = attachment.filename || "";
  a.rel = "noreferrer";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// Donne un nom unique dans l'archive : deux pièces jointes peuvent partager le
// même nom de fichier, or zip.file() écraserait silencieusement l'entrée
// précédente. On suffixe « (2) », « (3) »… avant l'extension, comme un navigateur.
function uniqueArchiveName(used: Set<string>, name: string) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let i = 2;
  while (used.has(`${base} (${i})${ext}`)) i++;
  const unique = `${base} (${i})${ext}`;
  used.add(unique);
  return unique;
}

// Issue #566 : télécharge en une seule action toutes les pièces jointes d'un
// message qui en comporte plusieurs. Auparavant on enregistrait chaque fichier
// séparément, ce qui ouvrait une boîte de dialogue d'enregistrement par fichier
// (fastidieux, cf. issue #479). On récupère désormais chaque fichier via son URL
// authentifiée et on les regroupe dans une seule archive zip, téléchargée en un
// unique clic (même motif de téléchargement de blob généré que BugReportModal /
// KeycloakPanel). jszip est déjà dans l'arbre de dépendances (rendu .docx via
// mammoth) ; on le déclare explicitement dans package.json.
//
// Repli : si la récupération ou la compression échoue (réseau, plateforme), on
// retombe sur l'ancien comportement — un téléchargement direct par fichier —
// pour ne pas priver l'utilisateur de ses fichiers. Les navigateurs bloquant les
// téléchargements programmatiques trop rapprochés, on espace alors les clics.
//
// `onProgress` reçoit le total d'octets reçus. Renvoie false si on est passé par
// le repli.
export async function downloadAllAttachments(
  attachments: Attachment[],
  onProgress: (received: number) => void,
) {
  const abort = new AbortController();
  try {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    const used = new Set<string>();
    let received = 0;
    await Promise.all(
      attachments.map(async (att) => {
        const res = await fetch(attachmentUrl(att.id), { signal: abort.signal });
        if (!res.ok || !res.body) throw new Error(`download ${att.id}: HTTP ${res.status}`);
        const chunks: BlobPart[] = [];
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          received += value.length;
          onProgress(received);
        }
        zip.file(uniqueArchiveName(used, att.filename || att.id), new Blob(chunks));
      }),
    );
    const archive = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(archive);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pieces-jointes-${new Date().toISOString().slice(0, 10)}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Large : WebKitGTK (app Linux) a mis 0,7 s à démarrer pour 225 Mo.
    setTimeout(() => URL.revokeObjectURL(url), 40_000);
    return true;
  } catch (err) {
    abort.abort(); // les autres fichiers repartent de zéro dans le repli
    logEvent("warn", `[attachments] archive zip impossible, repli fichier par fichier: ${err}`);
    for (let i = 0; i < attachments.length; i++) {
      downloadAttachment(attachments[i]);
      if (i < attachments.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
    return false;
  }
}

// Vérif non-bloquante d'un contrat de données à une frontière : valide `data`,
// journalise un avertissement compact en cas d'écart (capté par le ring buffer de
// diagnostic), et RENVOIE toujours `data` tel quel — un décalage de schéma ne doit
// jamais casser l'UI. Schémas dans web/src/contracts.js (feuille de route typage, phase 1).
export function checkContract<T>(schema: ZodType, data: T, label: string): T {
  const res = schema.safeParse(data);
  if (!res.success) {
    const issues = res.error.issues
      .slice(0, 4)
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join(" | ");
    logEvent("warn", `[contract] ${label} — ${res.error.issues.length} écart(s): ${issues}`);
  }
  return data;
}

export const api = {
  get url() {
    return getApiBaseUrl();
  },
  register: (body: unknown) => request("/auth/register", { method: "POST", body, auth: false }),
  login: (body: unknown) => request("/auth/login", { method: "POST", body, auth: false }),
  me: () => request("/auth/me"),
  version: () => request("/version", { auth: false }),
  updateProfile: (body: unknown) => request("/auth/me", { method: "PATCH", body }),
  listAdminUsers: ({ page = 1, pageSize = 50, q = "" } = {}) => {
    const params = new URLSearchParams();
    if (page > 1) params.set("page", String(page));
    if (pageSize !== 50) params.set("pageSize", String(pageSize));
    if (q) params.set("q", q);
    const qs = params.toString();
    return request(`/auth/users${qs ? `?${qs}` : ""}`);
  },
  search: ({
    q,
    channelId,
    limit,
  }: { q?: string; channelId?: string; limit?: number } = {}): Promise<{
    q?: string;
    results: SearchResult[];
    total: number;
  }> => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (channelId) params.set("channelId", channelId);
    if (limit) params.set("limit", String(limit));
    return request(`/search?${params.toString()}`, { timeoutMs: LIST_TIMEOUT_MS });
  },
  patchUser: (id: string, patch: unknown) =>
    request(`/auth/users/${encodeURIComponent(id)}`, { method: "PATCH", body: patch }),
  // Suppression définitive (compte déjà désactivé) — irréversible.
  deleteUser: (id: string) =>
    request(`/auth/users/${encodeURIComponent(id)}`, { method: "DELETE" }),
  transferOwnership: (targetUserId: string) =>
    request("/auth/transfer-ownership", { method: "POST", body: { targetUserId } }),
  createInvitation: (email: string) =>
    request("/auth/invitations", { method: "POST", body: { email } }),
  listInvitations: () => request("/auth/invitations"),
  getInvitation: (token: string) =>
    request(`/auth/invitations/${encodeURIComponent(token)}`, { auth: false }),
  // Connexion Keycloak (SSO, server/src/routes/sso.ts ; déroulé dans sso.ts).
  // La configuration se lit pour l'adresse saisie sur l'écran de connexion,
  // pas encore enregistrée (vide : le serveur enregistré).
  ssoConfig: (baseUrl?: string): Promise<SsoConfig> =>
    request("/auth/sso/config", { auth: false, base: normalizeBaseUrl(baseUrl) || undefined }),
  // `link` (« Relier mon compte Keycloak ») : envoyée avec le jeton de la
  // session, à laquelle seule la connexion pourra mener ; sinon sans jeton.
  ssoStart: (body: {
    returnTo: string;
    client: "web" | "desktop" | "android";
    link?: boolean;
  }): Promise<SsoStartResponse> =>
    request("/auth/sso/start", { method: "POST", body, auth: !!body.link }),
  // Même réponse que login : { token, user }.
  ssoExchange: (body: {
    loginId: string;
    code: string;
    secret: string;
  }): Promise<{ token: string; user: User }> =>
    request("/auth/sso/exchange", { method: "POST", body, auth: false }),
  // Admins : chaque compte face à l'annuaire Keycloak. Le serveur peut attendre
  // Keycloak (jeton de service puis liste, 10 s chacun) : délai allongé.
  ssoDirectory: (refresh = false): Promise<SsoDirectory> =>
    request(`/auth/sso/directory${refresh ? "?refresh=1" : ""}`, { timeoutMs: 45_000 }).then(
      (d) => checkContract(SsoDirectorySchema, d, "GET /auth/sso/directory")
    ),
  // Admins : couper / rétablir la connexion par mot de passe (valeur effective en retour).
  setPasswordLogin: (passwordLogin: boolean): Promise<{ passwordLogin: boolean }> =>
    request("/auth/sso/settings", { method: "PUT", body: { passwordLogin } }),
  setDnd: (minutes: number) => request("/auth/dnd", { method: "POST", body: { minutes } }),
  setDndSchedule: (enabled: boolean, start: string, end: string) =>
    request("/auth/dnd-schedule", {
      method: "POST",
      body: { enabled, start, end },
    }),
  listUsers: (q?: string) => request(`/users${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  listChannels: () => request("/channels", { timeoutMs: LIST_TIMEOUT_MS }),
  createChannel: (body: unknown) => request("/channels", { method: "POST", body }),
  updateChannel: (id: string, patch: { name?: string; description?: string | null; isPrivate?: boolean }) =>
    request(`/channels/${encodeURIComponent(id)}`, { method: "PATCH", body: patch }),
  deleteChannel: (id: string) =>
    request(`/channels/${encodeURIComponent(id)}`, { method: "DELETE" }),
  publicChannels: (q?: string) =>
    request(`/channels/public${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  joinChannel: (id: string) => request(`/channels/${id}/join`, { method: "POST" }),
  addMembers: (id: string, userIds: string[]) =>
    request(`/channels/${id}/members`, { method: "POST", body: { userIds } }),
  leaveChannel: (id: string) => request(`/channels/${id}/leave`, { method: "POST" }),
  // Niveau de notification par channel : "all" | "mentions" | "none".
  setChannelNotifyLevel: (id: string, level: NotifyLevel) =>
    request(`/channels/${id}/notifications`, { method: "PATCH", body: { level } }),
  removeMember: (id: string, userId: string) =>
    request(`/channels/${id}/members/${userId}`, { method: "DELETE" }),
  // Nommer un membre admin du salon, ou lui retirer ce rôle (admins du salon et
  // admins du chat). Refus : 403 admin_only / not_a_member, 403 no_roles hors
  // des salons gérés, 403 target_disabled pour un compte désactivé, 409
  // last_admin pour qui retirerait le dernier admin.
  // Le salon renvoyé porte les adminIds à jour.
  setMemberRole: (
    channelId: string,
    userId: string,
    role: SalonRole
  ): Promise<{ channel?: Channel }> =>
    request(
      `/channels/${encodeURIComponent(channelId)}/members/${encodeURIComponent(userId)}`,
      { method: "PATCH", body: { role } }
    ),
  openDm: (userIds: string[]) =>
    request("/channels/dm", { method: "POST", body: { userIds } }),
  // « Masquer » une conversation directe (revient au prochain message).
  hideConversation: (id: string) =>
    request(`/channels/${encodeURIComponent(id)}/hide`, { method: "POST" }),
  messages: (channelId: string, before?: string) =>
    request(
      `/channels/${channelId}/messages` +
        (before ? `?before=${encodeURIComponent(before)}` : ""),
      { timeoutMs: LIST_TIMEOUT_MS }
    ).then((d) => checkContract(MessagesResponseSchema, d, "GET /channels/:id/messages")),
  react: (id: string, emoji: string) =>
    request(`/channels/messages/${id}/reactions`, { method: "POST", body: { emoji } }),
  // Sondages (salons seulement, voir server/src/routes/polls.ts). Vote : la
  // sélection voulue REMPLACE les votes de l'appelant (vide = retirer son vote).
  createPoll: (body: {
    channelId: string;
    question: string;
    options: string[];
    multiple: boolean;
    allowAddOptions: boolean;
  }): Promise<{ message: Message }> => request("/polls", { method: "POST", body }),
  votePoll: (pollId: string, optionIds: string[]): Promise<PollUpdateEvent> =>
    request(`/polls/${encodeURIComponent(pollId)}/votes`, { method: "PUT", body: { optionIds } }),
  addPollOption: (pollId: string, text: string): Promise<PollUpdateEvent> =>
    request(`/polls/${encodeURIComponent(pollId)}/options`, { method: "POST", body: { text } }),
  closePoll: (pollId: string): Promise<PollUpdateEvent> =>
    request(`/polls/${encodeURIComponent(pollId)}/close`, { method: "POST" }),
  editMessage: (id: string, body: string) =>
    request(`/channels/messages/${id}`, { method: "PATCH", body: { body } }),
  deleteMessage: (id: string) =>
    request(`/channels/messages/${id}`, { method: "DELETE" }),
  // « Supprimer pour moi » : masque le message de l'appelant seul.
  hideMessage: (id: string) =>
    request(`/channels/messages/${id}/hide`, { method: "POST" }),
  scheduled: (channelId: string) => request(`/channels/${channelId}/scheduled`),
  deleteScheduled: (id: string) => request(`/channels/scheduled/${id}`, { method: "DELETE" }),
  updateScheduled: (id: string, body: unknown) =>
    request(`/channels/scheduled/${id}`, { method: "PATCH", body }),
  // Web Push (browser PWA, including iOS via Add to Home Screen). The VAPID
  // public key is needed by the service worker to subscribe.
  webPushVapidKey: () => request("/auth/web-push/vapid-public-key", { auth: false }),
  webPushSubscribe: (body: unknown) =>
    request("/auth/web-push/subscribe", { method: "POST", body }),
  webPushUnsubscribe: (endpoint: string) =>
    request("/auth/web-push/subscribe", { method: "DELETE", body: { endpoint } }),
  // Experts Claude (section CLAUDE) : la liste des experts ouverts sur ce serveur
  // (vide si le pont n'est pas configuré), et l'ouverture (ou la reprise) de la
  // conversation privée de l'appelant avec l'un d'eux. Sans clé : supervision.
  // 503 (claude_expert_unavailable) si le pont n'est pas configuré, 400
  // (unknown_expert) si l'expert n'est pas ouvert ici.
  listClaudeExperts: () => request("/claude/experts"),
  openClaudeConversation: (expert?: string) =>
    request("/claude/conversation", { method: "POST", body: expert ? { expert } : undefined }),
  clearClaudeConversation: (channelId: string) =>
    request(`/claude/conversation/${encodeURIComponent(channelId)}/clear`, { method: "POST" }),
  // Bug reports: any user can file one; admins consult/triage them.
  reportBug: (body: unknown) => request("/bug-reports", { method: "POST", body }),
  // Support conversation: chat with Claude to refine a ticket. startSupport may
  // throw a 503 (support_chat_unavailable) when no ANTHROPIC_API_KEY is set —
  // callers fall back to reportBug.
  startSupport: (body: unknown) => request("/support/conversations", { method: "POST", body }),
  sendSupport: (id: string, body: unknown) =>
    request(`/support/conversations/${encodeURIComponent(id)}/messages`, {
      method: "POST",
      body,
    }),
  listBugReports: ({ page = 1, pageSize = 30, status = "" } = {}) => {
    const params = new URLSearchParams();
    if (page > 1) params.set("page", String(page));
    if (pageSize !== 30) params.set("pageSize", String(pageSize));
    if (status) params.set("status", status);
    const qs = params.toString();
    return request(`/bug-reports${qs ? `?${qs}` : ""}`);
  },
  updateBugReport: (id: string, status: string) =>
    request(`/bug-reports/${encodeURIComponent(id)}`, { method: "PATCH", body: { status } }),
  deleteBugReport: (id: string) =>
    request(`/bug-reports/${encodeURIComponent(id)}`, { method: "DELETE" }),
  // Onglet « Stockage » de l'administration (admins seulement).
  // Parcourt le disque côté serveur : plus long qu'une lecture ordinaire.
  storageStats: () => request("/uploads/storage", { timeoutMs: 60_000 }),
  // GIF picker (GIPHY proxied server-side). Empty q → trending.
  gifSearch: ({ q = "", pos = 0 } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (pos) params.set("pos", String(pos));
    const qs = params.toString();
    return request(`/gifs/search${qs ? `?${qs}` : ""}`);
  },
  importGif: (url: string) => request("/gifs/import", { method: "POST", body: { url } }),
};
