// Connexion Keycloak (SSO) côté client : web/PWA et app de bureau. Le serveur
// fait tout l'échange avec Keycloak (server/src/routes/sso.ts, modèle
// « courtier ») ; ici on lance la connexion, on récupère le code de résultat
// à usage unique et on l'échange, avec le secret reçu au départ par l'API,
// contre la session habituelle du chat ({ token, user }, comme /auth/login).
//
//   - web/PWA : la page part chez Keycloak et revient sur elle-même avec
//     `sso_login` + `sso_code` (ou `sso_error`) dans l'adresse ; le secret
//     attend dans localStorage (clé chat_sso_pending:<loginId>), pour qu'un
//     retour arrivé dans un AUTRE onglet (lien « mot de passe oublié » ou de
//     vérification d'adresse de Keycloak ouvert depuis la messagerie) aboutisse
//     aussi : même origine que le jeton du chat, rien de plus exposé ;
//   - app de bureau (Tauri) : le navigateur du système fait la connexion (puis
//     la confirme sur une page du serveur : « Connecter l'application Chat de
//     bureau en tant que … ? ») et revient sur un mini serveur local
//     http://127.0.0.1:<port>/sso
//     (web/src-tauri/src/sso_loopback.rs), qui relaie le résultat par
//     l'évènement Tauri `sso:callback`. Même chemin sous Windows, Linux et sur
//     le TSE partagé : un port éphémère par session, et le secret empêche une
//     autre session d'utiliser un code qu'elle aurait intercepté.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, setApiBaseUrl } from "./api.ts";
import { isTauri, openExternal } from "./desktop.ts";
import { clearUrlQuery } from "./urlQuery.ts";
import type { User } from "./types.ts";

export const SSO_PENDING_PREFIX = "chat_sso_pending:";
// Attente du retour dans l'app de bureau. Le serveur peut le renvoyer jusqu'à
// ≈ 14 min après POST /auth/sso/start (server/src/routes/sso.ts) : 10 min pour
// revenir de Keycloak, 2 min pour « Connecter » sur la page de confirmation,
// puis 2 min pendant lesquelles un nouvel envoi du formulaire renvoie le même
// code. 15 min, avec un peu de marge ; même durée que l'écoute locale
// (LISTEN_FOR, web/src-tauri/src/sso_loopback.rs).
const SSO_TIMEOUT_MS = 15 * 60_000;
// Une connexion web en attente est oubliée au bout d'une heure : le serveur ne
// l'accepte plus depuis longtemps (10 min, puis 2 min pour l'échange) ; au-delà
// de ces 10 min mais avant l'heure, son retour affiche encore « expirée ».
const PENDING_TTL_MS = 60 * 60_000;
const SSO_PARAMS = ["sso_login", "sso_code", "sso_error"];

/** Connexion lancée, en attente du retour de Keycloak. */
interface SsoPending {
  loginId: string;
  secret: string;
  apiBase: string;
  /** « Relier mon compte Keycloak » : le compte de la session qui l'a lancée. */
  linkUserId?: string;
}

/** Session obtenue au bout de la connexion (même forme que POST /auth/login). */
export interface SsoSession {
  token: string;
  user: User;
}

/** Échec d'une connexion Keycloak ; `code` = sso_error du serveur, ou code local. */
export class SsoError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/** Abandon voulu (bouton « Annuler ») : rien à afficher. */
export const isSsoAbort = (e: unknown) => e instanceof SsoError && e.code === "aborted";

/** Message à afficher pour un code d'erreur (sso_error, ou erreur de l'échange). */
export function ssoErrorMessage(code: string | null | undefined): string {
  switch (code) {
    case "cancelled":
      return "Connexion annulée.";
    case "disabled":
      return "Ce compte est désactivé dans le chat. Contactez un administrateur.";
    case "email_unverified":
      return "Votre adresse e-mail n'est pas vérifiée dans Keycloak. Contactez l'informatique.";
    case "email_missing":
      return "Votre compte Keycloak n'a pas d'adresse e-mail. Contactez l'informatique.";
    case "conflict":
      return "Ce compte Keycloak est déjà relié à un autre compte du chat. Contactez un administrateur.";
    case "email_mismatch":
      return "L'adresse de votre compte Keycloak ne correspond pas à celle de votre compte du chat : il n'a pas été relié. Contactez un administrateur.";
    case "elsewhere":
      return "La connexion Keycloak a été lancée dans un autre onglet ou navigateur : recommencez-la ici.";
    case "invalid_code":
    case "expired":
      return "La connexion a expiré, recommencez.";
    default:
      return "La connexion Keycloak a échoué. Réessayez.";
  }
}

