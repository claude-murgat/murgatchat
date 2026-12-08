import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking } from "react-native";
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
// « Relier mon compte Keycloak » (bandeau, session ouverte) : /start part avec
// `link: true` et le jeton de la session ; le serveur ne peut alors mener qu'à
// CE compte (sinon sso_error=email_mismatch ou conflict), et l'appli le revérifie
// après l'échange (linkUserId de la connexion en attente) : jamais de bascule
// vers un autre compte du chat. Chaque écran n'échange que ce qu'il a lancé :
// l'écran de connexion une connexion sans liaison, le bandeau la liaison de son
// compte (completeSso). Une connexion en attente ne survit pas à la session qui
// l'a lancée : ouverture de session et déconnexion l'abandonnent (ChatContext).
export const SSO_RETURN_TO = "com.charlesmurgat.chat://sso";
const PENDING_KEY = "chat_sso_pending";
// Connexion en attente gardée 15 min au plus. Le serveur accepte le retour de
// Keycloak pendant 10 min, puis chaque étape repart pour 2 min (page de
// confirmation, puis code à échanger) : un retour valable peut donc arriver
// jusqu'à 14 min après le lancement. Au-delà, ce n'est qu'un reste
// d'AsyncStorage ; l'expiration qui fait foi est celle de /exchange.
const PENDING_TTL_MS = 15 * 60 * 1000;
// Configuration inconnue (le serveur n'a pas répondu) : relue après 5 s, 10 s,
// 20 s… puis toutes les minutes, et dès que l'appli revient au premier plan.
const CONFIG_RETRY_MIN_MS = 5 * 1000;
const CONFIG_RETRY_MAX_MS = 60 * 1000;

export const SSO_OFF = { enabled: false, passwordLogin: true };

const SSO_ERRORS = {
  cancelled: "Connexion annulée.",
  disabled: "Ce compte est désactivé dans le chat. Contactez un administrateur.",
  email_unverified:
    "Votre adresse e-mail n'est pas vérifiée dans Keycloak. Contactez l'informatique.",
  email_missing: "Votre compte Keycloak n'a pas d'adresse e-mail. Contactez l'informatique.",
  conflict:
    "Ce compte Keycloak est déjà relié à un autre compte du chat. Contactez un administrateur.",
  email_mismatch:
    "L'adresse de votre compte Keycloak ne correspond pas à celle de votre compte du chat : il n'a pas été relié. Contactez un administrateur.",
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

// Ce que propose le serveur courant : { enabled, passwordLogin }. Ancien serveur
// sans cette route (404, comme toute erreur 4xx) : pas de connexion Keycloak, le
// mot de passe comme avant. null quand le serveur n'a pas vraiment répondu (pas
// de réseau, délai dépassé, erreur 5xx d'un proxy pendant un redéploiement, page
// d'un portail Wi-Fi…) : rien n'est connu, l'appelant garde ce qu'il savait et
// relit plus tard (useSsoConfig). En faire un « pas de Keycloak » cachait le
// bouton jusqu'au redémarrage de l'appli.
export async function fetchSsoConfig() {
  try {
    const c = await api.ssoConfig();
    if (c?.enabled !== true) return SSO_OFF;
    return { enabled: true, passwordLogin: c.passwordLogin !== false };
  } catch (e) {
    const status = e?.status ?? e?.httpStatus;
    if (!e?.network && status >= 400 && status < 500) return SSO_OFF;
    return null;
  }
}

// Configuration Keycloak du serveur courant pour un écran : SSO_OFF tant qu'elle
// n'est pas connue. Lue au montage et à chaque changement de `refetchKey` (après
// `delayMs`, `beforeFetch` d'abord) ; tant que le serveur ne répond pas, relue
// (CONFIG_RETRY_*) sans effacer ce qu'on savait. Renvoie [config, setConfig,
// reload] : `reload` relit tout de suite (« Tester », « Réessayer »…).
export function useSsoConfig({ refetchKey = "", delayMs = 0, beforeFetch } = {}) {
  const [config, setConfig] = useState(SSO_OFF);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  const unknown = useRef(true);
  const failures = useRef(0);
  const lastKey = useRef(refetchKey);
  const before = useRef(beforeFetch);
  before.current = beforeFetch;

  useEffect(() => {
    if (lastKey.current !== refetchKey) {
      lastKey.current = refetchKey;
      failures.current = 0;
    }
    let cancelled = false;
    let retry = null;
    const t = setTimeout(async () => {
      let cfg = null;
      try {
        if (before.current) await before.current();
        cfg = await fetchSsoConfig();
      } catch {}
      if (cancelled) return;
      if (cfg) {
        unknown.current = false;
        failures.current = 0;
        setConfig(cfg);
        return;
      }
      unknown.current = true;
      const wait = Math.min(CONFIG_RETRY_MIN_MS * 2 ** failures.current, CONFIG_RETRY_MAX_MS);
      failures.current += 1;
      retry = setTimeout(reload, wait);
    }, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(t);
      clearTimeout(retry);
    };
  }, [refetchKey, round, delayMs, reload]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && unknown.current) reload();
    });
    return () => sub?.remove?.();
  }, [reload]);

  return [config, setConfig, reload];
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
let pending = null; // { loginId, secret, apiBase, startedAt, linkUserId? }
// Retours déjà traités : Android peut livrer la même adresse deux fois (évènement
// « url » puis getInitialURL au remontage de l'écran).
const handled = new Set();

