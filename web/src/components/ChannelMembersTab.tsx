import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "../api.ts";
import Avatar from "./Avatar.tsx";
import type { Channel, SalonRole, User } from "../types.ts";
import {
  canManageMembers,
  canManageRoles,
  canRemoveMember,
  isBot,
  isOnlySalonAdmin,
  isSalonAdmin,
} from "../channelRules.ts";

// L'annuaire (GET /users) renvoie au plus 50 comptes : au-delà, on cherche.
const DIRECTORY_LIMIT = 50;

// Recherche sans casse ni accents : « eleonore » trouve « Éléonore ».
const fold = (s: string | null | undefined) =>
  (s || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const byName = (a: User, b: User) =>
  a.displayName.localeCompare(b.displayName, "fr", { sensitivity: "base" });

interface ChannelMembersTabProps {
  channel: Channel;
  currentUser: User;
  /** Curseur dans la recherche dès l'ouverture (bouton « + Membres »). */
  autoFocusSearch?: boolean;
  onSaved: (channel: Channel) => void;
  onMembersChanged: (channelId: string, members: User[]) => void;
  /** Refus du serveur à afficher (null : on efface le précédent). */
  onError: (err: Error | null) => void;
}

// L'onglet « Membres » des détails d'un salon : une recherche, puis
// deux sections — « Dans le groupe », avec « Retirer » et les rôles, et
// « Ajouter au groupe », l'annuaire sans les membres, avec « Ajouter » en un
// clic. Une personne passe d'une section à l'autre dès que le serveur a
// répondu : la retirer par erreur se rattrape aussitôt. Seuls s'affichent les
// boutons que channelRules permet ; le serveur revérifie chaque action.
export default function ChannelMembersTab({
  channel,
  currentUser,
  autoFocusSearch = false,
  onSaved,
  onMembersChanged,
  onError,
}: ChannelMembersTabProps) {
  const headingId = useId();
  const [q, setQ] = useState("");
  const [directory, setDirectory] = useState<User[] | null>(null);
  // Personnes dont un ajout, un retrait ou un changement de rôle est en cours.
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  // Les actions passent l'une après l'autre : on peut enchaîner les clics sans
  // attendre, et chaque réponse part du salon laissé par la précédente. Deux
  // ajouts lancés ensemble pourraient sinon se répondre dans le désordre : la
  // réponse la plus ancienne, arrivée la dernière, effacerait l'autre ajout.
  const queue = useRef<Promise<void>>(Promise.resolve());
  // Le salon tel qu'il est quand la réponse arrive : ses membres ont pu changer
  // depuis le clic (action précédente de la file, temps réel).
  const latest = useRef(channel);
  useEffect(() => {
    latest.current = channel;
  }, [channel]);

  const membersEditable = canManageMembers(channel);
  const rolesEditable = canManageRoles(channel, currentUser);
  const needle = fold(q.trim());

  // L'annuaire suit la recherche ; on le filtre des membres au rendu, pour
  // qu'une personne retirée y réapparaisse sans nouvelle requête.
  useEffect(() => {
    if (!membersEditable) return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        api
          .listUsers(q.trim())
          .then((res: { users: User[] }) => {
            if (!cancelled) setDirectory(res.users);
          })
          .catch(() => {
            if (!cancelled) setDirectory([]);
          });
      },
      q.trim() ? 150 : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, membersEditable]);

  const members = useMemo(
    () =>
      channel.members
        .filter((u) => !needle || fold(`${u.displayName} ${u.username}`).includes(needle))
        .sort(byName),
    [channel.members, needle]
  );
  const others = useMemo(() => {
    const ids = new Set(channel.members.map((m) => m.id));
    return (directory ?? []).filter((u) => !ids.has(u.id)).sort(byName);
  }, [channel.members, directory]);

  function enqueue(userId: string, action: () => Promise<void>) {
    setPending((p) => new Set(p).add(userId));
    queue.current = queue.current.then(async () => {
      onError(null);
      try {
        await action();
      } catch (err) {
        // `request()` (api.ts) ne rejette qu'avec des Error : simple vue typée.
        onError(err as Error);
      } finally {
        setPending((p) => {
          const next = new Set(p);
          next.delete(userId);
          return next;
        });
      }
    });
  }

  // Le salon renvoyé, membres et admins à jour, remplace la version locale ;
  // channel:members prévient les autres membres.
  const add = (u: User) =>
    enqueue(u.id, async () => {
      const res = await api.addMembers(channel.id, [u.id]);
      onSaved(res.channel);
    });

  const remove = (u: User) =>
    enqueue(u.id, async () => {
      await api.removeMember(channel.id, u.id);
      onMembersChanged(
        channel.id,
        latest.current.members.filter((m) => m.id !== u.id)
      );
    });

  // Rôle déjà en place : rien n'a changé, la réponse peut ne rien porter.
  const setRole = (u: User, role: SalonRole) =>
    enqueue(u.id, async () => {
      const res = await api.setMemberRole(channel.id, u.id, role);
      if (res.channel) onSaved(res.channel);
    });

  return (
    <div className="space-y-4">
      <input
        type="search"
        autoFocus={autoFocusSearch}
        aria-label="Rechercher une personne"
        placeholder="Rechercher une personne…"
        className="w-full border rounded-md px-3 py-2"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      <section aria-labelledby={`${headingId}-in`} className="space-y-1">
        <h3
          id={`${headingId}-in`}
          className="px-3 text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Dans le groupe ({members.length})
        </h3>
        {members.map((u) => {
          const admin = isSalonAdmin(channel, u);
          const disabled = u.status === "disabled";
          // Le seul admin garde son rôle : le salon en aurait sinon zéro
          // (le serveur refuserait, 409 last_admin) ; ni le bot ni un compte
          // désactivé ne peuvent être nommés (403 bot_protected,
          // target_disabled).
          const roleButton =
            rolesEditable &&
            (admin ? !isOnlySalonAdmin(channel, u) : !isBot(u) && !disabled);
          // Badge « Désactivé » : pas dans « Général », dont tout le chat est
          // membre — il y listerait les comptes désactivés (choix du
          // propriétaire), sans rôle d'admin du salon à y expliquer.
          const disabledBadge = disabled && !channel.isDefault;
          const removable = canRemoveMember(channel, currentUser, u);
          const busy = pending.has(u.id);
          return (
            <div key={u.id} className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 rounded-md">
              <Avatar user={u} size={32} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium truncate min-w-0">
                    {u.displayName}
                    {u.id === currentUser.id ? " (vous)" : ""}
                  </span>
                  {admin && (
                    <span
                      title="Admin du groupe"
                      className="shrink-0 text-[11px] font-semibold text-blue-700 bg-blue-100 rounded-sm px-1.5 py-0.5"
                    >
                      Admin
                    </span>
                  )}
                  {disabledBadge && (
                    <span
                      title="Compte désactivé"
                      className="shrink-0 text-[11px] font-semibold text-slate-600 bg-slate-200 rounded-sm px-1.5 py-0.5"
                    >
                      Désactivé
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 truncate">@{u.username}</div>
              </div>
              {(roleButton || removable) && (
                // Empilés sur mobile : deux boutons côte à côte ne
                // laisseraient presque plus de place au nom.
                <div className="shrink-0 flex flex-col items-end sm:flex-row sm:items-center">
                  {roleButton && (
                    <button
                      type="button"
                      onClick={() => setRole(u, admin ? "member" : "admin")}
                      disabled={busy}
                      className="text-xs text-aubergine-700 hover:underline disabled:opacity-50 px-2 py-1 whitespace-nowrap"
                    >
                      {admin ? "Retirer admin" : "Nommer admin"}
                    </button>
                  )}
                  {removable && (
                    <button
                      type="button"
                      onClick={() => remove(u)}
                      disabled={busy}
                      className="text-xs text-red-600 hover:underline disabled:opacity-50 px-2 py-1"
                    >
                      Retirer
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {members.length === 0 && (
          <p className="px-3 py-2 text-sm text-slate-500">Aucun membre ne correspond.</p>
        )}
      </section>

      {membersEditable && (
        <section aria-labelledby={`${headingId}-out`} className="space-y-1">
          <h3
            id={`${headingId}-out`}
            className="px-3 text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            Ajouter au groupe
          </h3>
          {/* Pas de « nouveau départ » pour les arrivants : comme dans un salon
              public, ils lisent tout ce qui a déjà été écrit. */}
          <p className="px-3 text-xs text-amber-700">
            Les personnes ajoutées verront tout l'historique du groupe, messages et fichiers
            compris.
          </p>
          {others.map((u) => (
            <div key={u.id} className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 rounded-md">
              <Avatar user={u} size={32} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{u.displayName}</div>
                <div className="text-xs text-slate-500 truncate">@{u.username}</div>
              </div>
              <button
                type="button"
                onClick={() => add(u)}
                disabled={pending.has(u.id)}
                className="shrink-0 text-xs font-medium text-aubergine-700 border border-aubergine-700/40 hover:bg-aubergine-50 rounded-md px-2.5 py-1 disabled:opacity-50"
              >
                <span aria-hidden="true">+ </span>Ajouter
              </button>
            </div>
          ))}
          {directory === null ? (
            <p className="px-3 py-2 text-sm text-slate-500">Chargement…</p>
          ) : directory.length >= DIRECTORY_LIMIT ? (
            <p className="px-3 py-2 text-xs text-slate-500">
              Seules les {DIRECTORY_LIMIT} premières personnes trouvées sont proposées : précisez
              la recherche pour trouver les autres.
            </p>
          ) : (
            others.length === 0 && (
              <p className="px-3 py-2 text-sm text-slate-500">
                {q.trim()
                  ? "Personne d'autre ne correspond à cette recherche."
                  : "Tout le monde fait déjà partie du groupe."}
              </p>
            )
          )}
        </section>
      )}
    </div>
  );
}
