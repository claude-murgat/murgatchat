import { useState, useEffect, useCallback, type FormEvent, type ReactNode } from "react";
import { api, setToken, getApiBaseUrl, setApiBaseUrl, pingServer } from "../api.ts";
import type { SsoConfig, User } from "../types.ts";
import { tokenFromUrl, clearUrlQuery } from "../urlQuery.ts";
import { useSsoLogin, type SsoSession } from "../sso.ts";
// Intégré au bundle (data URI) : affiché hors ligne et dans l'appli de bureau.
import logoBlanc from "../brand/logo-murgat-chat-blanc.svg?inline";

/** Écran courant du formulaire. */
type Mode = "login" | "register" | "forgot" | "reset";

/** Champs saisis — un seul état partagé par tous les modes. */
interface FormState {
  emailOrUsername: string;
  email: string;
  username: string;
  displayName: string;
  password: string;
}

/** Résultat du bouton « Tester » sur l'adresse du serveur. */
interface ServerStatus {
  ok: boolean;
  msg: string;
}

/**
 * Réponse de GET /auth/invitations/:token — ou `{ error: true }` posé localement
 * quand la vérification elle-même a échoué (serveur injoignable) : d'où des
 * champs tous optionnels.
 */
interface InviteInfo {
  valid?: boolean;
  email?: string;
  accepted?: boolean;
  expired?: boolean;
  error?: boolean;
}

/** Réponse de GET /auth/password-reset/:token (même convention d'échec local). */
interface ResetInfo {
  valid?: boolean;
  expired?: boolean;
  used?: boolean;
  email?: string;
  error?: boolean;
}

interface LoginProps {
  onLoggedIn: (user: User) => void;
  /** Session enregistrée non reprise faute de serveur joignable (jeton conservé). */
  resumeFailed?: boolean;
  /** Relance immédiate de la reprise de session (sinon retentée en arrière-plan). */
  onRetryResume?: () => void;
  /** Pourquoi le serveur a fermé la session en cours (compte désactivé…). */
  sessionNotice?: string | null;
  /** Échec du retour de Keycloak (web), message prêt à afficher. */
  ssoError?: string | null;
  /** Bandeau en haut de l'écran (mise à jour de l'app de bureau). */
  topBanner?: ReactNode;
}

// Connexion Keycloak inconnue (serveur injoignable ou antérieur) : seulement le
// mot de passe, comme avant.
const SSO_OFF: SsoConfig = { enabled: false, passwordLogin: true };

