import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../api.ts";
import type { SsoConfig, User } from "../types.ts";
import Avatar from "./Avatar.tsx";
import BugReportsPanel from "./BugReportsPanel.tsx";
import KeycloakPanel from "./KeycloakPanel.tsx";
import StoragePanel from "./StoragePanel.tsx";
import { useOverlayDismiss } from "../hooks/useOverlayDismiss.ts";

const PAGE_SIZE = 50;

/** Les mutations proposées par ce panneau (le serveur les revalide). */
type ActionKey = "promote" | "revoke" | "disable" | "enable" | "delete" | "transfer";

/** Un bouton d'action proposé pour un utilisateur donné. */
interface AdminAction {
  key: ActionKey;
  label: string;
  danger: boolean;
}

/** Onglets du panneau. */
type TabKey = "users" | "reports" | "storage" | "keycloak";

/** Action en attente de confirmation. */
interface ConfirmAction {
  target: User;
  action: ActionKey;
}

// Erreur enrichie par `request()` (api.ts) : `data` porte le corps JSON du
// serveur, dont le code d'erreur — d'où la lecture de `e.data?.error`.
interface ApiError extends Error {
  data?: { error?: string };
}

// Hierarchy: owner > admin > member. The current user is `me`.
// What the UI offers per target is decided here; the server enforces it again.
function actionsFor(me: User, target: User): AdminAction[] {
  if (target.id === me.id) return []; // never act on yourself in this panel
  if (target.isOwner) return []; // owner is untouchable except via transfer

  const out: AdminAction[] = [];
  // Promote / revoke admin: owner only
  if (me.isOwner) {
    out.push(
      target.isAdmin
        ? { key: "revoke", label: "Révoquer admin", danger: false }
        : { key: "promote", label: "Promouvoir admin", danger: false }
    );
  }
  // Disable / re-enable; permanent deletion only once disabled (two steps for an
  // irreversible purge — the server enforces it too).
  if (target.status === "disabled") {
    out.push({ key: "enable", label: "Réactiver", danger: false });
    if (!target.isAdmin || me.isOwner) {
      out.push({ key: "delete", label: "Supprimer définitivement", danger: true });
    }
  } else {
    // Admin can disable members; owner can disable admins too.
    if (!target.isAdmin || me.isOwner) {
      out.push({ key: "disable", label: "Désactiver", danger: true });
    }
  }
  // Transfer ownership: owner only, target must be active
  if (me.isOwner && target.status !== "disabled") {
    out.push({ key: "transfer", label: "Transférer la propriété", danger: true });
  }
  return out;
}

// `ssoEnabled` : connexion Keycloak active, où tout compte du royaume entre
// (compte créé à sa première connexion) : supprimer un compte rouvre l'accès,
// le désactiver le garde fermé.
function confirmMessage({ target, action }: ConfirmAction, ssoEnabled: boolean) {
  const name = target.displayName;
  if (action === "disable") {
    return `Désactiver ${name} ? Ses sessions ouvertes sont fermées sur-le-champ et le compte ne pourra plus se connecter ni accéder aux conversations. Son historique de messages est conservé ; le compte pourra ensuite être supprimé définitivement.`;
  }
  if (action === "delete") {
    const reopens = ssoEnabled
      ? " Attention, connexion Keycloak : si la personne a encore un compte Keycloak, elle reviendra avec un nouveau compte du chat à sa prochaine connexion. Pour lui fermer l'accès, laissez plutôt le compte désactivé (ou faites retirer son compte Keycloak)."
      : "";
    return `Supprimer définitivement ${name} ? Le compte est effacé de la base avec tous ses contenus (messages, fichiers, réactions) ; ses messages directs et ses conversations avec les experts Claude disparaissent aussi pour leurs autres participants. Les réponses des autres membres à ses messages sont conservées. Action irréversible.${reopens}`;
  }
  return `Transférer la propriété à ${name} ? Vous deviendrez simple administrateur ; seul le nouveau propriétaire pourra vous rendre la propriété.`;
}

function roleBadge(u: User) {
  if (u.isOwner)
    return <span className="text-[11px] font-semibold text-amber-700 bg-amber-100 rounded-sm px-1.5 py-0.5">Propriétaire</span>;
  if (u.isAdmin)
    return <span className="text-[11px] font-semibold text-blue-700 bg-blue-100 rounded-sm px-1.5 py-0.5">Admin</span>;
  return <span className="text-[11px] text-slate-500">Membre</span>;
}

interface AdminPanelModalProps {
  currentUser: User;
  /** Connexion Keycloak du serveur : l'onglet « Keycloak » n'existe que si elle est active. */
  sso?: SsoConfig | null;
  onSsoChange?: (config: SsoConfig) => void;
  onClose: () => void;
  onUserUpdated?: (user: User) => void;
}

