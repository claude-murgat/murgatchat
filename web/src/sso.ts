// Connexion Keycloak (SSO) côté client : web/PWA et app de bureau. Le serveur
// fait tout l'échange avec Keycloak (server/src/routes/sso.ts, modèle
// « courtier ») ; ici on lance la connexion, on récupère le code de résultat
// à usage unique et on l'échange, avec le secret reçu au départ par l'API,
// contre la session habituelle du chat ({ token, user }, comme /auth/login).
//
//   - web/PWA : la page part chez Keycloak et revient sur elle-même avec
//     `sso_login` + `sso_code` (ou `sso_error`) dans l'adresse ; le secret
//     attend dans sessionStorage (clé chat_sso_pending) ;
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

export const SSO_PENDING_KEY = "chat_sso_pending";
// Durée de vie d'une connexion lancée côté serveur (SsoLogin, 10 min).
const SSO_TIMEOUT_MS = 10 * 60_000;
const SSO_PARAMS = ["sso_login", "sso_code", "sso_error"];

/** Connexion lancée, en attente du retour de Keycloak. */
interface SsoPending {
  loginId: string;
  secret: string;
  apiBase: string;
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
// sessionStorage : propre à l'onglet, effacé à sa fermeture. Peut lever
// (navigation privée, stockage bloqué) : tout est entouré de try/catch.

function savePending(p: SsoPending): boolean {
  try {
    sessionStorage.setItem(SSO_PENDING_KEY, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}

function takePending(): SsoPending | null {
  try {
    const raw = sessionStorage.getItem(SSO_PENDING_KEY);
    sessionStorage.removeItem(SSO_PENDING_KEY);
    const p = raw ? (JSON.parse(raw) as Partial<SsoPending>) : null;
    if (p && typeof p.loginId === "string" && typeof p.secret === "string") {
      return { loginId: p.loginId, secret: p.secret, apiBase: String(p.apiBase || "") };
    }
  } catch {
    /* rien d'exploitable */
  }
  return null;
}

/** Retour de Keycloak trouvé dans l'adresse, pour une connexion lancée ici. */
export interface SsoReturn {
  pending: SsoPending;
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
  const pending = takePending();
  // Lancée ailleurs (autre onglet, lien recopié) : ignorée sans bruit.
  if (!pending || pending.loginId !== login) return null;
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

/** Termine la connexion web revenue de Keycloak (voir ssoReturnOnce). */
export async function completeSsoReturn(ret: SsoReturn): Promise<SsoSession> {
  if (ret.error || !ret.code) throw new SsoError(ret.error || "server_error");
  return exchangeOnce(ret.pending, ret.code);
}

// ── Lancement ──────────────────────────────────────────────────────────────

/** Résultat relayé par l'app de bureau (évènement Tauri `sso:callback`). */
interface DesktopCallback {
  login?: string | null;
  code?: string | null;
  error?: string | null;
}

async function startWebSso(apiBase: string): Promise<null> {
  const returnTo = window.location.origin + window.location.pathname;
  const res = await api.ssoStart({ returnTo, client: "web" });
  if (!savePending({ loginId: res.loginId, secret: res.secret, apiBase })) {
    throw new SsoError("server_error");
  }
  window.location.assign(res.url);
  return null;
}

async function startDesktopSso(
  signal: AbortSignal,
  onWaiting: () => void
): Promise<SsoSession> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  let unlisten: (() => void) | null = null;
  let delivered = false;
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
    if (signal.aborted) throw new SsoError("aborted");

    const port = await invoke<number>("sso_loopback_start");
    const res = await api.ssoStart({ returnTo: `http://127.0.0.1:${port}/sso`, client: "desktop" });
    if (signal.aborted) throw new SsoError("aborted");
    // Le mini serveur local n'acceptera que le retour de CETTE connexion (un
    // autre `GET /sso` sur le port, venu d'une autre session du TSE, ne
    // l'arrête pas) : à lui dire avant d'ouvrir le navigateur.
    await invoke("sso_loopback_expect", { login: res.loginId });
    if (!(await openExternal(res.url))) throw new SsoError("server_error");
    onWaiting();

    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort = () => {};
    const payload = await Promise.race([
      callback,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new SsoError("expired")), SSO_TIMEOUT_MS);
        onAbort = () => reject(new SsoError("aborted"));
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
    return await api.ssoExchange({ loginId: res.loginId, code: payload.code, secret: res.secret });
  } finally {
    unlisten?.();
    // Fin sans retour (annulation, délai, erreur) : le mini serveur s'arrête.
    if (!delivered) invoke("sso_loopback_cancel").catch(() => {});
  }
}

/**
 * Lance la connexion Keycloak vers le serveur `apiBase` (enregistré comme
 * serveur courant, comme une connexion par mot de passe). Web : la page part
 * chez Keycloak (résout null, le retour est traité au rechargement). App de
 * bureau : résout avec la session une fois la connexion faite dans le
 * navigateur. Lève une SsoError (ou l'erreur de l'API) sinon.
 */
export async function startSso(
  apiBase: string,
  { signal, onWaiting }: { signal: AbortSignal; onWaiting: () => void }
): Promise<SsoSession | null> {
  const base = setApiBaseUrl(apiBase);
  if (!base) throw new SsoError("no_server");
  return isTauri() ? startDesktopSso(signal, onWaiting) : startWebSso(base);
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
    async (apiBase: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setError(null);
      setPhase("starting");
      try {
        const session = await startSso(apiBase, {
          signal: controller.signal,
          onWaiting: () => setPhase("waiting"),
        });
        // Web : la page s'en va, on reste « en cours » jusque-là.
        if (!session) return;
        setPhase("idle");
        await onSession(session);
      } catch (e) {
        if (abortRef.current !== controller) return; // relancée entre-temps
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

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    setPhase("idle");
  }, []);

  return { phase, error, setError, start, cancel };
}
