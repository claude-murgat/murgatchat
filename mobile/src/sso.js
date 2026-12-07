import { useEffect, useRef } from "react";
import { Linking } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api, getApiBaseUrl, setApiBaseUrl } from "./api";
import { logEvent } from "./logbuffer";

// Connexion Keycloak (SSO) côté Android. Le serveur du chat est le seul client
// Keycloak (modèle « courtier », voir server/src/routes/sso.ts) :
//  1. POST /auth/sso/start → { url, loginId, secret }. Le secret reste dans
//     l'appli (mémoire + AsyncStorage), jamais dans une adresse ;
//  2. le navigateur ouvre `url` (page Keycloak), puis le serveur le renvoie vers
//     com.charlesmurgat.chat://sso?sso_login=…&sso_code=… (ou &sso_error=…).
//     Android rouvre l'appli : schéma déclaré dans app.json, activité
//     « singleTask » (gabarit Expo 51), donc l'appli déjà ouverte reçoit
//     l'évènement « url » au lieu d'en lancer une seconde ;
//  3. POST /auth/sso/exchange { loginId, code, secret } → { token, user }, la
//     même réponse que POST /auth/login. Sans le secret, le code ne sert à rien.
export const SSO_RETURN_TO = "com.charlesmurgat.chat://sso";
const PENDING_KEY = "chat_sso_pending";
// Au-delà, le serveur a de toute façon oublié la connexion lancée (10 min).
const PENDING_TTL_MS = 10 * 60 * 1000;

export const SSO_OFF = { enabled: false, passwordLogin: true };

const SSO_ERRORS = {
  cancelled: "Connexion annulée.",
  disabled: "Ce compte est désactivé dans le chat. Contactez un administrateur.",
  email_unverified:
    "Votre adresse e-mail n'est pas vérifiée dans Keycloak. Contactez l'informatique.",
  email_missing: "Votre compte Keycloak n'a pas d'adresse e-mail. Contactez l'informatique.",
  conflict:
    "Ce compte Keycloak est déjà relié à un autre compte du chat. Contactez un administrateur.",
  invalid_code: "La connexion a expiré, recommencez.",
  expired: "La connexion a expiré, recommencez.",
};

// Message affiché pour un code d'erreur (sso_error du retour, ou erreur d'API).
export function ssoErrorMessage(code) {
  if (typeof code === "string" && Object.prototype.hasOwnProperty.call(SSO_ERRORS, code)) {
    return SSO_ERRORS[code];
  }
  return "La connexion Keycloak a échoué. Réessayez.";
}

// Message pour l'échec d'une requête de la connexion (start, exchange).
export function ssoRequestErrorMessage(err) {
  return err?.network ? "Serveur injoignable. Réessayez." : ssoErrorMessage(err?.message);
}

// Ce que propose le serveur courant. Ancien serveur (404), serveur injoignable :
// pas de connexion Keycloak, le mot de passe comme avant.
export async function fetchSsoConfig() {
  try {
    const c = await api.ssoConfig();
    if (c?.enabled !== true) return SSO_OFF;
    return { enabled: true, passwordLogin: c.passwordLogin !== false };
  } catch {
    return SSO_OFF;
  }
}

function decode(s) {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return "";
  }
}

// Lit le retour de Keycloak : { login, code, error } pour une adresse
// com.charlesmurgat.chat://sso?…, null pour toute autre adresse. Analyse à la
// main : l'URL de React Native (Hermes) n'implémente ni searchParams ni host.
export function parseSsoRedirect(url) {
  if (typeof url !== "string") return null;
  const m = /^com\.charlesmurgat\.chat:\/\/sso\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(url.trim());
  if (!m) return null;
  const params = Object.create(null);
  for (const part of (m[1] || "").split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const key = decode(eq < 0 ? part : part.slice(0, eq));
    if (!(key in params)) params[key] = decode(eq < 0 ? "" : part.slice(eq + 1));
  }
  const login = params.sso_login;
  if (!login) return null;
  return { login, code: params.sso_code || "", error: params.sso_error || "" };
}

// Connexion lancée, en attente du retour : en mémoire, et dans AsyncStorage pour
// survivre à une activité recréée (ou à l'appli tuée) pendant le passage dans le
// navigateur.
let pending = null; // { loginId, secret, apiBase, startedAt }
// Retours déjà traités : Android peut livrer la même adresse deux fois (évènement
// « url » puis getInitialURL au remontage de l'écran).
const handled = new Set();

async function readPending() {
  if (pending) return pending;
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    const p = raw ? JSON.parse(raw) : null;
    if (p && typeof p.loginId === "string" && typeof p.secret === "string") return p;
  } catch {}
  return null;
}

// Abandonne la connexion en attente : un retour qui arriverait ensuite est ignoré.
export async function cancelSso() {
  pending = null;
  try {
    await AsyncStorage.removeItem(PENDING_KEY);
  } catch {}
}

// Lance la connexion sur le serveur courant (getApiBaseUrl) et ouvre la page
// Keycloak dans le navigateur. Remplace une connexion encore en attente.
export async function startSso() {
  const apiBase = getApiBaseUrl();
  const { url, loginId, secret } = await api.ssoStart(SSO_RETURN_TO, "android");
  // Seule une page web s'ouvre ici, jamais un autre schéma (intent:, etc.).
  if (typeof url !== "string" || !/^https?:\/\//i.test(url) || !loginId || !secret) {
    throw new Error("server_error");
  }
  pending = { loginId, secret, apiBase, startedAt: Date.now() };
  try {
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {}
  logEvent("info", "sso: connexion Keycloak lancée");
  await Linking.openURL(url);
}

// Traite une adresse reçue par l'appli. null : pas pour nous, déjà traitée, ou
// sans connexion en attente qui corresponde (abandonnée, trop vieille) — à
// ignorer sans rien dire. Sinon { res } (la session : { token, user }) ou
// { error } (message à afficher).
export async function completeSso(url) {
  const r = parseSsoRedirect(url);
  if (!r || handled.has(r.login)) return null;
  handled.add(r.login);
  const p = await readPending();
  if (!p || p.loginId !== r.login) return null;
  // Usage unique, réussite ou non.
  await cancelSso();
  if (!(Date.now() - Number(p.startedAt) < PENDING_TTL_MS)) return null;
  if (r.error || !r.code) {
    logEvent("warn", `sso: retour en erreur (${r.error || "sans code"})`);
    return { error: ssoErrorMessage(r.error) };
  }
  try {
    // L'échange se fait auprès du serveur qui a lancé la connexion, et la session
    // obtenue y reste attachée (comme submit() de l'écran de connexion).
    if (p.apiBase) await setApiBaseUrl(p.apiBase);
    const res = await api.ssoExchange(p.loginId, r.code, p.secret);
    if (!res?.token || !res?.user) return { error: ssoErrorMessage() };
    return { res };
  } catch (e) {
    return { error: ssoRequestErrorMessage(e) };
  }
}

// Écoute les retours de Keycloak, à chaud (évènement « url » : l'appli était
// ouverte) comme à froid (getInitialURL : Android a relancé l'appli). `onResult`
// reçoit { res } ou { error } (voir completeSso).
export function useSsoRedirect(onResult) {
  const cb = useRef(onResult);
  cb.current = onResult;
  useEffect(() => {
    let alive = true;
    const handle = async (url) => {
      const result = await completeSso(url);
      if (alive && result) cb.current(result);
    };
    const sub = Linking.addEventListener("url", (e) => handle(e?.url));
    Linking.getInitialURL()
      .then((url) => url && handle(url))
      .catch(() => {});
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
}