async function readPending() {
  if (pending) return pending;
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    const p = raw ? JSON.parse(raw) : null;
    if (p && typeof p.loginId === "string" && typeof p.secret === "string") {
      // linkUserId illisible : la connexion ne peut plus être vérifiée, abandonnée.
      if (p.linkUserId !== undefined && (typeof p.linkUserId !== "string" || !p.linkUserId)) {
        return null;
      }
      return p;
    }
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
// `link` (bandeau « Relier mon compte Keycloak ») : identifiant du compte de la
// session en cours, envoyé au serveur avec son jeton (`link: true`), et le seul
// compte que completeSso acceptera au retour. Sans `link` (écran de connexion) :
// connexion ordinaire, sans jeton.
// `signal` (AbortSignal) : lancement abandonné (✕ du bandeau, écran quitté),
// vérifié après /start puis juste avant d'ouvrir le navigateur. Abandonné, rien
// ne reste en attente (cancelSso), le navigateur ne s'ouvre pas, et la promesse
// est rejetée (`aborted`). Abandonné pendant l'ouverture même du navigateur :
// à l'appelant de revérifier `signal.aborted` au retour (cancelSso).
export async function startSso({ link, signal } = {}) {
  if (link !== undefined && (typeof link !== "string" || !link)) {
    throw new Error("server_error");
  }
  const stopIfAborted = async () => {
    if (!signal?.aborted) return;
    await cancelSso();
    throw Object.assign(new Error("aborted"), { aborted: true });
  };
  const apiBase = getApiBaseUrl();
  const { url, loginId, secret } = await api.ssoStart(SSO_RETURN_TO, "android", {
    link: !!link,
  });
  await stopIfAborted();
  // Seule une page web s'ouvre ici, jamais un autre schéma (intent:, etc.).
  if (typeof url !== "string" || !/^https?:\/\//i.test(url) || !loginId || !secret) {
    throw new Error("server_error");
  }
  pending = { loginId, secret, apiBase, startedAt: Date.now() };
  if (link) pending.linkUserId = link;
  try {
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {}
  await stopIfAborted();
  logEvent("info", link ? "sso: liaison Keycloak lancée" : "sso: connexion Keycloak lancée");
  await Linking.openURL(url);
}

// Traite une adresse reçue par l'appli. null : pas pour nous, déjà traitée, ou
// sans connexion en attente qui corresponde (abandonnée, remplacée) — à ignorer
// sans rien dire. Sinon { res } (la session : { token, user }) ou { error }
// (message à afficher, connexion en attente trop vieille comprise : l'écran
// quitte alors « Connexion en cours… »). Liaison (linkUserId) revenue avec la
// session d'un AUTRE compte : { error } (email_mismatch), la session obtenue est
// abandonnée — garde-fou, le serveur le refuse déjà.
// `link` : identifiant du compte de la session de l'écran qui écoute (bandeau),
// comme pour startSso ; absent sur l'écran de connexion. Seule une connexion
// lancée dans ce même cadre est échangée : liaison de CE compte pour le bandeau,
// connexion sans liaison pour l'écran de connexion. Autrement (connexion de
// l'écran de connexion revenue sur le bandeau, liaison d'un autre compte…) :
// null, sans échange ni message ; le code n'est pas consommé et la connexion
// reste en attente pour l'écran qui l'a lancée (retour relu par getInitialURL
// après un démarrage à froid), jusqu'à son abandon ou son expiration.
export async function completeSso(url, { link } = {}) {
  const r = parseSsoRedirect(url);
  if (!r || handled.has(r.login)) return null;
  handled.add(r.login);
  const p = await readPending();
  if (!p || p.loginId !== r.login) return null;
  if ((p.linkUserId || "") !== (link || "")) {
    handled.delete(r.login);
    logEvent("warn", "sso: retour d'une connexion lancée ailleurs, ignoré ici");
    return null;
  }
  // Usage unique, réussite ou non.
  await cancelSso();
  if (!(Date.now() - Number(p.startedAt) < PENDING_TTL_MS)) {
    logEvent("warn", "sso: retour d'une connexion expirée");
    return { error: ssoErrorMessage("expired") };
  }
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
    if (p.linkUserId && res.user.id !== p.linkUserId) {
      logEvent("warn", "sso: liaison revenue avec un autre compte, refusée");
      return { error: ssoErrorMessage("email_mismatch") };
    }
    return { res };
  } catch (e) {
    return { error: ssoRequestErrorMessage(e) };
  }
}

// Écoute les retours de Keycloak, à chaud (évènement « url » : l'appli était
// ouverte) comme à froid (getInitialURL : Android a relancé l'appli). `onResult`
// reçoit { res } ou { error } (voir completeSso). `link` : compte de la session
// (bandeau), voir completeSso.
export function useSsoRedirect(onResult, { link } = {}) {
  const cb = useRef(onResult);
  cb.current = onResult;
  const linkRef = useRef(link);
  linkRef.current = link;
  useEffect(() => {
    let alive = true;
    const handle = async (url) => {
      const result = await completeSso(url, { link: linkRef.current });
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
