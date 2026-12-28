import { useEffect, useState, useCallback, useRef } from "react";
import type { Socket } from "socket.io-client";
import { api, getToken, setToken, checkContract } from "./api.ts";
import { NotificationEventSchema } from "../../shared/contracts.ts";
import { getSocket, closeSocket, setSocketToken } from "./socket.ts";
import {
  notify,
  isWindowFocused,
  ensureReady,
  setTrayBadge,
  setDesktopBadge,
  isTauri,
  checkDesktopUpdate,
  installDesktopUpdate,
} from "./desktop.ts";
import {
  ensurePwaReady,
  unsubscribePush,
  resubscribeIfNeeded,
  closeChannelNotifications,
  setOpenChannel,
} from "./pwa.ts";
import Login from "./components/Login.tsx";
import Sidebar from "./components/Sidebar.tsx";
import ChannelView from "./components/ChannelView.tsx";
import NewChannelModal from "./components/NewChannelModal.tsx";
import ChannelDetailsModal from "./components/ChannelDetailsModal.tsx";
import type { DetailsTab } from "./components/ChannelDetailsModal.tsx";
import NameGroupModal from "./components/NameGroupModal.tsx";
import BrowseChannelsModal from "./components/BrowseChannelsModal.tsx";
import NewDmModal from "./components/NewDmModal.tsx";
import DndModal from "./components/DndModal.tsx";
import InviteModal from "./components/InviteModal.tsx";
import ProfileModal from "./components/ProfileModal.tsx";
import AdminPanelModal from "./components/AdminPanelModal.tsx";
import PreferencesModal from "./components/PreferencesModal.tsx";
import BugReportModal from "./components/BugReportModal.tsx";
import UpdateBanner from "./components/UpdateBanner.tsx";
import InstallPwaBanner from "./components/InstallPwaBanner.tsx";
import SsoNudgeBanner from "./components/SsoNudgeBanner.tsx";
import {
  SsoError,
  completeSsoReturn,
  ssoErrorCode,
  ssoErrorMessage,
  ssoReturnOnce,
  type SsoSession,
} from "./sso.ts";
import { checkForUpdate } from "./version.ts";
import { setLogContext, logEvent } from "./logbuffer.ts";
import {
  hasSalonHeir,
  isOnlySalonAdmin,
  needsGroupName,
  salonPeople,
  serverHasSalonAdmins,
} from "./channelRules.ts";
import type {
  Channel,
  Message,
  NotificationEvent,
  NotifyLevel,
  SsoConfig,
  Toast,
  UpdateInfo,
  User,
  ClaudeExpert,
} from "./types.ts";

// Message tel qu'il arrive sur le socket : la même forme que le contrat partagé,
// mais les dates n'ont pas encore été coercées par zod — elles transitent en
// chaînes ISO sur le fil (seul `createdAt` est relu ici, pour l'aperçu latéral).
type WireMessage = Omit<Message, "createdAt"> & { createdAt: string };

// L'objet Update du plugin updater Tauri (null = aucune mise à jour) : dérivé de
// checkDesktopUpdate() pour rester aligné sur desktop.ts sans le redéclarer.
type DesktopUpdate = Awaited<ReturnType<typeof checkDesktopUpdate>>;

// Per-user memory of the last conversation actually viewed, so every client
// (web / desktop / PWA) reopens straight into it instead of the first channel.
// Keyed by user id so two accounts on one device don't cross over. Wrapped in
// try/catch because localStorage throws in private mode / when storage is full.
const LAST_CHANNEL_PREFIX = "murgat:lastChannel:";
function loadLastChannelId(userId: string | null | undefined): string | null {
  if (!userId || typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(LAST_CHANNEL_PREFIX + userId) || null;
  } catch {
    return null;
  }
}
function saveLastChannelId(
  userId: string | null | undefined,
  channelId: string | null | undefined
) {
  if (!userId || !channelId || typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(LAST_CHANNEL_PREFIX + userId, channelId);
  } catch {
    // Non-fatal: the app just won't remember the last channel on this device.
  }
}

// Notifications de conversations déjà lues — ici ou sur un autre appareil, p. ex.
// lues sur le PC pendant que le téléphone dormait : on les retire du volet dès
// que la liste fraîche des salons le révèle (ouverture, retour au premier plan).
// `askedAt` : instant de la requête. Seules les notifications affichées AVANT
// sont concernées — une réponse calculée avant l'arrivée d'un nouveau message le
// dirait « lu » et fermerait sa notification toute fraîche.
function closeReadChannelNotifications(channels: Channel[], askedAt: number) {
  closeChannelNotifications(
    channels.filter((c) => !c.unread).map((c) => c.id),
    askedAt
  );
}

