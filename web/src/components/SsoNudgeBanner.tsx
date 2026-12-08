import { useEffect, useState } from "react";
import { getApiBaseUrl } from "../api.ts";
import { isTauri } from "../desktop.ts";
import { useSsoLogin, type SsoSession } from "../sso.ts";
import type { User } from "../types.ts";

// Bandeau de transition vers Keycloak : affiché (connexion Keycloak active sur
// le serveur) à qui s'est connecté par mot de passe ou n'a pas encore relié son
// compte. « Relier mon compte Keycloak » lance la connexion Keycloak pour CE
// compte (`link`) : réussie, elle renouvelle la session du même compte, relié
// par son adresse e-mail. Si l'adresse de Keycloak est différente, rien n'est
// créé ni changé : le serveur refuse (email_mismatch) et le message le dit.
// Masquable, pour 7 jours, sur cet appareil.
const DISMISS_PREFIX = "chat_sso_nudge_dismissed:";
const DISMISS_FOR_MS = 7 * 24 * 60 * 60_000;

function dismissedRecently(userId: string) {
  try {
    const at = Number(localStorage.getItem(DISMISS_PREFIX + userId));
    return at > 0 && Date.now() - at < DISMISS_FOR_MS;
  } catch {
    return false;
  }
}

/** Ce compte doit-il encore passer à Keycloak ? */
export function needsSsoNudge(user: User) {
  return user.lastLoginMethod === "password" || user.ssoLinked === false;
}

interface SsoNudgeBannerProps {
  user: User;
  /** Échec d'un retour de Keycloak déjà traité (web), message prêt à afficher. */
  initialError?: string | null;
  /** `initialError` est repris par le bandeau : le parent peut l'oublier. */
  onInitialErrorTaken?: () => void;
  onSession: (session: SsoSession) => void | Promise<void>;
}

export default function SsoNudgeBanner({
  user,
  initialError,
  onInitialErrorTaken,
  onSession,
}: SsoNudgeBannerProps) {
  const [dismissed, setDismissed] = useState(() => dismissedRecently(user.id));
  const sso = useSsoLogin(onSession, initialError);
  // Le message vit désormais ici (✕ l'efface) : sans ceci, il resurgirait sur
  // l'écran de connexion après une déconnexion.
  useEffect(() => {
    if (initialError) onInitialErrorTaken?.();
  }, [initialError, onInitialErrorTaken]);
  // Une erreur reste affichée même si le compte n'a plus besoin du rappel.
  if (!sso.error && (dismissed || !needsSsoNudge(user))) return null;

  const desktop = isTauri();
  // Même placement que le bandeau de mise à jour (UpdateBanner) : en bas sur
  // mobile (web/PWA), en haut ailleurs.
  const layout = desktop ? "border-b" : "order-last md:order-0 border-t md:border-b";

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_PREFIX + user.id, String(Date.now()));
    } catch {
      /* stockage indisponible : masqué jusqu'au rechargement seulement */
    }
    sso.cancel();
    sso.setError(null);
    setDismissed(true);
  }

  return (
    <div
      className={`bg-amber-100 ${layout} border-amber-300 text-amber-900 px-4 py-2 text-sm flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0`}
      style={
        desktop ? undefined : { paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }
      }
    >
      <div className="min-w-0 flex-1">
        <span className="font-semibold">Le chat passe à la connexion Keycloak.</span>{" "}
        <span className="text-xs opacity-80">
          Pas de compte Keycloak ? Demandez-le à l'informatique.
        </span>
      </div>
      {sso.phase === "waiting" ? (
        <div className="flex items-center gap-2">
          <span>Connexion en cours dans votre navigateur…</span>
          <button
            onClick={sso.cancel}
            className="px-3 py-1 rounded-md border border-amber-400 hover:bg-amber-200"
          >
            Annuler
          </button>
        </div>
      ) : (
        <button
          onClick={() => sso.start(getApiBaseUrl(), { link: user.id })}
          disabled={sso.phase !== "idle"}
          className="px-3 py-1 rounded-md bg-amber-600 text-white font-medium hover:bg-amber-700 disabled:opacity-60"
        >
          {sso.phase === "starting" ? "…" : "Relier mon compte Keycloak"}
        </button>
      )}
      <button
        onClick={dismiss}
        aria-label="Me le rappeler plus tard"
        title="Me le rappeler dans 7 jours"
        className="text-amber-700 hover:text-amber-900 px-1"
      >
        ✕
      </button>
      {sso.error && <div className="basis-full text-red-700">{sso.error}</div>}
    </div>
  );
}