export default function Login({
  onLoggedIn,
  resumeFailed,
  onRetryResume,
  sessionNotice,
  ssoError,
  topBanner,
}: LoginProps) {
  const urlInvite = tokenFromUrl("invite");
  const urlReset = tokenFromUrl("reset");
  const initialMode: Mode = urlReset ? "reset" : urlInvite ? "register" : "login";
  const [mode, setMode] = useState<Mode>(initialMode);

  const [form, setForm] = useState<FormState>({
    emailOrUsername: "",
    email: "",
    username: "",
    displayName: "",
    password: "",
  });
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState(() => getApiBaseUrl());
  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [testing, setTesting] = useState(false);
  // `needsBootstrap` is read from /health and signals a fresh deploy with no
  // accounts yet, so the UI surfaces "create the admin account" instead of
  // hiding the option behind the misleading "I have an invitation" link.
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  // Connexion Keycloak du serveur saisi (GET /auth/sso/config), relue quand
  // l'adresse change. `passwordLogin` faux : seul le bouton Keycloak reste.
  const [sso, setSso] = useState<SsoConfig>(SSO_OFF);
  const [ssoReloadKey, setSsoReloadKey] = useState(0);
  const onSsoSession = useCallback(
    (session: SsoSession) => {
      setToken(session.token);
      onLoggedIn(session.user);
    },
    [onLoggedIn]
  );
  const ssoLogin = useSsoLogin(onSsoSession, ssoError);
  const passwordAllowed = sso.passwordLogin;
  // Mot de passe coupé : l'écran se réduit au bouton Keycloak, même arrivé par
  // un lien d'invitation ou de réinitialisation (un message dit pourquoi).
  const view: Mode = passwordAllowed ? mode : "login";
  const linkNotice = passwordAllowed
    ? null
    : urlInvite
      ? "Les inscriptions passent désormais par Keycloak : connectez-vous avec votre compte Keycloak, votre compte du chat sera créé."
      : urlReset
        ? "La connexion par mot de passe est désactivée : connectez-vous avec votre compte Keycloak."
        : null;

  // Invite flow
  const [inviteCode, setInviteCode] = useState(urlInvite);
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [inviteChecking, setInviteChecking] = useState(false);

  // Forgot flow
  const [forgotId, setForgotId] = useState("");

  // Reset flow
  const [resetCode, setResetCode] = useState(urlReset);
  const [resetInfo, setResetInfo] = useState<ResetInfo | null>(null); // {valid, expired, used, email}
  const [resetChecking, setResetChecking] = useState(false);

  function update(k: keyof FormState, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function testServer() {
    setTesting(true);
    setServerStatus(null);
    try {
      const health = await pingServer(serverUrl);
      setNeedsBootstrap(!!health?.needsBootstrap);
      setServerStatus({ ok: true, msg: "Serveur joignable ✓" });
    } catch (err) {
      setServerStatus({
        ok: false,
        msg: `Injoignable : ${(err instanceof Error ? err.message : "") || "erreur"}`,
      });
    } finally {
      setTesting(false);
    }
  }

  // Probe /health silently on mount and whenever the server URL changes (debounced),
  // so the bootstrap banner appears without the user clicking "Tester" first.
  // Don't reset to `false` on failure: a slow/failing background probe must not
  // overwrite a confirmed-true value coming from the explicit "Tester" handler
  // (the two run concurrently — settle order isn't guaranteed).
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const health = await pingServer(serverUrl);
        setNeedsBootstrap(!!health?.needsBootstrap);
      } catch {
        /* unreachable — keep the last known value */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [serverUrl]);

  // Même rythme pour la configuration Keycloak. Un échec (serveur injoignable,
  // ou antérieur à la connexion Keycloak) vaut « pas de Keycloak ».
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const config = await api.ssoConfig(serverUrl);
        if (!cancelled) setSso({ enabled: !!config.enabled, passwordLogin: config.passwordLogin !== false });
      } catch {
        if (!cancelled) setSso(SSO_OFF);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [serverUrl, ssoReloadKey]);

  // Validate the invitation code when registering, to prefill the email.
  // Skipped in bootstrap (no accounts yet → no invitations exist either).
  useEffect(() => {
    if (mode !== "register" || needsBootstrap) {
      setInvite(null);
      return;
    }
    const code = inviteCode.trim();
    if (!code) {
      setInvite(null);
      return;
    }
    setInviteChecking(true);
    const t = setTimeout(async () => {
      try {
        setApiBaseUrl(serverUrl);
        setInvite(await api.getInvitation(code));
      } catch {
        setInvite({ error: true });
      } finally {
        setInviteChecking(false);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [inviteCode, mode, serverUrl, needsBootstrap]);

  // Validate the reset code, to show the (masked) email.
  useEffect(() => {
    if (mode !== "reset") return;
    const code = resetCode.trim();
    if (!code) {
      setResetInfo(null);
      return;
    }
    setResetChecking(true);
    const t = setTimeout(async () => {
      try {
        setApiBaseUrl(serverUrl);
        setResetInfo(await api.getPasswordReset(code));
      } catch {
        setResetInfo({ valid: false, error: true });
      } finally {
        setResetChecking(false);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [resetCode, mode, serverUrl]);

  const inviteOk = !!invite?.valid;
  const inviteHint = !inviteCode.trim()
    ? null
    : inviteChecking
    ? "Vérification…"
    : invite?.error
    ? "Impossible de vérifier — vérifiez l'adresse du serveur."
    : invite?.valid
    ? `Invitation valide pour ${invite.email}`
    : invite?.accepted
    ? "Invitation déjà utilisée."
    : invite?.expired
    ? "Invitation expirée."
    : "Invitation introuvable.";

  const resetOk = !!resetInfo?.valid;
  const resetHint = !resetCode.trim()
    ? null
    : resetChecking
    ? "Vérification…"
    : resetInfo?.error
    ? "Impossible de vérifier — vérifiez l'adresse du serveur."
    : resetInfo?.valid
    ? `Code valide${resetInfo.email ? ` pour ${resetInfo.email}` : ""}`
    : resetInfo?.used
    ? "Code déjà utilisé."
    : resetInfo?.expired
    ? "Code expiré."
    : "Code introuvable.";

  function switchMode(next: Mode) {
    setError(null);
    setInfo(null);
    setMode(next);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Mot de passe coupé : le formulaire est masqué (Entrée dans l'adresse du
    // serveur ne doit rien envoyer).
    if (!passwordAllowed) return;
    const base = setApiBaseUrl(serverUrl);
    if (!base) {
      setError("Indiquez l'adresse du serveur (ex. https://chat.exemple.fr).");
      return;
    }
    setServerUrl(base);
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "login") {
        const res = await api.login({
          emailOrUsername: form.emailOrUsername.trim(),
          password: form.password,
        });
        setToken(res.token);
        onLoggedIn(res.user);
      } else if (mode === "register") {
        const code = inviteCode.trim();
        if (code && !inviteOk) {
          setError("Invitation invalide ou expirée.");
          return;
        }
        // `token` n'est ajouté qu'en flux invitation (voir juste en dessous).
        const body: {
          email: string;
          username: string;
          displayName: string;
          password: string;
          token?: string;
        } = {
          // `inviteOk` implique `invite.email` non vide (garanti par le serveur),
          // mais le booléen ne porte pas cette information pour TS.
          email: (inviteOk ? invite!.email! : form.email).trim(),
          username: form.username.trim(),
          displayName: form.displayName.trim(),
          password: form.password,
        };
        if (inviteOk) body.token = code;
        const res = await api.register(body);
        setToken(res.token);
        onLoggedIn(res.user);
      } else if (mode === "forgot") {
        await api.forgotPassword(forgotId.trim());
        setInfo(
          "Si un compte correspond, un e-mail vient d'être envoyé avec un lien et un code de réinitialisation."
        );
      } else if (mode === "reset") {
        const code = resetCode.trim();
        if (!code || !resetOk) {
          setError("Code de réinitialisation invalide ou expiré.");
          return;
        }
        if ((form.password || "").length < 6) {
          setError("Le mot de passe doit faire au moins 6 caractères.");
          return;
        }
        const res = await api.resetPassword(code, form.password);
        clearUrlQuery();
        setToken(res.token);
        onLoggedIn(res.user);
      }
    } catch (err) {
      const message = (err instanceof Error ? err.message : "") || "Erreur";
      if (message === "password_login_disabled") {
        // Coupé par un admin depuis l'affichage de l'écran : on le relit.
        setError("La connexion par mot de passe est désactivée : connectez-vous avec Keycloak.");
        setSsoReloadKey((k) => k + 1);
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  function startSso() {
    setError(null);
    setInfo(null);
    const base = setApiBaseUrl(serverUrl);
    if (base) setServerUrl(base);
    ssoLogin.start(base);
  }

  const subtitle =
    view === "login"
      ? needsBootstrap && passwordAllowed
        ? "Ce serveur n'a pas encore de compte."
        : "Bon retour parmi nous."
      : view === "register"
      ? needsBootstrap
        ? "Création du compte admin (premier compte du serveur)."
        : "Inscription sur invitation."
      : view === "forgot"
      ? "Réinitialiser votre mot de passe."
      : "Choisissez un nouveau mot de passe.";

  return (
    <div className="min-h-screen flex flex-col bg-linear-to-br from-aubergine-900 via-aubergine-800 to-aubergine-700">
      {topBanner}
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white text-slate-900 rounded-xl shadow-2xl overflow-hidden">
          <div className="bg-aubergine-700 text-white p-6">
            <div className="flex items-center gap-2 text-2xl font-bold">
              {/* Logo de Murgat Chat, en blanc sur l'aubergine de l'en-tête. */}
              <img src={logoBlanc} alt="" className="w-9 h-9 shrink-0" draggable={false} />
              Chat
            </div>
            <p className="opacity-80 mt-1 text-sm">{subtitle}</p>
          </div>
          <form onSubmit={submit} className="p-6 space-y-3">
            <div className="space-y-1 pb-2 border-b border-slate-100">
              <label className="text-xs font-medium text-slate-600">Adresse du serveur</label>
              <div className="flex gap-2">
                <input
                  className="flex-1 border rounded-md px-3 py-2 text-sm"
                  placeholder="Adresse du serveur (ex. https://chat.exemple.fr)"
                  value={serverUrl}
                  onChange={(e) => {
                    setServerUrl(e.target.value);
                    setServerStatus(null);
                  }}
                />
                <button
                  type="button"
                  onClick={testServer}
                  disabled={testing || !serverUrl.trim()}
                  className="px-3 py-2 text-sm rounded-md border border-slate-300 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  {testing ? "…" : "Tester"}
                </button>
              </div>
              {serverStatus && (
                <div className={`text-xs ${serverStatus.ok ? "text-green-600" : "text-red-600"}`}>
                  {serverStatus.msg}
                </div>
              )}
            </div>

            {view === "login" && sessionNotice && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <div className="font-semibold">Session fermée</div>
                <div className="opacity-90 mt-0.5">{sessionNotice}</div>
              </div>
            )}

            {view === "login" && resumeFailed && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                <div className="font-semibold">Serveur injoignable</div>
                <div className="opacity-90 mt-0.5">
                  Votre session n'a pas pu être reprise : le serveur ne répond pas. Elle sera
                  reprise automatiquement dès son retour — inutile de vous reconnecter.
                </div>
                <button
                  type="button"
                  onClick={onRetryResume}
                  className="mt-2 font-semibold underline"
                >
                  Réessayer maintenant
                </button>
              </div>
            )}

            {view === "login" && needsBootstrap && passwordAllowed && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <div className="font-semibold">Premier démarrage 🎉</div>
                <div className="opacity-90 mt-0.5">
                  Ce serveur n'a pas encore de compte. Créez le compte administrateur ci-dessous.
                </div>
                <button
                  type="button"
                  onClick={() => switchMode("register")}
                  className="mt-2 text-amber-900 font-semibold underline"
                >
                  Créer le compte admin
                </button>
              </div>
            )}

            {view === "login" && linkNotice && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                {linkNotice}
              </div>
            )}

            {view === "login" && sso.enabled && (
              <div className="space-y-2">
                {ssoLogin.phase === "waiting" ? (
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 flex items-center gap-3">
                    <span className="flex-1">Connexion en cours dans votre navigateur…</span>
                    <button
                      type="button"
                      onClick={ssoLogin.cancel}
                      className="px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50"
                    >
                      Annuler
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="text-xs text-slate-500 text-center">Compte Charles Murgat</p>
                    <button
                      type="button"
                      onClick={startSso}
                      disabled={ssoLogin.phase !== "idle" || busy}
                      className="w-full bg-aubergine-700 hover:bg-aubergine-800 text-white font-medium rounded-md py-2 disabled:opacity-60"
                    >
                      {ssoLogin.phase === "starting" ? "…" : "Se connecter avec Keycloak"}
                    </button>
                  </>
                )}
                {ssoLogin.error && <div className="text-sm text-red-600">{ssoLogin.error}</div>}
                {/* Keycloak seul : qui n'y a pas de compte doit savoir à qui le demander. */}
                {!passwordAllowed && (
                  <p className="text-xs text-slate-500 text-center">
                    Pas de compte Keycloak ? Demandez-le à l'informatique.
                  </p>
                )}
                {passwordAllowed && (
                  <div className="flex items-center gap-3 pt-2 text-xs text-slate-400">
                    <span className="h-px flex-1 bg-slate-200" />
                    ou avec un mot de passe
                    <span className="h-px flex-1 bg-slate-200" />
                  </div>
                )}
              </div>
            )}

            {view === "login" && passwordAllowed && (
              <input
                className="w-full border rounded-md px-3 py-2"
                placeholder="email ou nom d'utilisateur"
                value={form.emailOrUsername}
                onChange={(e) => update("emailOrUsername", e.target.value)}
                required
              />
            )}

            {view === "register" && (
              <>
                {!needsBootstrap && (
                  <div className="space-y-1">
                    <input
                      className="w-full border rounded-md px-3 py-2"
                      placeholder="Code d'invitation"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                    />
                    {inviteHint && (
                      <div className={`text-xs ${inviteOk ? "text-green-600" : "text-slate-500"}`}>
                        {inviteHint}
                      </div>
                    )}
                  </div>
                )}
                <input
                  className={`w-full border rounded-md px-3 py-2 ${
                    inviteOk ? "bg-slate-50 text-slate-500" : ""
                  }`}
                  placeholder="Email (ex. claude.murgat@exemple.fr)"
                  type="email"
                  value={inviteOk ? invite!.email : form.email}
                  onChange={(e) => update("email", e.target.value)}
                  readOnly={inviteOk}
                  required
                />
                <input
                  className="w-full border rounded-md px-3 py-2"
                  placeholder="Nom affiché (ex. Claude Murgat)"
                  value={form.displayName}
                  onChange={(e) => update("displayName", e.target.value)}
                  required
                />
                <input
                  className="w-full border rounded-md px-3 py-2"
                  placeholder="Nom d'utilisateur (ex. claudem)"
                  value={form.username}
                  onChange={(e) => update("username", e.target.value)}
                  required
                />
              </>
            )}

            {view === "forgot" && (
              <input
                className="w-full border rounded-md px-3 py-2"
                placeholder="email ou nom d'utilisateur"
                value={forgotId}
                onChange={(e) => setForgotId(e.target.value)}
                required
              />
            )}

            {view === "reset" && (
              <div className="space-y-1">
                <input
                  className="w-full border rounded-md px-3 py-2"
                  placeholder="Code de réinitialisation"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  required
                />
                {resetHint && (
                  <div className={`text-xs ${resetOk ? "text-green-600" : "text-slate-500"}`}>
                    {resetHint}
                  </div>
                )}
              </div>
            )}

            {passwordAllowed && view !== "forgot" && (
              <div className="relative">
                <input
                  className="w-full border rounded-md px-3 py-2 pr-11"
                  placeholder={mode === "reset" ? "Nouveau mot de passe" : "Mot de passe"}
                  type={showPassword ? "text" : "password"}
                  value={form.password}
                  onChange={(e) => update("password", e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  title={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? (
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.242 4.242L9.88 9.88" />
                    </svg>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .64C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                    </svg>
                  )}
                </button>
              </div>
            )}

            {error && <div className="text-sm text-red-600">{error}</div>}
            {info && <div className="text-sm text-green-700">{info}</div>}

            {passwordAllowed && (
              <button
                type="submit"
                disabled={
                  busy ||
                  ssoLogin.phase !== "idle" ||
                  (mode === "register" && !needsBootstrap && !!inviteCode.trim() && !inviteOk) ||
                  (mode === "reset" && !!resetCode.trim() && !resetOk)
                }
                className={`w-full font-medium rounded-md py-2 disabled:opacity-60 ${
                  // Keycloak en bouton principal : le mot de passe passe au second plan.
                  sso.enabled && mode === "login"
                    ? "border border-aubergine-700 text-aubergine-700 hover:bg-slate-50"
                    : "bg-aubergine-700 hover:bg-aubergine-800 text-white"
                }`}
              >
                {busy
                  ? "..."
                  : mode === "login"
                  ? "Se connecter"
                  : mode === "register"
                  ? needsBootstrap
                    ? "Créer le compte admin"
                    : "S'inscrire"
                  : mode === "forgot"
                  ? "Envoyer le lien"
                  : "Définir le mot de passe"}
              </button>
            )}

            {passwordAllowed && (
              <div className="flex flex-col gap-1">
                {mode === "login" && (
                  <>
                    {!needsBootstrap && (
                      <button
                        type="button"
                        onClick={() => switchMode("register")}
                        className="w-full text-aubergine-700 text-sm hover:underline"
                      >
                        J'ai une invitation — s'inscrire
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => switchMode("forgot")}
                      className="w-full text-aubergine-700 text-sm hover:underline"
                    >
                      Mot de passe oublié ?
                    </button>
                  </>
                )}
                {mode === "register" && (
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="w-full text-aubergine-700 text-sm hover:underline"
                  >
                    Déjà un compte ? Se connecter
                  </button>
                )}
                {(mode === "forgot" || mode === "reset") && (
                  <>
                    {mode === "forgot" && (
                      <button
                        type="button"
                        onClick={() => switchMode("reset")}
                        className="w-full text-aubergine-700 text-sm hover:underline"
                      >
                        J'ai déjà un code — réinitialiser
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        clearUrlQuery();
                        switchMode("login");
                      }}
                      className="w-full text-aubergine-700 text-sm hover:underline"
                    >
                      Retour à la connexion
                    </button>
                  </>
                )}
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