export default function AdminPanelModal({
  currentUser,
  sso,
  onSsoChange,
  onClose,
  onUserUpdated,
}: AdminPanelModalProps) {
  const overlayDismiss = useOverlayDismiss(onClose);
  const [tab, setTab] = useState<TabKey>("users");
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null); // {target, action}
  // Track the latest fetch so a stale debounced response can't overwrite the
  // current view (typing fast triggers many in-flight requests).
  const fetchSeq = useRef(0);

  async function fetchPage({ p, q, append }: { p: number; q: string; append: boolean }) {
    const seq = ++fetchSeq.current;
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const res = await api.listAdminUsers({ page: p, pageSize: PAGE_SIZE, q });
      if (seq !== fetchSeq.current) return; // a newer fetch superseded us
      setUsers((prev) => (append ? [...prev, ...res.users] : res.users));
      setHasMore(res.hasMore);
      setTotal(res.total);
      setPage(p);
    } catch (e) {
      if (seq === fetchSeq.current)
        setError((e instanceof Error && e.message) || "Erreur de chargement");
    } finally {
      if (seq === fetchSeq.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  // Debounced search: every query change resets to page 1 after 300 ms idle.
  useEffect(() => {
    const t = setTimeout(() => fetchPage({ p: 1, q: query.trim(), append: false }), 300);
    return () => clearTimeout(t);
  }, [query]);

  function loadMore() {
    if (!hasMore || loadingMore) return;
    fetchPage({ p: page + 1, q: query.trim(), append: true });
  }

  async function refreshCurrentView() {
    // Re-fetch the first `page * PAGE_SIZE` rows so a role/status mutation is
    // reflected without scrolling the user back to the top.
    const seq = ++fetchSeq.current;
    try {
      const res = await api.listAdminUsers({
        page: 1,
        pageSize: page * PAGE_SIZE,
        q: query.trim(),
      });
      if (seq !== fetchSeq.current) return;
      setUsers(res.users);
      setHasMore(res.hasMore);
      setTotal(res.total);
    } catch {
      /* ignore — the immediate update below still patches in-place */
    }
  }

  async function runAction(target: User, action: ActionKey) {
    setBusyId(target.id);
    setError(null);
    try {
      let res;
      if (action === "promote") res = await api.patchUser(target.id, { isAdmin: true });
      else if (action === "revoke") res = await api.patchUser(target.id, { isAdmin: false });
      else if (action === "disable")
        res = await api.patchUser(target.id, { status: "disabled" });
      else if (action === "enable")
        res = await api.patchUser(target.id, { status: "active" });
      else if (action === "delete") {
        await api.deleteUser(target.id);
        setUsers((prev) => prev.filter((u) => u.id !== target.id));
        setTotal((n) => Math.max(0, n - 1));
        return;
      } else if (action === "transfer") {
        await api.transferOwnership(target.id);
        await refreshCurrentView();
        // After transfer the *current* user is no longer owner — bubble it up.
        const me = (await api.me()).user;
        onUserUpdated?.(me);
        return;
      }
      if (res?.user) {
        setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
        if (res.user.id === currentUser.id) onUserUpdated?.(res.user);
      }
    } catch (e) {
      const err = e as ApiError;
      setError(err.data?.error || err.message || "Erreur");
    } finally {
      setBusyId(null);
      setConfirmAction(null);
    }
  }

  function requestAction(target: User, action: ActionKey) {
    // High-impact actions go through a confirmation prompt.
    if (action === "disable" || action === "delete" || action === "transfer") {
      setConfirmAction({ target, action });
    } else {
      runAction(target, action);
    }
  }

  const confirmText = confirmAction ? confirmMessage(confirmAction, !!sso?.enabled) : "";

  return (
    <div className="fixed inset-0 bg-black/50 grid place-items-stretch sm:place-items-center z-50 p-0 sm:p-4" {...overlayDismiss}>
      <div
        className="bg-white text-slate-900 sm:rounded-xl shadow-2xl w-full min-w-0 h-dvh sm:h-auto sm:max-w-2xl sm:max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-slate-200">
          <h2 className="text-xl font-bold">Administration</h2>
          <p className="text-sm text-slate-500 mt-1">
            {currentUser.isOwner ? "Propriétaire" : "Administrateur"} — gérez rôles, accès et propriété.
          </p>
        </div>
        <nav className="flex gap-1 px-3 border-b border-slate-200">
          <TabButton active={tab === "users"} onClick={() => setTab("users")}>
            Utilisateurs
          </TabButton>
          <TabButton active={tab === "reports"} onClick={() => setTab("reports")}>
            Rapports de bug
          </TabButton>
          <TabButton active={tab === "storage"} onClick={() => setTab("storage")}>
            Stockage
          </TabButton>
          {sso?.enabled && (
            <TabButton active={tab === "keycloak"} onClick={() => setTab("keycloak")}>
              Keycloak
            </TabButton>
          )}
        </nav>

        {tab === "reports" && <BugReportsPanel />}
        {tab === "storage" && <StoragePanel />}
        {tab === "keycloak" && sso?.enabled && (
          <KeycloakPanel sso={sso} onSsoChange={(c) => onSsoChange?.(c)} />
        )}

        {tab === "users" && (
          <div className="p-3 border-b border-slate-200">
            <input
              className="w-full border rounded-md px-3 py-2 text-sm"
              placeholder="Rechercher (nom, username, email)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        )}
        {tab === "users" && (
        <div className="flex-1 overflow-y-auto">
          {loading && <div className="p-5 text-sm text-slate-500">Chargement…</div>}
          {error && <div className="p-3 text-sm text-red-600">{error}</div>}
          {!loading && users.length === 0 && (
            <div className="p-5 text-sm text-slate-500">Aucun résultat.</div>
          )}
          <ul className="divide-y divide-slate-100">
            {users.map((u) => {
              const actions = actionsFor(currentUser, u);
              const disabled = u.status === "disabled";
              return (
                <li key={u.id} className="p-3 flex items-center gap-3">
                  <Avatar user={u} size={32} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`font-medium truncate ${disabled ? "text-slate-400 line-through" : ""}`}>
                        {u.displayName}
                      </span>
                      {roleBadge(u)}
                      {u.ssoLinked && (
                        <span
                          title="Compte relié à Keycloak"
                          className="text-[11px] font-semibold text-violet-700 bg-violet-100 rounded-sm px-1.5 py-0.5"
                        >
                          Keycloak
                        </span>
                      )}
                      {disabled && (
                        <span className="text-[11px] font-semibold text-slate-600 bg-slate-200 rounded-sm px-1.5 py-0.5">
                          Désactivé
                        </span>
                      )}
                      {u.id === currentUser.id && (
                        <span className="text-[11px] text-slate-500">(vous)</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      @{u.username} · {u.email}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 justify-end">
                    {actions.length === 0 && (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                    {actions.map((a) => (
                      <button
                        key={a.key}
                        disabled={busyId === u.id}
                        onClick={() => requestAction(u, a.key)}
                        className={`text-xs px-2 py-1 rounded border ${
                          a.danger
                            ? "border-red-300 text-red-700 hover:bg-red-50"
                            : "border-slate-300 text-slate-700 hover:bg-slate-50"
                        } disabled:opacity-50`}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
          {!loading && hasMore && (
            <div className="p-3 text-center border-t border-slate-100">
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className="px-3 py-1.5 text-sm rounded-md border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
              >
                {loadingMore ? "Chargement…" : "Voir plus"}
              </button>
            </div>
          )}
        </div>
        )}
        <div className="p-3 border-t border-slate-200 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            {tab === "users"
              ? `${users.length} / ${total} affiché${total > 1 ? "s" : ""}`
              : ""}
          </span>
          <button onClick={onClose} className="px-3 py-1.5 rounded-md border border-slate-300">
            Fermer
          </button>
        </div>

        {tab === "users" && confirmAction && (
          <div
            className="fixed inset-0 bg-black/50 grid place-items-stretch sm:place-items-center z-60 p-0 sm:p-4"
            onClick={() => setConfirmAction(null)}
          >
            <div
              className="bg-white rounded-xl shadow-2xl w-full max-w-md p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="font-bold text-lg mb-2">Confirmer</h3>
              <p className="text-sm text-slate-700">{confirmText}</p>
              <div className="flex justify-end gap-2 mt-4">
                <button
                  onClick={() => setConfirmAction(null)}
                  className="px-3 py-1.5 rounded-md border border-slate-300 text-sm"
                >
                  Annuler
                </button>
                <button
                  onClick={() => runAction(confirmAction.target, confirmAction.action)}
                  disabled={busyId === confirmAction.target.id}
                  className="px-3 py-1.5 rounded-md bg-red-600 text-white text-sm disabled:opacity-50"
                >
                  {busyId === confirmAction.target.id
                    ? "…"
                    : confirmAction.action === "delete"
                      ? "Supprimer définitivement"
                      : "Confirmer"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface TabButtonProps {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}

function TabButton({ active, onClick, children }: TabButtonProps) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-2 text-sm -mb-px border-b-2 ${
        active
          ? "border-aubergine-600 text-aubergine-800 font-semibold"
          : "border-transparent text-slate-500 hover:text-slate-700"
      }`}
    >
      {children}
    </button>
  );
}