// Resynchronisation de la liste des conversations : la réponse du serveur fait
// foi, sans défaire ce qu'un évènement temps réel a apporté PENDANT la requête —
// un aperçu local plus récent est gardé avec son non-lu, et un salon absent de la
// réponse (créé ou rejoint entre-temps) est conservé. Un salon déjà connu au
// lancement de la requête et absent de la réponse, lui, a disparu pendant une
// coupure (retiré, supprimé) : il est retiré. `seenId`, le salon sous les yeux de
// l'utilisateur (ouvert, fenêtre active), reste lu. Fenêtre absente, on n'en passe
// aucun : le non-lu du salon ouvert doit survivre, c'est le point du tray.
function mergeChannels(
  prev: Channel[],
  fresh: Channel[],
  seenId: string | null,
  knownBefore?: Set<string>
) {
  const merged = fresh.map((c) => {
    const local = prev.find((p) => p.id === c.id);
    const newerLocally =
      local?.lastMessage &&
      (!c.lastMessage ||
        new Date(local.lastMessage.createdAt) > new Date(c.lastMessage.createdAt));
    const next = newerLocally
      ? { ...c, lastMessage: local.lastMessage, unread: local.unread || c.unread }
      : c;
    return next.id === seenId ? { ...next, unread: false } : next;
  });
  const known = new Set(fresh.map((c) => c.id));
  return [...merged, ...prev.filter((c) => !known.has(c.id) && !knownBefore?.has(c.id))];
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [channels, setChannels] = useState<Channel[]>([]);
  // Experts Claude ouverts sur ce serveur (section CLAUDE de la barre latérale).
  const [claudeExperts, setClaudeExperts] = useState<ClaudeExpert[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  // Message à mettre en évidence après ouverture depuis la recherche (#319).
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);
  // Photos reçues via la feuille de partage de l'OS (Web Share Target, #346),
  // à attacher au Composer de la conversation ouverte.
  const [sharedFiles, setSharedFiles] = useState<File[] | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [showNewChannel, setShowNewChannel] = useState(false);
  // Pre-fills the create-channel modal name when launched from the search field.
  const [newChannelName, setNewChannelName] = useState("");
  const [showNewDm, setShowNewDm] = useState(false);
  const [showDnd, setShowDnd] = useState(false);
  // Panneau « Détails » d'un salon (nom, membres, quitter…) : ouvert depuis son
  // en-tête ou depuis le menu contextuel de la barre latérale. « + Membres »
  // l'ouvre sur l'onglet des membres, le curseur dans la recherche : on y
  // ajoute et retire les personnes au même endroit.
  const [details, setDetails] = useState<{
    channelId: string;
    tab: DetailsTab;
    focusMemberSearch?: boolean;
  } | null>(null);
  const [showBrowse, setShowBrowse] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [showBugReport, setShowBugReport] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  // Peut recevoir `undefined` : c'est le type de `UpdateInfo.latest`, recopié tel
  // quel au clic sur « Ignorer » (la comparaison plus bas reste stricte).
  const [dismissedVersion, setDismissedVersion] = useState<string | null | undefined>(null);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(() => new Set());
  const [typingByChannel, setTypingByChannel] = useState<Record<string, string[]>>({});
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const activeChannelIdRef = useRef<string | null>(null);
  // Miroir de `channels` lisible depuis un gestionnaire d'évènement, sans passer
  // par un updater d'état (voir le gestionnaire "notification" plus bas).
  const channelsRef = useRef<Channel[]>([]);
  // Tracks whether a History sentinel is pushed for the open conversation, so the
  // phone's back button closes it instead of leaving the app (mobile layout only).
  const backSentinelRef = useRef(false);
  // Tracks whether the cold-start History guard has been seeded (see effect below).
  const historyGuardRef = useRef(false);
  // The Tauri Update object from the last desktop update check (installed on demand).
  const desktopUpdateRef = useRef<DesktopUpdate>(null);

  // Reprise de la session enregistrée. Seul un refus explicite du serveur (401/403 :
  // jeton invalide ou expiré, compte désactivé) déconnecte. Une erreur réseau ou un
  // serveur indisponible garde le jeton : l'écran de connexion le signale et la
  // reprise est retentée en arrière-plan. L'ancien `.catch(() => setToken(null))`
  // déconnectait au moindre échec — l'app desktop, lancée à l'ouverture de session
  // (TSE) souvent avant que le réseau soit prêt, perdait ainsi sa session au
  // démarrage. Même règle que l'app mobile (#42). « Réessayer » incrémente resumeKey.
  const [resumeFailed, setResumeFailed] = useState(false);
  const [resumeKey, setResumeKey] = useState(0);
  // Pourquoi le serveur a fermé la session (affiché sur l'écran de connexion).
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  // Faux tant que la liste des salons n'est pas arrivée (ou que sa 1re requête n'a
  // pas échoué) : l'écran « Chargement… » reste affiché au lieu d'une liste vide
  // (« Aucun salon ») qui basculait ensuite sur la dernière conversation.
  const [channelsReady, setChannelsReady] = useState(false);
  // Retour de Keycloak (web/PWA) trouvé dans l'adresse au chargement : déjà
  // retiré de l'adresse (sso.ts), il est échangé AVANT la reprise de session,
  // qu'il ouvre ou remplace (« Relier mon compte Keycloak »).
  const [ssoReturn, setSsoReturn] = useState(() => ssoReturnOnce());
  // Échec de ce retour : affiché par l'écran de connexion ou le bandeau Keycloak.
  const [ssoError, setSsoError] = useState<string | null>(null);
  // Connexion Keycloak du serveur (bandeau, profil, administration) ; null =
  // inconnue (serveur antérieur, injoignable) : comme désactivée.
  const [ssoConfig, setSsoConfig] = useState<SsoConfig | null>(null);
  const signedIn = !!user;
  useEffect(() => {
    if (!ssoReturn) return;
    let cancelled = false;
    completeSsoReturn(ssoReturn)
      .then((session) => {
        if (cancelled) return;
        setToken(session.token);
        setUser(session.user);
        setResumeFailed(false);
        setSessionNotice(null);
        setBootstrapped(true);
      })
      .catch((e) => {
        // Sans session : l'écran de connexion le dit. Avec une session déjà
        // ouverte (bouton « Relier »), elle reprend et le bandeau le dit.
        if (!cancelled) setSsoError(ssoErrorMessage(ssoErrorCode(e)));
      })
      .finally(() => {
        if (!cancelled) setSsoReturn(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ssoReturn]);

  useEffect(() => {
    if (signedIn || ssoReturn) return;
    if (!getToken()) {
      setBootstrapped(true);
      return;
    }
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const resume = (attempt: number) => {
      api
        .me()
        .then((res) => {
          if (cancelled) return;
          setUser(res.user);
          setResumeFailed(false);
        })
        .catch((e) => {
          if (cancelled) return;
          const status = (e as { status?: number }).status;
          if (status === 401 || status === 403) {
            setToken(null);
            setResumeFailed(false);
          } else {
            setResumeFailed(true);
            retry = setTimeout(() => {
              retry = undefined;
              resume(attempt + 1);
            }, Math.min(30_000, 2_000 * 2 ** attempt));
          }
        })
        .finally(() => {
          if (!cancelled) setBootstrapped(true);
        });
    };
    // Retour du réseau : inutile d'attendre la fin du délai en cours.
    const onOnline = () => {
      if (retry === undefined) return;
      clearTimeout(retry);
      retry = undefined;
      resume(0);
    };
    resume(0);
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      clearTimeout(retry);
      window.removeEventListener("online", onOnline);
    };
  }, [signedIn, resumeKey, ssoReturn]);

  useEffect(() => {
    channelsRef.current = channels;
  }, [channels]);

  // Première liste des salons reçue depuis la connexion : celle du chargement
  // initial ou d'une resynchro (socket, retour au premier plan), la première qui
  // aboutit. Sur un réseau instable, le chargement initial échouait et la
  // resynchro remplissait la liste sans jamais rouvrir la dernière conversation.
  // Une seule fois par connexion : la suite ne doit plus changer de conversation.
  const restorePendingRef = useRef(true);
  const userId = user?.id;
  const onChannelsListed = useCallback(
    (list: Channel[]) => {
      setChannelsReady(true);
      if (!userId || !restorePendingRef.current) return;
      restorePendingRef.current = false;
      setActiveChannelId((curr) => {
        if (curr) return curr; // a deep-link / explicit pick already won
        const saved = loadLastChannelId(userId);
        if (saved && list.some((c) => c.id === saved)) return saved;
        return list[0]?.id || null;
      });
    },
    [userId]
  );

  useEffect(() => {
    activeChannelIdRef.current = activeChannelId;
    // Persist the last viewed conversation (never the null "back to list" state
    // on mobile, so the next launch still reopens the real conversation).
    if (user && activeChannelId) saveLastChannelId(user.id, activeChannelId);
  }, [activeChannelId, user]);

  // Conversation ouverte : ses notifications en attente n'ont plus lieu d'être,
  // à l'ouverture comme au retour sur la fenêtre (`desktop:presence` : sous Tauri,
  // seul signal fiable d'un retour depuis le tray). Au retour, le non-lu posé
  // pendant l'absence tombe aussi : le serveur, lui, n'en renvoie pas la nouvelle à
  // l'appareil qui vient de signaler sa lecture.
  useEffect(() => {
    setOpenChannel(activeChannelId);
    if (!activeChannelId) return;
    closeChannelNotifications([activeChannelId]);
    const onBack = () => {
      if (!isWindowFocused()) return;
      closeChannelNotifications([activeChannelId]);
      setChannels((prev) =>
        prev.some((c) => c.id === activeChannelId && c.unread)
          ? prev.map((c) => (c.id === activeChannelId ? { ...c, unread: false } : c))
          : prev
      );
    };
    window.addEventListener("focus", onBack);
    window.addEventListener("desktop:presence", onBack);
    document.addEventListener("visibilitychange", onBack);
    return () => {
      window.removeEventListener("focus", onBack);
      window.removeEventListener("desktop:presence", onBack);
      document.removeEventListener("visibilitychange", onBack);
    };
  }, [activeChannelId]);

  // Keep the diagnostic context (used by bug reports) in sync with the server
  // address and the signed-in user, so a report carries the right header.
  useEffect(() => {
    setLogContext({
      serverUrl: api.url,
      userId: user?.id,
      username: user?.username,
    });
    if (user) logEvent("info", `signed in as @${user.username}`);
  }, [user]);

  // Version check (web/PWA only): the server advertises the published version;
  // if newer, the banner offers a cache-busting refresh. Desktop uses the Tauri
  // updater instead (effect below). Runs on mount, on focus, and every 15 min.
  useEffect(() => {
    if (!user || isTauri()) return;
    let cancelled = false;
    const run = () =>
      checkForUpdate().then((info) => {
        if (!cancelled && info?.updateAvailable) setUpdateInfo(info);
      });
    run();
    const onFocus = () => run();
    window.addEventListener("focus", onFocus);
    const iv = setInterval(run, 15 * 60_000);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      clearInterval(iv);
    };
  }, [user]);

  // Connexion Keycloak du serveur, relue à chaque ouverture de session.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    api.ssoConfig().then(
      (config) => {
        if (!cancelled) setSsoConfig(config);
      },
      () => {
        if (!cancelled) setSsoConfig(null);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Desktop (Tauri): auto-update via the updater plugin. Check the signed GitHub
  // release endpoint; if a newer version exists, surface the SAME banner with an
  // "Installer" action (download + install + relaunch). Au focus et toutes les
  // 15 min aussi : l'app reste des jours dans le tray sans être relancée.
  // Au lancement, connecté ou non : le bandeau s'affiche aussi sur l'écran de
  // connexion. Une app déconnectée (session expirée…) doit pouvoir se mettre à
  // jour, surtout quand le serveur n'accepte plus que des connexions que sa
  // version ne sait pas faire (mot de passe coupé au profit de Keycloak).
  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const run = () =>
      checkDesktopUpdate().then((update) => {
        if (cancelled || !update) return;
        desktopUpdateRef.current = update;
        setUpdateInfo({ updateAvailable: true, latest: update.version });
      });
    run();
    window.addEventListener("focus", run);
    const iv = setInterval(run, 15 * 60_000);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", run);
      clearInterval(iv);
    };
  }, []);

  // Ne dépend que de l'IDENTIFIANT de l'utilisateur : un `setUser` (ne pas
  // déranger, profil, préférences) ne doit pas recréer le socket. Un nouveau
  // socket relance l'effet de chargement de ChannelView, qui vide le fil ; si
  // la requête qui suit reste en plan (réveil de veille), la conversation
  // restait sur « Chargement… ».
  useEffect(() => {
    if (!userId) return;
    const token = getToken();
    // `!` : cet effet ne tourne qu'une fois l'utilisateur authentifié — le jeton
    // est donc présent, là où getSocket() attend une chaîne.
    const s = getSocket(token!);
    setSocket(s);
    let cancelled = false;
    const askedAt = Date.now();
    api
      .listChannels()
      .then((res) => {
        if (cancelled) return;
        setChannels(res.channels);
        closeReadChannelNotifications(res.channels, askedAt);
        onChannelsListed(res.channels);
      })
      // Réseau instable : on affiche l'app, la resynchro (connexion du socket,
      // retour au premier plan) chargera la liste et rouvrira la conversation.
      .catch(() => {
        if (!cancelled) setChannelsReady(true);
      });

    // Liste des experts pour la section CLAUDE — best-effort : un serveur sans
    // pont (ou antérieur à la route) laisse simplement le bouton historique.
    api
      .listClaudeExperts()
      .then((res) => setClaudeExperts((res as { experts?: ClaudeExpert[] }).experts || []))
      .catch(() => setClaudeExperts([]));

    const onNew = (msg: WireMessage) => {
      // Les messages de service arrivent sur `message:system` (ChannelView seul
      // les affiche) : ni aperçu ni non-lu dans la liste, comme côté serveur
      // (LAST_MESSAGE_WHERE). Garde-fou si l'un d'eux passait par ici.
      if (msg.kind === "system") return;
      // Conversation ouverte mais fenêtre absente (tray, autre application) : personne
      // ne lit, le message reste non lu (point du tray, compteur PWA) jusqu'au retour.
      const onScreen = activeChannelIdRef.current === msg.channelId && isWindowFocused();
      setChannels((prev) =>
        prev.map((c) => {
          if (c.id !== msg.channelId) return c;
          const fromMe = msg.author?.id === userId;
          let unread = c.unread;
          if (onScreen) unread = false;
          else if (!fromMe) unread = true;
          return {
            ...c,
            lastMessage: {
              id: msg.id,
              body: msg.body,
              createdAt: msg.createdAt,
              authorId: msg.author?.id,
            },
            unread,
          };
        })
      );
    };
    const onCreated = (channel: Channel & { addedBy?: { id: string; displayName: string } }) => {
      const { addedBy, ...created } = channel;
      setChannels((prev) =>
        prev.some((c) => c.id === created.id) ? prev : [...prev, created]
      );
      // Ajouté par quelqu'un d'autre : on le dit, plutôt qu'un salon qui
      // apparaît sans explication.
      if (addedBy && addedBy.id !== userId) {
        setToast({
          title: `${addedBy.displayName} vous a ajouté`,
          body: created.name || "à un groupe",
          open: () => setActiveChannelId(created.id),
        });
        setTimeout(() => setToast(null), 4500);
      }
    };
    const onUpdated = (msg: WireMessage) => {
      setChannels((prev) =>
        prev.map((c) =>
          c.id === msg.channelId && c.lastMessage?.id === msg.id
            ? { ...c, lastMessage: { ...c.lastMessage, body: msg.body } }
            : c
        )
      );
    };
    const onDeleted = ({ id, channelId }: { id: string; channelId: string }) => {
      setChannels((prev) =>
        prev.map((c) =>
          c.id === channelId && c.lastMessage?.id === id
            ? { ...c, lastMessage: null }
            : c
        )
      );
    };
    const onRemoved = ({
      channelId,
      reason,
      by,
      channelName,
    }: {
      channelId: string;
      reason?: "left" | "removed" | "deleted";
      by?: { id: string; displayName: string };
      channelName?: string | null;
    }) => {
      setChannels((prev) => prev.filter((c) => c.id !== channelId));
      setActiveChannelId((curr) => (curr === channelId ? null : curr));
      setDetails((curr) => (curr?.channelId === channelId ? null : curr));
      // Retiré par un autre membre : la conversation ne disparaît pas sans un mot.
      if (reason === "removed" && by && by.id !== userId) {
        setToast({
          title: `${by.displayName} vous a retiré du groupe`,
          body: channelName || "",
          open: () => {},
        });
        setTimeout(() => setToast(null), 4500);
      }
    };
    // Conversation directe masquée (ou rouverte) depuis un autre appareil.
    const onHidden = ({ channelId, hiddenAt }: { channelId: string; hiddenAt: string | null }) =>
      setChannels((prev) => prev.map((c) => (c.id === channelId ? { ...c, hiddenAt } : c)));
    // Salon renommé / modifié (par un membre, ou un admin) : on fusionne les
    // champs stables en gardant le non-lu et le niveau de notif locaux, calculés
    // pour cet appareil (le payload est personnalisé par membre côté serveur).
    const onChannelPatched = (updated: Channel) => {
      setChannels((prev) =>
        prev.map((c) =>
          c.id === updated.id
            ? { ...updated, unread: c.unread, notifyLevel: c.notifyLevel }
            : c
        )
      );
    };
    // Membres du salon, et ses admins : un serveur 1.6.0 n'envoie pas
    // `adminIds`, on garde alors ce qu'on a (rien).
    const onMembers = ({
      channelId,
      members,
      adminIds,
    }: {
      channelId: string;
      members: User[];
      adminIds?: string[];
    }) => {
      setChannels((prev) =>
        prev.map((c) =>
          c.id === channelId ? { ...c, members, ...(adminIds ? { adminIds } : {}) } : c
        )
      );
    };
    // Compte supprimé par un admin : ses messages ont disparu, aperçus compris
    // (même traitement que message:deleted ; la resynchro suivante complète).
    const onUserDeleted = ({ userId }: { userId: string }) => {
      setChannels((prev) =>
        prev.map((c) => (c.lastMessage?.authorId === userId ? { ...c, lastMessage: null } : c))
      );
    };

    const onPresenceState = ({ userIds }: { userIds: string[] }) =>
      setOnlineUserIds(new Set(userIds));
    const onPresenceUpdate = ({ userId, online }: { userId: string; online: boolean }) =>
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        if (online) next.add(userId);
        else next.delete(userId);
        return next;
      });

    const onTyping = ({ channelId, userId }: { channelId: string; userId: string }) => {
      const key = `${channelId}:${userId}`;
      setTypingByChannel((prev) => {
        const list = prev[channelId] || [];
        return list.includes(userId)
          ? prev
          : { ...prev, [channelId]: [...list, userId] };
      });
      clearTimeout(typingTimers.current[key]);
      typingTimers.current[key] = setTimeout(() => {
        setTypingByChannel((prev) => ({
          ...prev,
          [channelId]: (prev[channelId] || []).filter((id) => id !== userId),
        }));
        delete typingTimers.current[key];
      }, 4000);
    };

    // Another of this user's devices/tabs read a channel -> clear its unread here.
    const onRead = ({ channelId }: { channelId: string }) => {
      setChannels((prev) =>
        prev.map((c) => (c.id === channelId ? { ...c, unread: false } : c))
      );
      closeChannelNotifications([channelId]);
    };

    // A convos was flagged unread from another device/tab -> reflect the badge.
    const onUnread = ({ channelId }: { channelId: string }) =>
      setChannels((prev) =>
        prev.map((c) => (c.id === channelId ? { ...c, unread: true } : c))
      );

    s.on("message:new", onNew);
    s.on("channel:created", onCreated);
    s.on("channel:removed", onRemoved);
    s.on("channel:hidden", onHidden);
    s.on("channel:updated", onChannelPatched);
    s.on("channel:members", onMembers);
    s.on("user:deleted", onUserDeleted);
    s.on("message:updated", onUpdated);
    s.on("message:deleted", onDeleted);
    s.on("presence:state", onPresenceState);
    s.on("presence:update", onPresenceUpdate);
    s.on("typing:update", onTyping);
    s.on("channel:read", onRead);
    s.on("channel:unread", onUnread);
    return () => {
      cancelled = true;
      s.off("message:new", onNew);
      s.off("channel:created", onCreated);
      s.off("channel:removed", onRemoved);
      s.off("channel:hidden", onHidden);
      s.off("channel:updated", onChannelPatched);
      s.off("channel:members", onMembers);
      s.off("user:deleted", onUserDeleted);
      s.off("message:updated", onUpdated);
      s.off("message:deleted", onDeleted);
      s.off("presence:state", onPresenceState);
      s.off("presence:update", onPresenceUpdate);
      s.off("typing:update", onTyping);
      s.off("channel:read", onRead);
      s.off("channel:unread", onUnread);
    };
  }, [userId, onChannelsListed]);

  useEffect(() => {
    if (!user) return;
    ensureReady();
    // PWA: register the service worker + (re)subscribe push if permission was
    // already granted. On first install / iOS Add-to-Home-Screen, the user
    // still has to grant permission (we expose a "Activer les notifications"
    // toggle in the user menu — see Sidebar.jsx).
    ensurePwaReady();
    // Re-validate the push subscription whenever the app returns to the
    // foreground: a subscription pruned/expired while backgrounded would
    // otherwise silently stop delivering pushes until a full reload.
    const onVisible = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        resubscribeIfNeeded();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [user]);

  // Deep-link from a notification click → focus the matching channel. The PWA
  // module emits `pwa:deeplink` for both messages (open tab) and Cache-Storage
  // recovery (cold app launch). The URL format set by the server is
  // `/?channel=<channelId>` (see webpush.js); we parse it client-side without
  // a real router.
  useEffect(() => {
    if (!user) return;
    function onDeepLink(e: Event) {
      try {
        const url = new URL(
          (e as CustomEvent<{ url?: string }>).detail?.url || "/",
          window.location.origin
        );
        const target = url.searchParams.get("channel");
        if (target) {
          setActiveChannelId(target);
          // Make sure the unread badge clears like a normal selection.
          setChannels((prev) =>
            prev.map((c) => (c.id === target ? { ...c, unread: false } : c))
          );
        }
      } catch {
        // Ignore malformed URLs.
      }
    }
    window.addEventListener("pwa:deeplink", onDeepLink);
    return () => window.removeEventListener("pwa:deeplink", onDeepLink);
  }, [user]);

  // Partage entrant (Web Share Target, #346) : pwa.ts émet `pwa:share` avec les
  // fichiers déposés par le service worker. On les mémorise ici ; ChannelView
  // les attachera au Composer de la conversation ouverte (câblage robuste à
  // l'ordre de montage, comme focusMessageId).
  useEffect(() => {
    if (!user) return;
    function onShare(e: Event) {
      const files = (e as CustomEvent<{ files?: File[] }>).detail?.files;
      if (files?.length) setSharedFiles(files);
    }
    window.addEventListener("pwa:share", onShare);
    return () => window.removeEventListener("pwa:share", onShare);
  }, [user]);

  // PWA cold-start hardening (#95): on launch we reopen the last viewed
  // conversation straight away (see saveLastChannelId above), so the app boots
  // directly into the conversation view. The "close conversation" sentinel below
  // would then pop back to the initial launch entry, which on Android PWAs
  // unloads the document into a frozen black screen instead of revealing the
  // channel list. Seed one "list" guard entry up front so the system back button
  // always lands on a real in-app view (the list) rather than escaping the app.
  //
  // Fire once, on mobile, while we're still on the LAUNCH entry — detected by the
  // absence of one of our own pane markers in history.state (rather than the
  // brittle `history.length <= 1`: a freshly launched standalone PWA does start at
  // length 1, but an installed shortcut, a start_url redirect, or a test harness
  // can launch at length 2+, which silently disabled the guard).
  useEffect(() => {
    if (
      user &&
      !historyGuardRef.current &&
      !window.history.state?.chatPane &&
      window.matchMedia("(max-width: 767px)").matches
    ) {
      window.history.pushState({ chatPane: "list" }, "");
      historyGuardRef.current = true;
    }
  }, [user]);

  // PWA / mobile: the phone's system "back" button closes the open conversation
  // (shows the conversation list) instead of leaving the app. Sidebar and
  // conversation are mutually exclusive only in the single-pane mobile layout, so
  // this is a no-op on desktop/tablet (md+). Mechanism: opening a conversation
  // pushes one History sentinel; back pops it and we deselect the channel.
  useEffect(() => {
    const onPop = () => {
      backSentinelRef.current = false;
      if (window.matchMedia("(max-width: 767px)").matches) {
        setActiveChannelId((curr) => (curr ? null : curr));
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (
      activeChannelId &&
      !backSentinelRef.current &&
      window.matchMedia("(max-width: 767px)").matches
    ) {
      window.history.pushState({ chatPane: "conversation" }, "");
      backSentinelRef.current = true;
    }
  }, [activeChannelId]);

  // Barre latérale : rattrape non-lus, aperçus et salons à chaque (re)connexion
  // du socket et à chaque retour au premier plan. Ce qui s'est passé pendant une
  // coupure (PWA en arrière-plan, veille, changement de réseau) n'a jamais été
  // poussé, et les badges resteraient figés jusqu'au rechargement de l'app.
  useEffect(() => {
    if (!socket) return;
    let cancelled = false;
    let latest = 0;
    const resync = () => {
      const attempt = ++latest;
      const askedAt = Date.now();
      const knownBefore = new Set(channelsRef.current.map((c) => c.id));
      api
        .listChannels()
        .then((res) => {
          if (cancelled || attempt !== latest) return;
          const seenId = isWindowFocused() ? activeChannelIdRef.current : null;
          setChannels((prev) => mergeChannels(prev, res.channels, seenId, knownBefore));
          // Salon ouvert disparu pendant la coupure : on le referme.
          const listed = new Set((res.channels as Channel[]).map((c) => c.id));
          setActiveChannelId((curr) =>
            curr && knownBefore.has(curr) && !listed.has(curr) ? null : curr
          );
          closeReadChannelNotifications(res.channels, askedAt);
          onChannelsListed(res.channels);
        })
        .catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") resync();
    };
    // Appli de bureau : le retour de la fenêtre (tray, veille, clic sur une
    // notification) n'arrive que par `desktop:presence`, jamais par
    // `visibilitychange`.
    const onPresence = (e: Event) => {
      const back = (e as CustomEvent<{ visible?: boolean; focused?: boolean }>).detail;
      if (back?.visible && back.focused) resync();
    };
    socket.on("connect", resync);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("desktop:presence", onPresence);
    window.addEventListener("online", resync);
    return () => {
      cancelled = true;
      socket.off("connect", resync);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("desktop:presence", onPresence);
      window.removeEventListener("online", resync);
    };
  }, [socket, onChannelsListed]);

  useEffect(() => {
    if (!socket) return;
    const onNotif = (data: NotificationEvent) => {
      // Frontière : on valide le payload reçu contre le contrat (non bloquant).
      checkContract(NotificationEventSchema, data, "socket 'notification'");
      if (data.channelId === activeChannelId && isWindowFocused()) return;
      // ⚠ Ces effets (toast, notification OS, badge) doivent rester HORS d'un
      // updater d'état. Ils vivaient auparavant dans un `setChannels(prev => …)`
      // qui ne servait qu'à LIRE la liste et renvoyait `prev` inchangé : React
      // peut rejouer un updater (StrictMode, rendu concurrent), ce qui produisait
      // une notification et un toast EN DOUBLE. On lit donc la liste via un ref.
      const channel = channelsRef.current.find((c) => c.id === data.channelId);
      const label = channel?.isDirect
        ? data.message.author?.displayName
        : `#${channel?.name || ""}`;
      const title = label || "Nouveau message";
      const body = data.message.body || "(pièce jointe)";
      // Ouvre la conversation concernée et efface son non-lu. Déclenché aussi
      // bien au clic sur le toast in-app que sur la notification OS (#169).
      const open = () => {
        setActiveChannelId(data.channelId);
        setChannels((cs) =>
          cs.map((ch) => (ch.id === data.channelId ? { ...ch, unread: false } : ch))
        );
      };
      setToast({ title, body, open });
      setTimeout(() => setToast(null), 4500);
      // Notification OS (toast) seulement quand l'utilisateur ne regarde pas l'app.
      // Le point rouge du tray, lui, suit désormais le compteur de non-lus (effet
      // badge plus bas) : plus de réglage ici, qui ratait un non-lu dès que
      // l'événement `notification` n'arrivait pas (notifyLevel, mentions, DND,
      // socket reconnecté) alors que le message était bien non lu (#458).
      if (!isWindowFocused()) {
        notify(title, body, open, data.channelId, data.message.id);
      }
    };
    socket.on("notification", onNotif);
    // `socket.off` renvoie le socket : on type le nettoyage en `() => void`, seule
    // forme acceptée par EffectCallback (React ignore de toute façon ce retour).
    return (() => socket.off("notification", onNotif)) as () => void;
  }, [socket, activeChannelId]);

  // Desktop : clic sur une notification native → ouvrir la conversation. La
  // fenêtre est déjà ramenée au premier plan côté Rust ; ici on ne fait que
  // naviguer (desktop.js relaie l'événement Tauri en CustomEvent fenêtre). #169
  useEffect(() => {
    const onNotifClick = (e: Event) => {
      const channelId = (e as CustomEvent<{ channelId?: string }>).detail?.channelId;
      if (!channelId) return;
      setActiveChannelId(channelId);
      setChannels((prev) =>
        prev.map((ch) => (ch.id === channelId ? { ...ch, unread: false } : ch))
      );
    };
    window.addEventListener("desktop:notification-click", onNotifClick);
    return () => window.removeEventListener("desktop:notification-click", onNotifClick);
  }, []);

  // Badge « non-lus » sur l'icône, piloté par l'état de non-lus faisant autorité
  // (#170, #458). Trois cibles tenues en phase par le MÊME compteur, dérivé de
  // `channels` — donc de `message:new` (émis à TOUS les membres) comme la liste et
  // la sidebar, et non de l'événement `notification` (conditionnel : notifyLevel,
  // filtre mentions, DND, ciblé `user:<id>`), qui en ratait et laissait le point
  // du tray absent par intermittence là où tout le reste de l'UI montrait le non-lu
  // (TSE : l'app vit dans le tray, le point du tray est l'unique indicateur) :
  //   - PWA installée (navigateur) : API Badging `navigator.setAppBadge` — compteur
  //     natif rendu par l'OS (aucune image à générer).
  //   - Desktop Tauri : `setDesktopBadge` — point rouge « non lu » en overlay natif
  //     Windows sur l'icône de la barre des tâches (présence, pas un nombre).
  //   - Desktop Tauri : `setTrayBadge` — même point rouge sur l'icône du tray, seul
  //     indicateur visible quand la fenêtre est repliée dans le tray, et le nombre
  //     de conversations non lues dans son menu.
  // Le chemin Desktop NE DOIT PAS être derrière la garde `setAppBadge`, que WebView2
  // (Tauri) n'expose pas. À 0, on efface (y compris à la déconnexion, où `channels`
  // repasse à [], et dès qu'un salon est lu).
  useEffect(() => {
    const count = channels.reduce((n, c) => n + (c.unread ? 1 : 0), 0);
    if (typeof navigator !== "undefined" && "setAppBadge" in navigator) {
      const p = count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge?.();
      p?.catch?.(() => {});
    }
    setDesktopBadge(count);
    setTrayBadge(count); // desktop: point rouge + menu du tray (no-op web/PWA)
  }, [channels]);

  const onLoggedIn = useCallback((u: User) => {
    setUser(u);
    setResumeFailed(false);
    setSessionNotice(null);
    setSsoError(null);
  }, []);

  // Session obtenue par le bandeau « Relier mon compte Keycloak » (app de
  // bureau : sans quitter la page). Toujours le MÊME compte (le serveur refuse
  // tout autre résultat : email_mismatch / conflict) : jamais de bascule vers un
  // autre compte du chat, garde-fou compris. Le nouveau jeton remplace l'ancien,
  // socket compris (il le renvoie à chaque reconnexion).
  const onSsoSession = useCallback(
    (session: SsoSession) => {
      if (session.user.id !== userId) throw new SsoError("email_mismatch");
      setToken(session.token);
      setSocketToken(session.token);
      setUser(session.user);
      setSsoError(null);
    },
    [userId]
  );
  const clearSsoError = useCallback(() => setSsoError(null), []);

  const onLogout = useCallback(async () => {
    // Désabonner le push AVANT d'effacer le token : l'appel serveur de
    // suppression (DELETE /web-push/subscribe) doit encore être authentifié,
    // sinon l'abonnement reste en base et le serveur continue de pousser les
    // messages de ce compte vers l'appareil déconnecté. Il FAUT attendre, sinon
    // `setToken(null)` s'exécute avant que `unsubscribePush` n'atteigne (après
    // son `await` local) le `if (getToken())`. Borné à 3 s pour qu'un réseau mort
    // ne bloque pas la déconnexion.
    await Promise.race([
      unsubscribePush(),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]).catch(() => {});
    setToken(null);
    closeSocket();
    setUser(null);
    setChannels([]);
    setActiveChannelId(null);
    setChannelsReady(false);
    restorePendingRef.current = true;
    // Un échec Keycloak d'avant n'a rien à faire sur le nouvel écran de connexion.
    setSsoError(null);
  }, []);

  // Fin de session imposée par le serveur : compte désactivé ou supprimé par un
  // admin, ou jeton refusé. Sans ça l'app resterait affichée, hors ligne, avec
  // une erreur à chaque action.
  useEffect(() => {
    if (!socket) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const end = (notice: string) => {
      setSessionNotice(notice);
      onLogout();
    };
    const onRevoked = () => end("Votre accès a été retiré par un administrateur.");
    // Refus du serveur à la (re)connexion : « unauthorized » = jeton refusé
    // (compte désactivé pendant une coupure, jeton expiré). Tout autre refus est
    // passager (base indisponible…), mais socket.io ne retente jamais seul après
    // un refus du serveur (`active` faux) : on relance nous-mêmes.
    const onConnectError = (err: Error) => {
      if (socket.active) return; // simple coupure réseau : socket.io retente seul
      if (err.message === "unauthorized") {
        end("Votre session n'est plus valide. Reconnectez-vous.");
        return;
      }
      clearTimeout(retry);
      retry = setTimeout(() => {
        if (getToken()) socket.connect(); // pas après une déconnexion entre-temps
      }, 5_000);
    };
    socket.on("session:revoked", onRevoked);
    socket.on("connect_error", onConnectError);
    return () => {
      clearTimeout(retry);
      socket.off("session:revoked", onRevoked);
      socket.off("connect_error", onConnectError);
    };
  }, [socket, onLogout]);

  const onSelectChannel = useCallback((c: Channel) => {
    setActiveChannelId(c.id);
    setFocusMessageId(null); // ouverture normale : pas de message à mettre en évidence
    setChannels((prev) =>
      prev.map((ch) => (ch.id === c.id ? { ...ch, unread: false } : ch))
    );
  }, []);

  // Ouvre la conversation d'un résultat de recherche et demande à ChannelView de
  // mettre le message en évidence (#319). Le serveur ne renvoie que des messages
  // de salons dont l'utilisateur est membre : l'id est donc déjà dans `channels`.
  const onSelectMessage = useCallback((channelId: string, messageId: string) => {
    setActiveChannelId(channelId);
    setChannels((prev) =>
      prev.map((ch) => (ch.id === channelId ? { ...ch, unread: false } : ch))
    );
    setFocusMessageId(messageId);
  }, []);

  const onMarkUnread = useCallback(
    (channelId: string) => {
      socket?.emit("channel:unread", { channelId });
      setChannels((prev) =>
        prev.map((c) => (c.id === channelId ? { ...c, unread: true } : c))
      );
      // Si le salon marqué non lu est celui ouvert, on le referme : sinon
      // ChannelView le repasserait aussitôt en "lu" (focus / message:new).
      setActiveChannelId((curr) => (curr === channelId ? null : curr));
    },
    [socket]
  );

  // Marquer lu sans ouvrir la conversation (action inverse dans le menu long-press).
  const onMarkRead = useCallback(
    (channelId: string) => {
      socket?.emit("channel:read", { channelId });
      setChannels((prev) =>
        prev.map((c) => (c.id === channelId ? { ...c, unread: false } : c))
      );
      closeChannelNotifications([channelId]);
    },
    [socket]
  );

  const onNewChannelCreated = useCallback((channel: Channel) => {
    setChannels((prev) =>
      prev.some((c) => c.id === channel.id) ? prev : [...prev, channel]
    );
    setActiveChannelId(channel.id);
    setShowNewChannel(false);
  }, []);

  // Conversation ouverte (ou rouverte) par le serveur : on remplace la version
  // locale, qui peut être périmée — une conversation masquée revient avec
  // `hiddenAt` remis à null.
  const onDmOpened = useCallback((channel: Channel) => {
    setChannels((prev) =>
      prev.some((c) => c.id === channel.id)
        ? prev.map((c) => (c.id === channel.id ? { ...channel, unread: false } : c))
        : [...prev, channel]
    );
    setActiveChannelId(channel.id);
    setShowNewDm(false);
  }, []);

  // Ouvre (ou retrouve) la conversation avec un expert Claude (clé du registre
  // serveur ; sans clé : supervision). Le canal arrive aussi par l'event socket
  // channel:created — le merge par id déduplique.
  const onOpenClaude = useCallback(async (expert?: string) => {
    try {
      const res = (await api.openClaudeConversation(expert)) as { channel: Channel };
      const channel = res.channel;
      setChannels((prev) =>
        prev.some((c) => c.id === channel.id) ? prev : [...prev, channel]
      );
      setActiveChannelId(channel.id);
    } catch (e) {
      const err = e as { data?: { error?: string } };
      alert(
        err?.data?.error === "claude_expert_unavailable"
          ? "L'expert Claude n'est pas configuré sur ce serveur."
          : err?.data?.error === "unknown_expert"
          ? "Cet expert n'est pas ouvert sur ce serveur."
          : "Impossible d'ouvrir la conversation avec l'expert."
      );
    }
  }, []);

  const onChannelJoined = useCallback((channel: Channel) => {
    setChannels((prev) =>
      prev.some((c) => c.id === channel.id) ? prev : [...prev, channel]
    );
    setActiveChannelId(channel.id);
  }, []);

  // Le salon a quitté la liste (départ, suppression) : on referme ce qui le montrait.
  const onLeftChannel = useCallback((channelId: string) => {
    setChannels((prev) => prev.filter((c) => c.id !== channelId));
    setActiveChannelId((curr) => (curr === channelId ? null : curr));
    setDetails((curr) => (curr?.channelId === channelId ? null : curr));
  }, []);

  const onMembersChanged = useCallback((channelId: string, members: User[]) => {
    setChannels((prev) =>
      prev.map((c) => (c.id === channelId ? { ...c, members } : c))
    );
  }, []);

  // Un membre a renommé / décrit le salon depuis ses détails : on remplace la
  // version locale (le socket channel:updated a déjà pu le faire : le map par id
  // rend l'opération idempotente). Le panneau reste ouvert.
  const onChannelUpdated = useCallback((channel: Channel) => {
    setChannels((prev) =>
      prev.map((c) =>
        c.id === channel.id ? { ...channel, unread: c.unread, notifyLevel: c.notifyLevel } : c
      )
    );
  }, []);

  // Suppression depuis le menu contextuel (admins du salon ou du chat) :
  // confirmation explicite puis appel API (le panneau « Détails » porte sa
  // propre double confirmation).
  const onDeleteChannelMenu = useCallback(
    async (channel: Channel) => {
      if (channel.isDefault) return;
      if (
        !window.confirm(
          `Supprimer définitivement « ${channel.name} » et tous ses messages, pour tous ses membres ?`
        )
      )
        return;
      try {
        await api.deleteChannel(channel.id);
        onLeftChannel(channel.id);
      } catch (e) {
        alert(e instanceof Error ? e.message : String(e));
      }
    },
    [onLeftChannel]
  );

  // Quitter depuis le menu contextuel. Dernier membre d'un salon privé : le
  // serveur le supprime, on le dit avant. Seul admin d'un salon où d'autres
  // restent : le serveur nomme le membre actif le plus ancien, on le dit aussi
  // — ou, s'ils sont tous désactivés, que le salon restera sans admin (et, s'il
  // est privé, que personne ne pourra vous y rajouter d'ici là).
  const onLeaveChannelMenu = useCallback(
    async (channel: Channel) => {
      if (channel.isDefault) return;
      // Sans le bot qu'un ancien groupe peut compter : le serveur ne le compte pas.
      const people = salonPeople(channel).length;
      const last = channel.isPrivate && people <= 1;
      const heir = !!user && hasSalonHeir(channel, user);
      const stranded = !!user && !!channel.isPrivate && people > 1 && !heir;
      const onlyAdmin = !!user && people > 1 && isOnlySalonAdmin(channel, user);
      const handover = heir
        ? "le membre le plus ancien le deviendra"
        : "les autres membres sont désactivés, le groupe restera sans admin";
      const question = last
        ? `Vous êtes le dernier membre de « ${channel.name} » : en le quittant, le groupe et tous ses messages seront supprimés. Continuer ?`
        : stranded
        ? `Quitter « ${channel.name} » ? Personne ne pourra vous y rajouter : ses autres membres sont désactivés. Il restera sans admin tant que l'un d'eux n'est pas réactivé.`
        : onlyAdmin
        ? `Quitter « ${channel.name} » ? Vous êtes le seul admin : ${handover}.`
        : `Quitter « ${channel.name} » ?`;
      if (!window.confirm(question)) return;
      try {
        await api.leaveChannel(channel.id);
        onLeftChannel(channel.id);
      } catch (e) {
        alert(e instanceof Error ? e.message : String(e));
      }
    },
    [onLeftChannel, user]
  );

  // Masquer une conversation directe : elle sort de la liste jusqu'au prochain
  // message (sur tous les appareils, via channel:hidden). Pas de confirmation :
  // rien n'est perdu, la recherche la retrouve.
  const onHideConversation = useCallback(async (channel: Channel) => {
    try {
      const res = (await api.hideConversation(channel.id)) as { hiddenAt: string };
      // Masquée = lue (le serveur l'a marquée lue) : pas de non-lu caché qui
      // resterait compté dans le badge de l'app.
      setChannels((prev) =>
        prev.map((c) =>
          c.id === channel.id ? { ...c, hiddenAt: res.hiddenAt, unread: false } : c
        )
      );
      closeChannelNotifications([channel.id]);
      setActiveChannelId((curr) => (curr === channel.id ? null : curr));
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const onNotifyLevelChange = useCallback((channelId: string, notifyLevel: NotifyLevel) => {
    setChannels((prev) =>
      prev.map((c) => (c.id === channelId ? { ...c, notifyLevel } : c))
    );
  }, []);

  const toggleDnd = useCallback(() => {
    setShowDnd(true);
  }, []);

  const applyDnd = useCallback(async (minutes: number) => {
    const res = await api.setDnd(minutes);
    setUser(res.user);
    setShowDnd(false);
  }, []);

  const applySchedule = useCallback(
    async ({
      enabled,
      start,
      end,
    }: {
      enabled: boolean;
      start: string;
      end: string;
    }) => {
      const res = await api.setDndSchedule(enabled, start, end);
      setUser(res.user);
    },
    []
  );

  if (!bootstrapped || (user && !channelsReady)) {
    return (
      <div className="h-screen grid place-items-center bg-aubergine-900 text-aubergine-400">
        Chargement…
      </div>
    );
  }

  const showUpdate =
    updateInfo?.updateAvailable && updateInfo.latest !== dismissedVersion;
  const updateBanner = showUpdate ? (
    <UpdateBanner
      info={updateInfo}
      onDismiss={() => setDismissedVersion(updateInfo.latest)}
      onDesktopInstall={async () => {
        const update = desktopUpdateRef.current;
        if (!update) return;
        try {
          await installDesktopUpdate(update);
        } catch (e: any) {
          // `any` assumé : l'erreur remontée par l'updater n'a pas de forme
          // garantie et on ne fait que l'afficher telle quelle — la narrower
          // (`instanceof Error`) changerait le message affiché.
          alert("Échec de la mise à jour : " + (e?.message || e));
        }
      }}
    />
  ) : null;

  if (!user) {
    return (
      <Login
        onLoggedIn={onLoggedIn}
        resumeFailed={resumeFailed}
        onRetryResume={() => setResumeKey((k) => k + 1)}
        sessionNotice={sessionNotice}
        ssoError={ssoError}
        topBanner={updateBanner}
      />
    );
  }

  const activeChannel = channels.find((c) => c.id === activeChannelId) || null;

  return (
    <div className="h-screen w-screen flex flex-col bg-aubergine-900">
      {updateBanner}
      {/* Passage à Keycloak (se masque seul pour un compte déjà relié). */}
      {ssoConfig?.enabled && (
        <SsoNudgeBanner
          user={user}
          initialError={ssoError}
          onInitialErrorTaken={clearSsoError}
          onSession={onSsoSession}
        />
      )}
      {/* Mobile web only (self-gates): invite to install the PWA, bottom of screen. */}
      <InstallPwaBanner />
      {/*
        Layout responsive : sur mobile (<md=768px) on n'affiche QU'UN écran à la fois,
        Sidebar (= liste des conversations) OU ChannelView (= la conversation ouverte).
        L'état "actif" est piloté par activeChannelId (déjà existant). Sur tablette+ (md+)
        les deux sont toujours visibles côte à côte comme avant. Aucun media-query JS :
        Tailwind hidden/md:flex fait tout le travail.
      */}
      <div className="flex-1 flex min-h-0">
        {/* `min-w-0` : sans lui, un élément flex ne descend pas sous la largeur de
            son contenu — un nom de salon très long (tronqué à l'affichage)
            élargissait alors la page sur mobile, avec scroll horizontal (#438). */}
        <div
          className={`${
            activeChannelId ? "hidden md:flex" : "flex"
          } flex-1 md:flex-none min-w-0 min-h-0`}
        >
          <Sidebar
            user={user}
            channels={channels}
            activeChannelId={activeChannelId}
            onSelectChannel={onSelectChannel}
            onSelectMessage={onSelectMessage}
            onMarkUnread={onMarkUnread}
            onMarkRead={onMarkRead}
            onChannelDetails={(c) => setDetails({ channelId: c.id, tab: "about" })}
            onLeaveChannel={onLeaveChannelMenu}
            onDeleteChannel={onDeleteChannelMenu}
            onHideConversation={onHideConversation}
            onBrowseChannels={() => setShowBrowse(true)}
            onNewChannel={(name: string) => {
              setNewChannelName(name || "");
              setShowNewChannel(true);
            }}
            onNewDm={() => setShowNewDm(true)}
            onChannelJoined={onChannelJoined}
            onDmOpened={onDmOpened}
            onOpenClaude={onOpenClaude}
            claudeExperts={claudeExperts}
            onToggleDnd={toggleDnd}
            onLogout={onLogout}
            onInvite={() => setShowInvite(true)}
            onProfile={() => setShowProfile(true)}
            onPreferences={() => setShowPreferences(true)}
            onReportBug={() => setShowBugReport(true)}
            onAdminPanel={() => setShowAdmin(true)}
            onlineUserIds={onlineUserIds}
            typingByChannel={typingByChannel}
          />
        </div>
        <div
          className={`${
            activeChannelId ? "flex" : "hidden md:flex"
          } flex-1 min-w-0 min-h-0`}
        >
          <ChannelView
            channel={activeChannel}
            currentUser={user}
            socket={socket}
            onlineUserIds={onlineUserIds}
            channels={channels}
            focusMessageId={focusMessageId}
            onFocusHandled={() => setFocusMessageId(null)}
            sharedFiles={sharedFiles}
            onSharedFilesHandled={() => setSharedFiles(null)}
            onSwitchChannel={onSelectChannel}
            onAddMembers={() =>
              activeChannel &&
              setDetails({ channelId: activeChannel.id, tab: "members", focusMemberSearch: true })
            }
            onShowDetails={(tab) => activeChannel && setDetails({ channelId: activeChannel.id, tab })}
            onNotifyLevelChange={onNotifyLevelChange}
            onBackToList={() => {
              if (
                backSentinelRef.current &&
                window.matchMedia("(max-width: 767px)").matches
              ) {
                window.history.back(); // pop the sentinel → popstate deselects
              } else {
                setActiveChannelId(null);
              }
            }}
          />
        </div>
      </div>

      {showNewChannel && (
        <NewChannelModal
          currentUserId={user.id}
          creatorBecomesAdmin={serverHasSalonAdmins(channels)}
          initialName={newChannelName}
          onClose={() => {
            setShowNewChannel(false);
            setNewChannelName("");
          }}
          onCreated={onNewChannelCreated}
        />
      )}
      {details &&
        (() => {
          const ch = channels.find((c) => c.id === details.channelId);
          if (!ch) return null;
          return (
            <ChannelDetailsModal
              key={ch.id}
              channel={ch}
              currentUser={user}
              initialTab={details.tab}
              focusMemberSearch={details.focusMemberSearch}
              onClose={() => setDetails(null)}
              onSaved={onChannelUpdated}
              onLeft={onLeftChannel}
              onDeleted={onLeftChannel}
              onMembersChanged={onMembersChanged}
            />
          );
        })()}
      {/* Salon sans nom ouvert par son créateur : nommage obligatoire (#509).
          Dès qu'il est nommé, onChannelUpdated met à jour la liste et la fenêtre
          disparaît (needsGroupName redevient faux). */}
      {user && activeChannel && needsGroupName(activeChannel, user) && (
        <NameGroupModal
          key={activeChannel.id}
          channel={activeChannel}
          onSaved={onChannelUpdated}
        />
      )}
      {showBrowse && (
        <BrowseChannelsModal
          currentUser={user}
          channels={channels}
          onClose={() => setShowBrowse(false)}
          onOpen={(c) => {
            setShowBrowse(false);
            onSelectChannel(c);
          }}
          onJoined={(c) => {
            setShowBrowse(false);
            onChannelJoined(c);
          }}
          onDeleted={onLeftChannel}
          onCreate={() => {
            setShowBrowse(false);
            setNewChannelName("");
            setShowNewChannel(true);
          }}
        />
      )}
      {showNewDm && (
        <NewDmModal
          currentUser={user}
          channels={channels}
          onClose={() => setShowNewDm(false)}
          onOpened={onDmOpened}
          onCreated={(c) => {
            setShowNewDm(false);
            onNewChannelCreated(c);
          }}
          onSelectChannel={(c) => {
            setShowNewDm(false);
            onSelectChannel(c);
          }}
        />
      )}
      {showDnd && (
        <DndModal
          // `as boolean` : l'expression vaut `null` quand dndUntil l'est — une
          // valeur fausse de toute façon, qu'on laisse passer telle quelle.
          active={(user.dndUntil && new Date(user.dndUntil) > new Date()) as boolean}
          user={user}
          onClose={() => setShowDnd(false)}
          onPick={applyDnd}
          onSaveSchedule={applySchedule}
        />
      )}

      {showInvite && (
        <InviteModal
          passwordLogin={ssoConfig?.passwordLogin ?? true}
          onClose={() => setShowInvite(false)}
        />
      )}
      {showProfile && (
        <ProfileModal
          user={user}
          passwordLogin={ssoConfig?.passwordLogin ?? true}
          onClose={() => setShowProfile(false)}
          onUpdated={(u: User) => setUser(u)}
        />
      )}
      {showPreferences && (
        <PreferencesModal onClose={() => setShowPreferences(false)} />
      )}
      {showBugReport && (
        <BugReportModal onClose={() => setShowBugReport(false)} />
      )}
      {showAdmin && (
        <AdminPanelModal
          currentUser={user}
          sso={ssoConfig}
          onSsoChange={setSsoConfig}
          onClose={() => setShowAdmin(false)}
          onUserUpdated={(u: User) => setUser(u)}
        />
      )}

      {toast && (
        <button
          type="button"
          onClick={() => {
            toast.open?.();
            setToast(null);
          }}
          className="fixed bottom-4 right-4 bg-aubergine-800 hover:bg-aubergine-700 text-white text-left rounded-lg shadow-xl p-3 w-72 z-40 cursor-pointer"
        >
          <div className="font-semibold text-sm">{toast.title}</div>
          <div className="text-sm opacity-90 truncate">{toast.body}</div>
        </button>
      )}
    </div>
  );
}