/** Code d'une erreur levée par ce module ou par `request()` (api.ts). */
export function ssoErrorCode(e: unknown): string {
  if (e instanceof SsoError) return e.code;
  const code = (e as { data?: { error?: unknown } } | null)?.data?.error;
  return typeof code === "string" ? code : "server_error";
}

// ── Connexion en attente (web) ─────────────────────────────────────────────
// localStorage, une clé par connexion (chat_sso_pending:<loginId>), effacée à
// son retour ; les clés de plus d'une heure sont purgées à chaque lancement.
// Peut lever (navigation privée, stockage bloqué) : tout est entouré de try/catch.

/** Clés des connexions en attente, toutes ou celles de plus d'une heure. */
function pendingKeys(staleOnly: boolean): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(SSO_PENDING_PREFIX)) continue;
    if (staleOnly) {
      let at = 0;
      try {
        at = Number((JSON.parse(localStorage.getItem(key) || "{}") as { at?: unknown }).at) || 0;
      } catch {
        /* illisible : périmée */
      }
      if (Date.now() - at < PENDING_TTL_MS) continue;
    }
    keys.push(key);
  }
  return keys;
}

function savePending(p: SsoPending): boolean {
  try {
    for (const key of pendingKeys(true)) localStorage.removeItem(key);
    localStorage.setItem(SSO_PENDING_PREFIX + p.loginId, JSON.stringify({ ...p, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

function takePending(loginId: string): SsoPending | null {
  try {
    const key = SSO_PENDING_PREFIX + loginId;
    const raw = localStorage.getItem(key);
    localStorage.removeItem(key);
    const p = raw ? (JSON.parse(raw) as Partial<SsoPending> & { at?: unknown }) : null;
    if (
      p &&
      p.loginId === loginId &&
      typeof p.secret === "string" &&
      Date.now() - (Number(p.at) || 0) < PENDING_TTL_MS
    ) {
      return {
        loginId,
        secret: p.secret,
        apiBase: String(p.apiBase || ""),
        ...(typeof p.linkUserId === "string" ? { linkUserId: p.linkUserId } : {}),
      };
    }
  } catch {
    /* rien d'exploitable */
  }
  return null;
}

/**
 * Retour de Keycloak trouvé dans l'adresse. `pending` null : un code est
 * arrivé pour une connexion lancée ailleurs (autre navigateur, connexion
 * oubliée) — il ne peut pas être échangé ici, la personne doit recommencer.
 */
export interface SsoReturn {
  pending: SsoPending | null;
  code: string | null;
  error: string | null;
}

function readSsoReturn(): SsoReturn | null {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(window.location.search);
  } catch {
    return null;
  }
  if (!SSO_PARAMS.some((k) => params.has(k))) return null;
  // Retiré de l'adresse sur-le-champ, utilisé ou non : un code à usage unique
  // n'a rien à faire dans l'historique ni dans un favori.
  clearUrlQuery(SSO_PARAMS);
  const login = params.get("sso_login");
  const code = params.get("sso_code");
  const error = params.get("sso_error");
  if (!login || (!code && !error)) return null;
  const pending = takePending(login);
  // Erreur d'une connexion inconnue ici (retour arrière vers Keycloak après
  // une connexion réussie : sso_error=expired, lien recopié…) : ignorée sans
  // bruit, la session éventuelle reprend. Un CODE sans connexion en attente,
  // en revanche, est une connexion qui ne peut pas aboutir : à dire.
  if (!pending && !code) return null;
  return { pending, code, error };
}

// Lu une seule fois par chargement de la page (le mode strict de React rejoue
// les initialisations) : le premier appel retire les paramètres de l'adresse.
let ssoReturnRead = false;
let ssoReturnValue: SsoReturn | null = null;
export function ssoReturnOnce(): SsoReturn | null {
  if (!ssoReturnRead) {
    ssoReturnRead = true;
    ssoReturnValue = readSsoReturn();
  }
  return ssoReturnValue;
}

// Un code ne s'échange qu'une fois : un second appel (effet rejoué) reçoit la
// même promesse au lieu d'un refus « invalid_code ».
const exchanges = new Map<string, Promise<SsoSession>>();
function exchangeOnce(pending: SsoPending, code: string): Promise<SsoSession> {
  let p = exchanges.get(pending.loginId);
  if (!p) {
    if (pending.apiBase) setApiBaseUrl(pending.apiBase);
    p = api.ssoExchange({ loginId: pending.loginId, code, secret: pending.secret });
    exchanges.set(pending.loginId, p);
  }
  return p;
}

/**
 * « Relier mon compte Keycloak » ne doit jamais faire changer de compte : le
 * serveur l'interdit déjà (email_mismatch) ; garde-fou si la session obtenue
 * était malgré tout celle d'un autre compte (elle est alors abandonnée).
 */
function checkLinked(session: SsoSession, linkUserId: string | undefined): SsoSession {
  if (linkUserId && session.user.id !== linkUserId) throw new SsoError("email_mismatch");
  return session;
}

/** Termine la connexion web revenue de Keycloak (voir ssoReturnOnce). */
export async function completeSsoReturn(ret: SsoReturn): Promise<SsoSession> {
  if (!ret.pending) throw new SsoError("elsewhere");
  if (ret.error || !ret.code) throw new SsoError(ret.error || "server_error");
  return checkLinked(await exchangeOnce(ret.pending, ret.code), ret.pending.linkUserId);
}

// ── Lancement ──────────────────────────────────────────────────────────────

/** Résultat relayé par l'app de bureau (évènement Tauri `sso:callback`). */
interface DesktopCallback {
  login?: string | null;
  code?: string | null;
  error?: string | null;
}

async function startWebSso(apiBase: string, linkUserId?: string): Promise<null> {
  const returnTo = window.location.origin + window.location.pathname;
  const res = await api.ssoStart({ returnTo, client: "web", link: !!linkUserId });
  const pending: SsoPending = { loginId: res.loginId, secret: res.secret, apiBase };
  if (linkUserId) pending.linkUserId = linkUserId;
  if (!savePending(pending)) throw new SsoError("server_error");
  window.location.assign(res.url);
  return null;
}

async function startDesktopSso(
  signal: AbortSignal,
  onWaiting: () => void,
  linkUserId?: string
): Promise<SsoSession> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  let unlisten: (() => void) | null = null;
  let delivered = false;
  // Port de la page locale ouverte par CETTE connexion : les commandes Rust ne
  // touchent qu'à elle (une connexion abandonnée n'arrête pas une plus récente).
  let port: number | undefined;
  // Annulée (✕ du bandeau, démontage…) pendant une étape : on s'arrête là.
  const checkAborted = () => {
    if (signal.aborted) throw new SsoError("aborted");
  };
  try {
    // À l'écoute AVANT d'ouvrir le navigateur : le retour peut être immédiat
    // (session Keycloak déjà ouverte dans le navigateur).
    let onCallback: (payload: DesktopCallback) => void = () => {};
    const callback = new Promise<DesktopCallback>((resolve) => {
      onCallback = resolve;
    });
    const stop = await listen<DesktopCallback>("sso:callback", (e) => {
      delivered = true;
      onCallback(e.payload || {});
    });
    unlisten = () => {
      // Hors de l'app (faux runtime des tests), unlisten peut lever : sans gravité.
      Promise.resolve()
        .then(stop)
        .catch(() => {});
    };
    checkAborted();

    port = await invoke<number>("sso_loopback_start");
    const res = await api.ssoStart({
      returnTo: `http://127.0.0.1:${port}/sso`,
      client: "desktop",
      link: !!linkUserId,
    });
    checkAborted();
    // Le mini serveur local n'acceptera que le retour de CETTE connexion (un
    // autre `GET /sso` sur le port, venu d'une autre session du TSE, ne
    // l'arrête pas) : à lui dire avant d'ouvrir le navigateur.
    await invoke("sso_loopback_expect", { port, login: res.loginId });
    checkAborted();
    if (!(await openExternal(res.url))) throw new SsoError("server_error");
    // Annulée pendant l'ouverture du navigateur : trop tard pour l'empêcher de
    // s'ouvrir, mais la connexion s'arrête ici (pas d'attente de 15 min).
    checkAborted();
    onWaiting();

    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort = () => {};
    const payload = await Promise.race([
      callback,
      new Promise<never>((_, reject) => {
        onAbort = () => reject(new SsoError("aborted"));
        // L'évènement « abort » ne part qu'une fois : déjà annulée, on le
        // manquerait et l'attente irait jusqu'au bout des 15 min.
        if (signal.aborted) return onAbort();
        timer = setTimeout(() => reject(new SsoError("expired")), SSO_TIMEOUT_MS);
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    });

    // Le mini serveur local est joignable par toutes les sessions de la
    // machine (TSE) : seul le retour de NOTRE connexion est accepté (déjà
    // filtré côté Rust, revérifié ici).
    if (payload.login !== res.loginId) throw new SsoError("server_error");
    if (payload.error) throw new SsoError(payload.error);
    if (!payload.code) throw new SsoError("server_error");
    const session = await api.ssoExchange({
      loginId: res.loginId,
      code: payload.code,
      secret: res.secret,
    });
    return checkLinked(session, linkUserId);
  } finally {
    unlisten?.();
    // Fin sans retour (annulation, délai, erreur) : le mini serveur s'arrête.
    if (!delivered && port !== undefined) invoke("sso_loopback_cancel", { port }).catch(() => {});
  }
}

/**
 * Lance la connexion Keycloak vers le serveur `apiBase` (enregistré comme
 * serveur courant, comme une connexion par mot de passe). Web : la page part
 * chez Keycloak (résout null, le retour est traité au rechargement). App de
 * bureau : résout avec la session une fois la connexion faite dans le
 * navigateur. Lève une SsoError (ou l'erreur de l'API) sinon.
 * `link` (« Relier mon compte Keycloak ») : identifiant du compte de la
 * session en cours, la seule à laquelle la connexion peut mener.
 */
export async function startSso(
  apiBase: string,
  {
    signal,
    onWaiting,
    link,
  }: { signal: AbortSignal; onWaiting: () => void; link?: string }
): Promise<SsoSession | null> {
  const base = setApiBaseUrl(apiBase);
  if (!base) throw new SsoError("no_server");
  return isTauri() ? startDesktopSso(signal, onWaiting, link) : startWebSso(base, link);
}

/** État d'un bouton « Se connecter avec Keycloak ». */
export type SsoPhase = "idle" | "starting" | "waiting";

/**
 * Bouton de connexion Keycloak (écran de connexion, bandeau « Relier mon
 * compte ») : lance, attend (app de bureau), annule, et remet la session
 * obtenue à `onSession`. `error` : message prêt à afficher.
 */
export function useSsoLogin(
  onSession: (session: SsoSession) => void | Promise<void>,
  initialError?: string | null
) {
  const [phase, setPhase] = useState<SsoPhase>("idle");
  // `initialError` : échec d'un retour de Keycloak déjà traité (web).
  const [error, setError] = useState<string | null>(initialError ?? null);
  const abortRef = useRef<AbortController | null>(null);

  // Démontage (connexion réussie, déconnexion…) : une attente en cours s'arrête.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Web : la page partie chez Keycloak est restée « en cours ». Retour arrière
  // depuis Keycloak (qui n'a pas de bouton « Annuler ») : le navigateur peut
  // restaurer la page telle quelle depuis son cache (bfcache), état React
  // compris ; sans ceci, bouton Keycloak et formulaire resteraient désactivés.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setPhase("idle");
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const start = useCallback(
    async (apiBase: string, opts: { link?: string } = {}) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setError(null);
      setPhase("starting");
      try {
        const session = await startSso(apiBase, {
          signal: controller.signal,
          onWaiting: () => {
            if (abortRef.current === controller) setPhase("waiting");
          },
          link: opts.link,
        });
        // Web : la page s'en va, on reste « en cours » jusque-là.
        if (!session) return;
        setPhase("idle");
        await onSession(session);
      } catch (e) {
        if (abortRef.current !== controller) return; // relancée ou annulée entre-temps
        setPhase("idle");
        if (isSsoAbort(e)) return;
        const code = ssoErrorCode(e);
        setError(
          code === "no_server"
            ? "Indiquez l'adresse du serveur (ex. https://chat.exemple.fr)."
            : code === "sso_disabled"
              ? "La connexion Keycloak n'est pas activée sur ce serveur."
              : ssoErrorMessage(code)
        );
      }
    },
    [onSession]
  );

  // Oubliée aussitôt : un échec qui arriverait ensuite (délai, refus) de la
  // connexion annulée n'affiche rien.
  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase("idle");
  }, []);

  return { phase, error, setError, start, cancel };
}
