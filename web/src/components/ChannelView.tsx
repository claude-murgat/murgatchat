import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import EmojiPicker from "emoji-picker-react";
import type { Socket } from "socket.io-client";
import Avatar from "./Avatar.tsx";
import Composer from "./Composer.tsx";
import type { ComposerHandle } from "./Composer.tsx";
import MessageMarkdown from "./MessageMarkdown.tsx";
import AttachmentModal from "./AttachmentModal.tsx";
import DownloadIcon from "./DownloadIcon.tsx";
import ForwardMessageModal from "./ForwardMessageModal.tsx";
import PollCard from "./PollCard.tsx";
import PollModal from "./PollModal.tsx";
import type { DetailsTab } from "./ChannelDetailsModal.tsx";
import { canManageMembers, isSalon, isSalonAdmin, salonLabel } from "../channelRules.ts";
import {
  api,
  attachmentUrl,
  downloadAttachment,
} from "../api.ts";
import { startArchiveDownload, useArchiveDownload } from "../archiveDownloads.ts";
import { extOf, fileIcon } from "../fileIcon.ts";
import { isWindowFocused } from "../desktop.ts";
import { pasteAsMarkdown } from "../pasteMarkdown.ts";
import { useLongPress } from "../hooks/useLongPress.ts";
import type { LongPressPosition } from "../hooks/useLongPress.ts";
import type {
  Attachment,
  Channel,
  Message,
  MessageRead,
  MessagesResponse,
  NotifyLevel,
  Poll,
  SearchResult,
  User,
} from "../types.ts";
import { renderSnippet } from "../searchSnippet.tsx";

// Formes DÉRIVÉES des contrats partagés et des props du Composer : rien n'est
// redéclaré ici, donc rien ne peut diverger de la source de vérité.
type Reaction = Message["reactions"][number];
type ReactionUser = Reaction["users"][number];
type ComposerProps = React.ComponentProps<typeof Composer>;
type Draft = NonNullable<ComposerProps["initialDraft"]>;
type SendPayload = Parameters<ComposerProps["onSend"]>[0];

/** Message planifié (GET /channels/:id/scheduled) : `scheduledAt` y est toujours renseigné. */
type ScheduledMessage = Pick<Message, "id" | "body"> & {
  // Date côté serveur, chaîne ISO une fois passée sur le fil.
  scheduledAt: string | Date;
};

/** Champs modifiables d'un message planifié (PATCH /channels/scheduled/:id). */
interface ScheduledPatch {
  body?: string;
  scheduledAt?: string;
}

/** Accusé de réception du serveur sur "message:send". */
interface SendAck {
  error?: string;
  scheduled?: ScheduledMessage;
}

/** Intention de scroll appliquée après une maj de `messages` (cf. le useLayoutEffect). */
type ScrollMode =
  | { type: "bottom" }
  | { type: "unread" }
  // `anchorId` : le message le plus ancien AVANT l'ajout de la page d'anciens.
  | { type: "preserve"; prevHeight: number; prevTop: number; anchorId: string };

// Fenêtre pendant laquelle un évènement `scroll` est attribué à l'utilisateur
// après sa dernière molette / doigt / touche / clic dans le fil. Au-delà, un
// défilement vient du contenu (image qui se dimensionne, composer qui grandit,
// ancrage de défilement du navigateur) et ne doit pas décoller la vue du bas.
const USER_SCROLL_WINDOW_MS = 1000;

/**
 * Fil affiché et pagination vers le passé, dans un seul état : une
 * resynchronisation décide de garder ou non l'historique déjà chargé d'après la
 * liste COURANTE (dans un updater), et doit mettre à jour les deux ensemble.
 */
interface Timeline {
  /** Salon auquel appartient ce fil : il n'est affiché que pour ce salon. */
  channelId: string | null;
  messages: Message[];
  /** Le serveur a des messages plus anciens que `messages[0]` (curseur `before`). */
  hasMore: boolean;
}

const EMPTY_TIMELINE: Timeline = { channelId: null, messages: [], hasMore: false };
const NO_MESSAGES: Message[] = [];

/** Position vue d'un membre (ms) : dernier message affiché à son écran, arrivée dans le salon. */
interface ReadPos {
  seenAt: number;
  joinedAt: number;
}

/** Accusés de lecture du salon ouvert, par membre. */
interface Reads {
  channelId: string | null;
  byUser: Record<string, ReadPos>;
}

const NO_READS: Reads = { channelId: null, byUser: {} };

// Un message compte comme affiché dès qu'une ligne de texte en est à l'écran
// (ou tout le message, s'il est plus court).
const DISPLAYED_MIN_PX = 24;

// Au défilement, le dernier message affiché est signalé au plus une fois par
// intervalle : le serveur ne retient de toute façon que le plus récent.
const REPORT_THROTTLE_MS = 300;

// Avatars sous un message (accusés de lecture) : au-delà, « +N ».
const MAX_READ_AVATARS = 5;

/** Évènement temps réel sur le fil du salon ouvert. */
type LiveEvent =
  | { type: "new"; message: Message }
  | { type: "updated"; message: Message }
  | { type: "deleted"; id: string }
  | { type: "hidden"; id: string }
  | { type: "reaction"; messageId: string; reactions: Reaction[] }
  | { type: "poll"; messageId: string; poll: Poll }
  | { type: "userDeleted"; userId: string };

// Efface d'un message les traces d'un compte supprimé : ses réactions, et la
// citation d'un de ses messages (le serveur a détaché la réponse). Un message
// non concerné est rendu tel quel, pour ne pas re-rendre tout le fil.
function withoutUser(m: Message, userId: string): Message {
  const quoted = m.parent?.author?.id === userId;
  const reacted = m.reactions.some((r) => r.users.some((u) => u.id === userId));
  const voted = !!m.poll?.options.some((o) => o.voters.some((v) => v.id === userId));
  if (!quoted && !reacted && !voted) return m;
  const reactions = m.reactions
    .map((r) => {
      const users = r.users.filter((u) => u.id !== userId);
      return { ...r, users, count: users.length };
    })
    .filter((r) => r.count > 0);
  // Ses votes disparaissent avec lui (cascade côté serveur).
  const poll = voted && m.poll ? pollWithoutVoter(m.poll, userId) : m.poll;
  return quoted
    ? { ...m, reactions, poll, parentId: null, parent: null }
    : { ...m, reactions, poll };
}

function pollWithoutVoter(poll: Poll, userId: string): Poll {
  const options = poll.options.map((o) => {
    const voters = o.voters.filter((v) => v.id !== userId);
    return { ...o, voters, count: voters.length };
  });
  const voterCount = new Set(options.flatMap((o) => o.voters.map((v) => v.id))).size;
  return { ...poll, options, voterCount };
}

function applyLiveEvent(messages: Message[], ev: LiveEvent): Message[] {
  switch (ev.type) {
    case "new":
      return messages.some((m) => m.id === ev.message.id) ? messages : [...messages, ev.message];
    case "updated":
      return messages.map((m) => (m.id === ev.message.id ? ev.message : m));
    case "deleted":
      return messages.filter((m) => m.id !== ev.id);
    // Masqué pour soi : on retire aussi sa citation des réponses, qui en
    // montrerait le contenu (le serveur fait de même au rechargement).
    case "hidden":
      return messages
        .filter((m) => m.id !== ev.id)
        .map((m) => (m.parent?.id === ev.id ? { ...m, parentId: null, parent: null } : m));
    case "reaction":
      return messages.map((m) => (m.id === ev.messageId ? { ...m, reactions: ev.reactions } : m));
    // Un état plus ancien que celui affiché (réponse HTTP doublée par le
    // `poll:update` d'un vote suivant) est ignoré.
    case "poll":
      return messages.map((m) =>
        m.id === ev.messageId && !(m.poll && m.poll.version > ev.poll.version)
          ? { ...m, poll: ev.poll }
          : m
      );
    case "userDeleted":
      return messages
        .filter((m) => m.author?.id !== ev.userId)
        .map((m) => withoutUser(m, ev.userId));
  }
}

// N'applique `ev` qu'au fil du salon `channelId` : celui d'une autre conversation
// (en cours de remplacement) n'est jamais touché.
function applyToTimeline(t: Timeline, channelId: string | undefined, ev: LiveEvent): Timeline {
  if (t.channelId !== channelId) return t;
  const messages = applyLiveEvent(t.messages, ev);
  return messages === t.messages ? t : { ...t, messages };
}

// Resynchronisation : la page la plus récente fait foi sur sa fenêtre (messages
// manqués, modifiés ou supprimés pendant une coupure). L'historique déjà chargé
// au-dessus n'est gardé que s'il la rejoint — son 1er message figure dans le fil —
// sinon (plus d'une page manquée) on repart de cette page seule.
function mergeLatestPage(t: Timeline, res: MessagesResponse): Timeline {
  const page = res.messages;
  if (res.hasMore) {
    const joint = t.messages.findIndex((m) => m.id === page[0]?.id);
    if (joint !== -1) return { ...t, messages: [...t.messages.slice(0, joint), ...page] };
  }
  return { ...t, messages: page, hasMore: !!res.hasMore };
}

function fmtBytes(n: number) {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} ko`;
  return `${(n / 1024 / 1024).toFixed(1)} Mo`;
}

interface ImageThumbProps {
  attachment: Attachment;
  onOpen: () => void;
  onDownload: (e: React.MouseEvent) => void;
}

// Vignette d'une image jointe. Issue #559 : pendant le téléchargement, la zone
// restait vide/figée sans aucun retour visuel (ressenti comme une app qui ne
// répond pas). On superpose un indicateur de chargement tant que l'`<img>` n'a
// pas émis `load` (ou `error`). `loading="lazy"` évite par ailleurs de charger
// d'un coup toutes les vignettes du fil, au profit de celles qui sont visibles.
//
// Vignette bornée à la largeur du message (`max-w-full`) : une image de 320 px
// faisait déborder le fil sur les mobiles étroits. `object-scale-down`
// n'agrandit jamais une petite image, posée sur un fond neutre aux dimensions
// minimales de la vignette.
function ImageThumb({ attachment: a, onOpen, onDownload }: ImageThumbProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="group/att relative max-w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100 sm:max-w-xs">
      <button
        type="button"
        onClick={onOpen}
        title={a.filename}
        className="block max-w-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-aubergine-400"
      >
        {!loaded && (
          <div
            role="status"
            aria-label="Chargement de la photo…"
            className="pointer-events-none absolute inset-0 grid place-items-center"
          >
            <div className="size-7 animate-spin rounded-full border-2 border-slate-300 border-t-slate-500" />
          </div>
        )}
        <img
          src={attachmentUrl(a.id)}
          alt={a.filename}
          loading="lazy"
          // `error` lève aussi l'indicateur : une image cassée afficherait
          // l'icône du navigateur plutôt que de tourner indéfiniment.
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(true)}
          className="block max-h-64 min-h-20 min-w-28 max-w-full object-scale-down"
        />
      </button>
      {/* Légende au survol (souris uniquement : `hover:` ne s'applique pas aux
          écrans tactiles), sous le bouton de téléchargement. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 via-black/30 to-transparent pb-2 pl-2.5 pr-14 pt-8 text-white opacity-0 transition-opacity group-hover/att:opacity-100">
        <div className="truncate text-xs font-medium">{a.filename}</div>
        <div className="text-[11px] text-white/80">{fmtBytes(a.size)}</div>
      </div>
      <button
        type="button"
        title="Télécharger"
        aria-label={`Télécharger ${a.filename}`}
        onClick={onDownload}
        className="absolute bottom-2 right-2 grid size-9 place-items-center rounded-full bg-white/90 text-aubergine-700 shadow-md ring-1 ring-black/10 backdrop-blur-sm transition hover:bg-white hover:text-aubergine-800 active:scale-95 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-aubergine-400"
      >
        <DownloadIcon className="size-[18px]" />
      </button>
    </div>
  );
}

// Issue #479 : dès qu'un message comporte plusieurs pièces jointes, un bouton
// « Tout télécharger » les enregistre toutes en une seule action, sans devoir
// cliquer sur chaque bouton individuel. Une barre de progression prend sa place
// pendant le téléchargement, qui peut être long.
function DownloadAll({ attachments }: { attachments: Attachment[] }) {
  const download = useArchiveDownload(attachments[0].id);
  if (download?.state === "running") {
    const { percent } = download;
    return (
      <div className="mt-1.5 w-full px-2 py-1 text-xs font-medium text-aubergine-700 sm:w-80">
        <div className="flex justify-between gap-2">
          <span>
            {percent < 100
              ? `Téléchargement de ${attachments.length} fichiers…`
              : "Création de l'archive…"}
          </span>
          <span className="tabular-nums">{percent} %</span>
        </div>
        <div
          role="progressbar"
          aria-label="Téléchargement des pièces jointes"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-1 h-1.5 rounded-full bg-slate-200"
        >
          <div
            className={`h-full rounded-full bg-aubergine-600 transition-[width] ${percent < 100 ? "" : "animate-pulse motion-reduce:animate-none"}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    );
  }
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2">
      <button
        type="button"
        onClick={() => startArchiveDownload(attachments)}
        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-aubergine-700 transition-colors hover:bg-slate-100 hover:text-aubergine-800 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-aubergine-400"
      >
        <DownloadIcon className="size-4" />
        Tout télécharger ({attachments.length})
      </button>
      <span role="status" className="text-xs text-slate-500">
        {download?.state === "done" && "✓ Archive prête"}
        {download?.state === "error" && "Archive impossible : fichiers téléchargés un par un"}
      </span>
    </div>
  );
}

interface AttachmentsProps {
  attachments?: Attachment[];
}

function Attachments({ attachments }: AttachmentsProps) {
  // Clicking an attachment opens an in-app preview modal (with a download button)
  // instead of navigating to the raw server URL in a new tab.
  const [selected, setSelected] = useState<Attachment | null>(null);
  if (!attachments?.length) return null;
  return (
    <>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {attachments.map((a) => {
          const isImg = a.mimeType?.startsWith("image/");
          // Issue #366 : un bouton « Télécharger » accessible directement sur
          // chaque pièce jointe, sans ouvrir l'aperçu au préalable. Il est posé en
          // overlay (absolu) SUR la vignette / la carte et non plus à côté : il ne
          // consomme plus de largeur, ne peut plus être poussé hors de l'écran et
          // reste visible en permanence (pas de survol sur mobile). Le clic ne
          // doit pas déclencher l'ouverture de l'aperçu (stopPropagation).
          const download = (e: React.MouseEvent) => {
            e.stopPropagation();
            downloadAttachment(a);
          };
          if (isImg) {
            return (
              <ImageThumb
                key={a.id}
                attachment={a}
                onOpen={() => setSelected(a)}
                onDownload={download}
              />
            );
          }
          // Issue #371 : icône spécifique au type de fichier (PDF, Word, Excel…)
          // plutôt qu'une icône générique unique, pour reconnaître le format d'un
          // coup d'œil. Les images sont traitées plus haut (vignette d'aperçu).
          // La carte prend toute la largeur du message sur mobile (une par ligne)
          // et 20rem au-delà ; `pr-14` réserve la place du bouton en overlay pour
          // que le nom, tronqué, ne passe jamais dessous.
          const { icon, label, tone } = fileIcon(a.mimeType, a.filename);
          const ext = extOf(a.filename);
          return (
            <div key={a.id} className="relative w-full max-w-full sm:w-80">
              <button
                type="button"
                onClick={() => setSelected(a)}
                title={a.filename}
                className="flex w-full min-w-0 items-center gap-3 rounded-lg border border-slate-200 bg-white py-2 pl-2 pr-14 text-left shadow-xs transition-colors hover:border-aubergine-400 hover:bg-slate-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-aubergine-400"
              >
                <span
                  className={`grid size-10 shrink-0 place-items-center rounded-md text-xl ring-1 ring-inset ${tone}`}
                  title={label}
                >
                  {icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-800">
                    {a.filename}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {ext ? ext.toUpperCase() : label} · {fmtBytes(a.size)}
                  </span>
                </span>
              </button>
              <button
                type="button"
                title="Télécharger"
                aria-label={`Télécharger ${a.filename}`}
                onClick={download}
                className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-aubergine-700 text-white shadow-sm transition hover:bg-aubergine-600 active:scale-95 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-aubergine-400 focus-visible:ring-offset-1"
              >
                <DownloadIcon className="size-[18px]" />
              </button>
            </div>
          );
        })}
      </div>
      {attachments.length > 1 && <DownloadAll attachments={attachments} />}
      {selected && (
        <AttachmentModal attachment={selected} onClose={() => setSelected(null)} />
      )}
    </>
  );
}

function formatDate(d: string | Date) {
  const date = new Date(d);
  return date.toLocaleString([], { hour: "2-digit", minute: "2-digit" });
}

function dayLabel(d: string | Date) {
  const date = new Date(d);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (same(date, today)) return "Aujourd'hui";
  if (same(date, yesterday)) return "Hier";
  return date.toLocaleDateString();
}

function typingLabel(userIds: string[], channel: Channel, currentUser: User | null) {
  const names = userIds
    .filter((id) => id !== currentUser?.id)
    .map(
      (id) =>
        channel.members?.find((m) => m.id === id)?.displayName || "Quelqu'un"
    );
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} est en train d'écrire`;
  if (names.length === 2) return `${names[0]} et ${names[1]} écrivent`;
  return "Plusieurs personnes écrivent";
}

function reactionLabel(users: ReactionUser[]) {
  const names = (users || []).map((u) => u.displayName || "Quelqu'un");
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} a réagi`;
  if (names.length === 2) return `${names[0]} et ${names[1]} ont réagi`;
  const others = names.length - 2;
  return `${names[0]}, ${names[1]} et ${others} autre${others > 1 ? "s" : ""} ont réagi`;
}

// « Vu par Alice », « Vu par Alice et Bob », « Vu par Alice, Bob et Carol » ;
// au-delà de dix noms, les neuf premiers « et N autres ».
function seenLabel(users: User[]) {
  const names = users.map((u) => u.displayName || u.username);
  if (names.length > 10) return `Vu par ${names.slice(0, 9).join(", ")} et ${names.length - 9} autres`;
  if (names.length === 1) return `Vu par ${names[0]}`;
  return `Vu par ${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}`;
}

// Fusionne des positions vues dans celles du salon. Chacune ne fait qu'avancer :
// un `channel:seen` peut précéder la réponse d'un chargement lu en base avant lui.
function mergeReads(reads: Reads, channelId: string, rows: MessageRead[]): Reads {
  const byUser = reads.channelId === channelId ? { ...reads.byUser } : {};
  for (const r of rows) {
    const seenAt = new Date(r.seenAt).getTime();
    if (seenAt > (byUser[r.userId]?.seenAt ?? -Infinity)) {
      byUser[r.userId] = { seenAt, joinedAt: new Date(r.joinedAt).getTime() };
    }
  }
  return { channelId, byUser };
}

// Accusés de lecture du fil : id du message → les membres dont c'est le dernier
// message vu (leurs avatars sous lui). Sont écartés l'utilisateur lui-même,
// l'auteur du message — l'avoir écrit dit déjà qu'il l'a vu — et un message
// antérieur à l'arrivée du membre dans le salon : rien ne dit qu'il est remonté
// le lire.
function readMarks(
  messages: Message[],
  members: User[],
  byUser: Record<string, ReadPos>,
  meId: string | undefined
) {
  const markers = new Map<string, User[]>();
  const readers = members
    .filter((u) => u.id !== meId && byUser[u.id])
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "fr"));
  if (!readers.length) return markers;
  const times = messages.map((m) => new Date(m.createdAt).getTime());
  for (const u of readers) {
    const { seenAt, joinedAt } = byUser[u.id];
    let last: Message | null = null;
    for (let i = 0; i < messages.length && times[i] <= seenAt; i++) {
      if (times[i] >= joinedAt) last = messages[i];
    }
    if (!last || last.author?.id === u.id) continue;
    const list = markers.get(last.id);
    if (list) list.push(u);
    else markers.set(last.id, [u]);
  }
  return markers;
}

// Le message le plus récent qui est à l'écran du fil (cf. DISPLAYED_MIN_PX).
function lastDisplayed(
  container: HTMLElement,
  messages: Message[],
  rows: Record<string, HTMLElement>
) {
  const box = container.getBoundingClientRect();
  for (let i = messages.length - 1; i >= 0; i--) {
    const row = rows[messages[i].id];
    if (!row) continue;
    const r = row.getBoundingClientRect();
    // Au-dessus de l'écran : les plus anciens le sont aussi.
    if (r.bottom <= box.top) return null;
    const visible = Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top);
    if (visible >= Math.min(r.height, DISPLAYED_MIN_PX)) return messages[i];
  }
  return null;
}

function previewSnippet(body: string | null | undefined, max = 60) {
  const flat = (body || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max - 1) + "…" : flat;
}

// Niveaux de notification par channel exposés dans le menu du header.
const NOTIFY_OPTIONS: {
  value: NotifyLevel;
  icon: string;
  label: string;
  hint: string;
}[] = [
  { value: "all", icon: "🔔", label: "Tout", hint: "Notifier chaque message" },
  { value: "mentions", icon: "💬", label: "Mentions", hint: "Seulement quand je suis cité" },
  { value: "none", icon: "🔕", label: "Muet", hint: "Aucune notification" },
];

// Corps d'un message transféré (#124) : une ligne d'attribution + le texte
// d'origine cité en bloc markdown (chaque ligne préfixée par « > » pour rester
// dans la citation). Les pièces jointes ne sont pas reportées (elles sont liées
// au message d'origine côté serveur) — seul le texte est transféré.
function buildForwardBody(message: Message) {
  const author = message.author?.displayName || "?";
  const quoted = (message.body || "")
    .split("\n")
    .map((line: string) => `> ${line}`)
    .join("\n");
  return `**↪ Message transféré de ${author} :**\n${quoted}`;
}

interface ChannelViewProps {
  channel: Channel | null;
  currentUser: User | null;
  socket?: Socket | null;
  onlineUserIds?: Set<string>;
  onAddMembers?: () => void;
  /** Ouvre le panneau « Détails » du salon ouvert, sur l'onglet voulu. */
  onShowDetails?: (tab: DetailsTab) => void;
  onNotifyLevelChange?: (channelId: string, level: NotifyLevel) => void;
  channels?: Channel[];
  onSwitchChannel?: (channel: Channel) => void;
  /** Message à faire défiler + mettre en évidence à l'ouverture (recherche #319). */
  focusMessageId?: string | null;
  /** Appelé une fois la mise en évidence effectuée, pour relâcher `focusMessageId`. */
  onFocusHandled?: () => void;
  /** Photos reçues via la feuille de partage de l'OS (Web Share Target, #346). */
  sharedFiles?: File[] | null;
  /** Appelé une fois les fichiers partagés attachés, pour relâcher `sharedFiles`. */
  onSharedFilesHandled?: () => void;
  onBackToList?: (() => void) | null;
}

export default function ChannelView({
  channel,
  currentUser,
  socket,
  onlineUserIds,
  onAddMembers,
  onShowDetails,
  // Persiste le niveau de notification choisi pour ce channel (remonte à App.jsx).
  onNotifyLevelChange,
  // Liste complète des conversations + bascule, pour le transfert de message (#124).
  channels = [],
  onSwitchChannel,
  // Message ciblé par la recherche (#319) + accusé de prise en compte.
  focusMessageId,
  onFocusHandled,
  // Photos partagées vers la PWA (#346) + accusé de prise en compte.
  sharedFiles,
  onSharedFilesHandled,
  // Mobile-only : retour à la liste des canaux (annule activeChannelId dans App.jsx).
  // Sur desktop (md+), le bouton est masqué et la sidebar reste à gauche en permanence.
  onBackToList,
}: ChannelViewProps) {
  // Pagination par curseur : 200 messages les plus récents à l'ouverture, puis
  // « charger les plus anciens » par paquets de 200 (cf. loadOlder + l'API `before`).
  const [timeline, setTimeline] = useState<Timeline>(EMPTY_TIMELINE);
  // Le fil n'est montré — ni exploité : pagination, recherche, défilement — que
  // s'il appartient au salon ouvert : jamais celui de la conversation précédente
  // pendant que la nouvelle charge, ni si ce chargement échoue.
  const timelineShown = !!channel && timeline.channelId === channel.id;
  const messages = timelineShown ? timeline.messages : NO_MESSAGES;
  const hasMore = timelineShown && timeline.hasMore;
  // Salon dont le chargement initial a échoué : erreur + « Réessayer », qui
  // incrémente `retryKey` pour relancer l'effet de chargement.
  const [failedChannelId, setFailedChannelId] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  // Évènements temps réel reçus pendant un chargement en cours (null : aucun).
  // La page renvoyée a pu être lue en base AVANT eux : ils sont rejoués dessus.
  const pendingLiveRef = useRef<LiveEvent[] | null>(null);
  // Id du 1er message non lu à l'ouverture (frontière renvoyée par le serveur) :
  // on s'y positionne, et un séparateur « Nouveaux messages » le marque.
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null);
  // Accusés de lecture du salon ouvert : chargés avec le fil, puis tenus à jour
  // par `channel:seen` (voir readMarks).
  const [reads, setReads] = useState<Reads>(NO_READS);
  const markers = useMemo(
    () =>
      readMarks(
        messages,
        channel?.members ?? [],
        reads.channelId === channel?.id ? reads.byUser : {},
        currentUser?.id
      ),
    [messages, channel?.members, channel?.id, reads, currentUser?.id]
  );
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [scheduled, setScheduled] = useState<ScheduledMessage[]>([]);
  const [showScheduled, setShowScheduled] = useState(false);
  // Recherche par mots-clés DANS la conversation ouverte (#589) : réutilise la
  // recherche plein texte serveur (GET /search), restreinte à ce salon via
  // `channelId`. `showSearch` ouvre le panneau, `searchResults` liste les
  // messages correspondants (cliquables → saut + mise en évidence).
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  // Discord-style: tapping "Répondre" sets the target here; the next outgoing
  // message gets `parentId` and clears it. No more side panel.
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  // Message en cours de transfert vers une autre conversation (#124). Ouvre la
  // modale de sélection de destination ; null = modale fermée.
  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null);
  // Salon pour lequel la création d'un sondage est ouverte : la fenêtre ne suit
  // pas un changement de conversation (notification cliquée, retrait du salon),
  // un sondage ne part donc jamais ailleurs que là où il a été commencé.
  const [pollChannelId, setPollChannelId] = useState<string | null>(null);
  if (pollChannelId && pollChannelId !== channel?.id) setPollChannelId(null);
  const [typingUserIds, setTypingUserIds] = useState<string[]>([]);
  // Étape en cours de l'expert Claude (event claude:progress), affichée sous
  // l'indicateur de saisie à la place du générique « Claude est en train
  // d'écrire ». Effacée à l'arrivée de sa réponse ou après un silence.
  const [claudeStatus, setClaudeStatus] = useState<string>("");
  const claudeStatusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showNotifyMenu, setShowNotifyMenu] = useState(false);
  const notifyMenuRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // Pilote le scroll après une maj de `messages` : "bottom" (initial / nouveau
  // message alors qu'on est déjà en bas), "preserve" (préfixe d'anciens messages
  // → garder la position), ou null (édition/suppression/réaction → ne pas bouger).
  const scrollModeRef = useRef<ScrollMode | null>({ type: "bottom" });
  // Vrai tant qu'on est censé rester collé au dernier message : piloté par le
  // scroll de l'utilisateur (onScrollContainer) et par le mode "bottom". Sert à
  // se re-caler quand du contenu tardif (images de PJ, polices) agrandit la liste
  // APRÈS le scroll initial et nous laisserait 1-6 messages trop haut.
  const stickBottomRef = useRef(true);
  // Ancre « premier non-lu » : tant que vrai, on ramène la vue sur le séparateur
  // des nouveaux messages (le contenu au-dessus peut charger et le décaler),
  // jusqu'à ce que l'utilisateur scrolle lui-même. unreadElRef = le séparateur.
  const unreadAnchorRef = useRef(false);
  const unreadElRef = useRef<HTMLDivElement | null>(null);
  // Horodatage de la dernière interaction de l'utilisateur avec le fil (cf.
  // USER_SCROLL_WINDOW_MS) : seule elle peut décoller la vue du bas.
  const userScrollAtRef = useRef(0);
  const messageRefs = useRef<Record<string, HTMLElement>>({});
  // Dernier message signalé affiché au serveur (salon + horodatage, ms) : on ne
  // renvoie qu'un message plus récent (cf. reportDisplayed).
  const reportedRef = useRef<{ channelId: string | null; at: number }>({ channelId: null, at: 0 });
  const reportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // Brouillons en cours par conversation (texte + pièces jointes déjà uploadées) :
  // ChannelView n'est PAS remonté au changement de salon, donc ce ref survit et
  // permet de restaurer le bon brouillon au retour (#165). Le Composer, lui, est
  // remonté par `key` de salon et lit/écrit uniquement l'entrée du salon courant.
  const draftsRef = useRef<Record<string, Draft>>({});
  const lastTypingSent = useRef(0);
  // Glisser-déposer de fichiers sur la zone de chat. Le compteur gère les
  // événements dragenter/dragleave qui se déclenchent aussi sur les enfants :
  // on n'éteint l'overlay que lorsqu'il revient à zéro (on a vraiment quitté
  // la zone). L'upload lui-même est délégué au Composer via cette ref.
  const composerRef = useRef<ComposerHandle | null>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  function isFileDrag(e: React.DragEvent<HTMLElement>) {
    return Array.from(e.dataTransfer?.types || []).includes("Files");
  }

  function onDragEnter(e: React.DragEvent<HTMLElement>) {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    // Conversation d'app en lecture seule : rien à joindre (le dépôt est ignoré).
    if (channel?.kind === "app") return;
    dragDepth.current += 1;
    setDragging(true);
  }

  function onDragOver(e: React.DragEvent<HTMLElement>) {
    if (!isFileDrag(e)) return;
    // Indispensable pour autoriser le drop (sinon le navigateur ouvre le fichier).
    e.preventDefault();
  }

  function onDragLeave(e: React.DragEvent<HTMLElement>) {
    if (!isFileDrag(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }

  function onDrop(e: React.DragEvent<HTMLElement>) {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) composerRef.current?.ingestFiles(files);
  }

  // Photos partagées vers la PWA (#346) : une fois une conversation ouverte, on
  // les attache au Composer (même chemin que le glisser-déposer) puis on accuse
  // réception pour que App.jsx relâche l'état. Si aucune conversation n'est
  // encore ouverte au boot, on patiente : l'effet se rejoue quand `channel`
  // devient disponible.
  useEffect(() => {
    // Pas dans une conversation d'app (lecture seule) : les photos attendent la
    // prochaine conversation ouverte plutôt que de se perdre.
    if (!sharedFiles?.length || !channel || channel.kind === "app") return;
    composerRef.current?.ingestFiles(sharedFiles);
    onSharedFilesHandled?.();
  }, [sharedFiles, channel, onSharedFilesHandled]);

  // Scroll to a message (clicked from a quote bubble) and flash it for 1.5 s.
  function jumpToMessage(id: string) {
    const el = messageRefs.current[id];
    if (!el) return;
    // Saut voulu hors du bas : on coupe le collage bas / l'ancre « non lus »
    // pour que les re-calages automatiques ne ramènent pas la vue.
    stickBottomRef.current = false;
    unreadAnchorRef.current = false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("ring-2", "ring-amber-400");
    setTimeout(() => el.classList.remove("ring-2", "ring-amber-400"), 1500);
  }

  // The channel's id drives every effect below; depend on the primitive (not the
  // `channel` object) so realtime subscriptions don't churn on identity changes.
  const activeChannelId = channel?.id;

  useEffect(() => {
    if (!activeChannelId) return;
    let cancelled = false;
    // Plusieurs chargements peuvent se chevaucher (ouverture, reconnexion, retour
    // au premier plan) : seule la réponse du DERNIER fait foi, et le premier qui
    // aboutit tient lieu d'ouverture.
    let latest = 0;
    let opened = false;
    // Ouverture en échec (panne, délai dépassé, réseau pas encore prêt au
    // démarrage) : en plus du bouton « Réessayer », un nouvel essai automatique,
    // de plus en plus espacé (2 s, 4 s… 30 s au plus), jusqu'à ce que le fil
    // s'affiche ou qu'on change de conversation.
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    setFailedChannelId(null);
    setScheduled([]);
    setLoadingOlder(false);
    setTypingUserIds([]);
    setClaudeStatus("");
    setReplyingTo(null);
    setFirstUnreadId(null);

    // Charge la page la plus récente. Rejoué à chaque (re)connexion du socket et
    // à chaque retour au premier plan : ce qui a été posté pendant une coupure
    // (PWA en arrière-plan, veille, changement de réseau) n'a jamais été poussé
    // par le socket, et n'apparaîtrait sinon qu'en rouvrant la conversation.
    const load = () => {
      clearTimeout(retryTimer);
      retryTimer = undefined;
      const attempt = ++latest;
      pendingLiveRef.current = [];
      api
        .messages(activeChannelId)
        .then((res: MessagesResponse) => {
          if (cancelled || attempt !== latest) return;
          const live = pendingLiveRef.current ?? [];
          pendingLiveRef.current = null;
          failures = 0;
          if (!opened) {
            opened = true;
            setFailedChannelId(null);
            // Ouverture : sur le PREMIER message non lu s'il y en a un (et qu'il est
            // dans la page chargée), sinon en bas (dernier message).
            const fuId =
              res.firstUnreadId && res.messages.some((m) => m.id === res.firstUnreadId)
                ? res.firstUnreadId
                : null;
            setFirstUnreadId(fuId);
            scrollModeRef.current = fuId ? { type: "unread" } : { type: "bottom" };
            setTimeline({
              channelId: activeChannelId,
              messages: live.reduce(applyLiveEvent, res.messages),
              hasMore: !!res.hasMore,
            });
          } else {
            // Resynchronisation : même règle de défilement qu'un message temps réel.
            const el = scrollRef.current;
            const nearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 150;
            scrollModeRef.current = nearBottom ? { type: "bottom" } : null;
            setTimeline((t) => {
              if (t.channelId !== activeChannelId) return t;
              const merged = mergeLatestPage(t, res);
              return { ...merged, messages: live.reduce(applyLiveEvent, merged.messages) };
            });
          }
          setReads((r) => mergeReads(r, activeChannelId, res.reads ?? []));
          // La lecture n'est signalée qu'une fois ce fil à l'écran (effet sur
          // `messages`, reportDisplayed) : APRÈS la réponse, dont le serveur a
          // calculé `firstUnreadId` à partir de l'ancien `lastReadAt` — un
          // `channel:read` émis avant l'aurait effacé.
        })
        .catch(() => {
          if (cancelled || attempt !== latest) return;
          pendingLiveRef.current = null;
          // Une resynchro ratée laisse le fil tel quel ; à l'ouverture, on le
          // signale et on réessaie tout seul.
          if (!opened) {
            setFailedChannelId(activeChannelId);
            retryTimer = setTimeout(load, Math.min(30_000, 2_000 * 2 ** failures++));
          }
        });
    };
    load();
    api
      .scheduled(activeChannelId)
      .then((res: { scheduled: ScheduledMessage[] }) => {
        if (!cancelled) setScheduled(res.scheduled);
      })
      // Secondaire : une panne ici ne doit pas laisser de rejet non traité.
      .catch(() => {});
    socket?.emit("channel:join", activeChannelId);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    // Appli de bureau : `visibilitychange` ne s'y déclenche jamais (le webview
    // reste « visible » dans le tray) ; le retour de la fenêtre n'arrive que par
    // `desktop:presence`. Sans lui, rien ne relançait un chargement resté en
    // plan après une veille, un retour du tray ou un clic sur une notification —
    // seul un changement de conversation ramenait le fil.
    const onPresence = (e: Event) => {
      const back = (e as CustomEvent<{ visible?: boolean; focused?: boolean }>).detail;
      if (back?.visible && back.focused) load();
    };
    // Retour du réseau : inutile d'attendre le prochain essai.
    const onOnline = () => load();
    socket?.on("connect", load);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("desktop:presence", onPresence);
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      pendingLiveRef.current = null;
      socket?.off("connect", load);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("desktop:presence", onPresence);
      window.removeEventListener("online", onOnline);
      // Vidé en QUITTANT le salon (et non à l'ouverture du suivant) : rouvert plus
      // tard — retour à la liste sur mobile puis le même salon —, il ne doit pas
      // réafficher son ancien fil, le temps d'un rendu, avant de recharger.
      setTimeline(EMPTY_TIMELINE);
    };
  }, [activeChannelId, socket, retryKey]);

  // Recherche (#319) : dès que le message ciblé est présent dans la page chargée,
  // on le fait défiler + on le met en évidence, puis on relâche le focus côté App.
  // S'il n'y est pas encore (le salon vient d'être ouvert et charge sa page), on
  // laisse le focus posé : ce même effet se rejoue quand `messages` arrive.
  useEffect(() => {
    if (!focusMessageId) return;
    if (!messages.some((m) => m.id === focusMessageId)) return;
    jumpToMessage(focusMessageId);
    onFocusHandled?.();
  }, [focusMessageId, messages, onFocusHandled]);

  // Recherche dans la conversation (#589) : on referme et vide le panneau à
  // chaque changement de salon pour ne pas traîner les résultats de l'ancien.
  useEffect(() => {
    setShowSearch(false);
    setSearchQuery("");
    setSearchResults([]);
    setSearchLoading(false);
  }, [activeChannelId]);

  // Interroge le serveur (plein texte, restreint à ce salon) quand une requête
  // est saisie. Débattu à 180 ms et annulable, comme la recherche unifiée.
  useEffect(() => {
    const q = searchQuery.trim();
    if (!showSearch || !activeChannelId || !q) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    let cancelled = false;
    setSearchLoading(true);
    const t = setTimeout(() => {
      api
        .search({ q, channelId: activeChannelId })
        .then((res) => {
          if (!cancelled) setSearchResults(res.results || []);
        })
        .catch(() => {
          /* transitoire — on garde les derniers résultats */
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [searchQuery, showSearch, activeChannelId]);

  // Retour sur la fenêtre (focus, onglet de nouveau visible) : ce qui est à
  // l'écran devient lu et vu. Sous Tauri, `desktop:presence` est indispensable :
  // le webview ne voit pas toujours passer le focus d'une fenêtre rouverte depuis
  // le tray, et quand il le voit, c'est parfois avant que l'état natif soit à
  // jour — la lecture n'était alors jamais signalée, et la conversation rouvrait
  // sans fin sur son premier message non lu.
  useEffect(() => {
    if (!activeChannelId || !socket) return;
    const onBack = () => requestAnimationFrame(() => reportRef.current());
    window.addEventListener("focus", onBack);
    window.addEventListener("desktop:presence", onBack);
    document.addEventListener("visibilitychange", onBack);
    return () => {
      window.removeEventListener("focus", onBack);
      window.removeEventListener("desktop:presence", onBack);
      document.removeEventListener("visibilitychange", onBack);
    };
  }, [activeChannelId, socket]);

  useEffect(() => {
    if (!socket) return;
    // Applique un évènement au fil du salon ouvert ; pendant un chargement, il est
    // aussi consigné pour être rejoué sur la page attendue (cf. pendingLiveRef).
    function live(ev: LiveEvent) {
      pendingLiveRef.current?.push(ev);
      setTimeline((t) => applyToTimeline(t, activeChannelId, ev));
    }
    function onNew(msg: Message) {
      if (!activeChannelId || msg.channelId !== activeChannelId) return;
      // La réponse de l'expert est arrivée : l'étape en cours n'a plus lieu d'être.
      setClaudeStatus("");
      // Ne suivre le bas que si on y est déjà (ne pas arracher un lecteur
      // d'historique vers le bas à chaque nouveau message).
      const el = scrollRef.current;
      const nearBottom =
        !el || el.scrollHeight - el.scrollTop - el.clientHeight < 150;
      // Replies arrive on `message:new` too in the new model (parent quote is
      // carried inline in `msg.parent`), so a single handler covers both.
      // L'intention de scroll est posée AVANT l'updater : React peut rejouer un
      // updater, ce qui réécrirait le ref après que le useLayoutEffect l'a déjà
      // consommé et remis à null — d'où un saut de scroll parasite. Un message
      // en double (ignoré par applyLiveEvent) repasserait ici sans rien changer :
      // « bottom » alors qu'on y est déjà, ou null, dans les deux cas sans effet.
      scrollModeRef.current = nearBottom ? { type: "bottom" } : null;
      // Lu (et vu) seulement s'il paraît à l'écran : effet sur `messages`.
      live({ type: "new", message: msg });
    }
    // Accusé de lecture d'un membre — l'utilisateur compris, depuis un autre appareil.
    function onSeen(ev: MessageRead & { channelId: string }) {
      if (!activeChannelId || ev.channelId !== activeChannelId) return;
      setReads((r) => mergeReads(r, activeChannelId, [ev]));
    }
    function onUpdated(msg: Message) {
      if (!activeChannelId || msg.channelId !== activeChannelId) return;
      live({ type: "updated", message: msg });
    }
    function onDeleted({ id, channelId }: { id: string; channelId: string }) {
      if (!activeChannelId || channelId !== activeChannelId) return;
      live({ type: "deleted", id });
      // Don't keep an orphaned reply-target if it just vanished.
      setReplyingTo((curr) => (curr?.id === id ? null : curr));
    }
    // Masqué depuis cet appareil ou un autre de l'utilisateur.
    function onHidden({ id, channelId }: { id: string; channelId: string }) {
      if (!activeChannelId || channelId !== activeChannelId) return;
      live({ type: "hidden", id });
      setReplyingTo((curr) => (curr?.id === id ? null : curr));
    }
    function onReaction({
      messageId,
      reactions,
    }: {
      messageId: string;
      reactions: Reaction[];
    }) {
      live({ type: "reaction", messageId, reactions });
    }
    // Sondage : un vote, une réponse ajoutée ou la clôture.
    function onPoll({ messageId, poll }: { messageId: string; poll: Poll }) {
      live({ type: "poll", messageId, poll });
    }
    // Compte supprimé par un admin : tout ce qu'il a publié a disparu côté serveur.
    function onUserDeleted({ userId }: { userId: string }) {
      live({ type: "userDeleted", userId });
      setReplyingTo((curr) => (curr?.author?.id === userId ? null : curr));
    }
    function onTyping({ channelId, userId }: { channelId: string; userId: string }) {
      if (!activeChannelId || channelId !== activeChannelId || userId === currentUser?.id) return;
      setTypingUserIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
      clearTimeout(typingTimers.current[userId]);
      typingTimers.current[userId] = setTimeout(() => {
        setTypingUserIds((prev) => prev.filter((id) => id !== userId));
        delete typingTimers.current[userId];
      }, 4000);
    }
    function onClaudeProgress({ channelId, text }: { channelId: string; text: string }) {
      if (!activeChannelId || channelId !== activeChannelId) return;
      setClaudeStatus(text);
      if (claudeStatusTimer.current) clearTimeout(claudeStatusTimer.current);
      // Garde-fou : si plus rien ne vient (helper muet), effacer le statut ; le
      // tour lui-même reste borné à 15 min côté helper.
      claudeStatusTimer.current = setTimeout(() => setClaudeStatus(""), 45000);
    }
    socket.on("message:new", onNew);
    // Messages de service (« a ajouté Bob ») : leur propre évènement depuis la
    // 1.6.0, pour que les clients antérieurs n'en fassent pas des non-lus.
    socket.on("message:system", onNew);
    socket.on("claude:progress", onClaudeProgress);
    socket.on("message:updated", onUpdated);
    socket.on("message:deleted", onDeleted);
    socket.on("message:hidden", onHidden);
    socket.on("reaction:update", onReaction);
    socket.on("poll:update", onPoll);
    socket.on("user:deleted", onUserDeleted);
    socket.on("typing:update", onTyping);
    socket.on("channel:seen", onSeen);
    return () => {
      socket.off("message:new", onNew);
      socket.off("message:system", onNew);
      socket.off("claude:progress", onClaudeProgress);
      socket.off("message:updated", onUpdated);
      socket.off("message:deleted", onDeleted);
      socket.off("message:hidden", onHidden);
      socket.off("reaction:update", onReaction);
      socket.off("poll:update", onPoll);
      socket.off("user:deleted", onUserDeleted);
      socket.off("typing:update", onTyping);
      socket.off("channel:seen", onSeen);
    };
  }, [socket, activeChannelId, currentUser?.id]);

  // Applique le mode de scroll décidé par la dernière maj de `messages` :
  // "bottom" (coller le bas), "preserve" (on vient de préfixer d'anciens messages
  // → garder le message courant en place) ou null (édition/réaction → ne rien faire).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const mode = scrollModeRef.current;
    if (!el || !mode) return;
    if (mode.type === "bottom") {
      el.scrollTop = el.scrollHeight;
      // On veut le bas (dernier message). Le contenu peut encore grandir APRÈS
      // ce commit (images de PJ pas encore chargées, polices web) et nous laisser
      // trop haut : on retient l'intention (stickBottom) et on se re-cale au frame
      // suivant + à chaque média chargé (effet "load" ci-dessous).
      stickBottomRef.current = true;
      unreadAnchorRef.current = false;
      requestAnimationFrame(() => {
        const s = scrollRef.current;
        if (s && stickBottomRef.current) s.scrollTop = s.scrollHeight;
      });
    } else if (mode.type === "unread") {
      // Ouvre sur le 1er message non lu, séparateur « Nouveaux messages » en haut
      // du viewport. On n'est PAS en bas → pas de collage bas ; on garde l'ancre
      // le temps que le contenu au-dessus (images) se charge (effet "load").
      stickBottomRef.current = false;
      unreadAnchorRef.current = true;
      if (unreadElRef.current) unreadElRef.current.scrollIntoView({ block: "start" });
      else el.scrollTop = el.scrollHeight;
      requestAnimationFrame(() => {
        if (unreadAnchorRef.current && unreadElRef.current) {
          unreadElRef.current.scrollIntoView({ block: "start" });
        }
      });
    } else if (mode.type === "preserve") {
      // Seulement si la page a bien été préfixée devant son ancre : vide ou
      // ignorée (périmée), l'intention n'est consommée qu'à une maj ultérieure
      // du fil, où elle ferait sauter la vue d'un lecteur.
      if (messages.findIndex((m) => m.id === mode.anchorId) > 0) {
        el.scrollTop = el.scrollHeight - mode.prevHeight + mode.prevTop;
        stickBottomRef.current = false;
        unreadAnchorRef.current = false;
      }
    }
    scrollModeRef.current = null;
  }, [messages]);

  // Lecture au fil de l'affichage : signale au serveur le message le plus récent
  // que l'utilisateur a à l'écran, fenêtre active. Il fait avancer ses non-lus —
  // la prochaine ouverture reprend au premier message jamais affiché — et ses
  // accusés de lecture chez les autres membres : une conversation ouverte mais
  // pas défilée n'est lue, et vue, que jusqu'où elle a paru.
  function reportDisplayed() {
    const el = scrollRef.current;
    if (!socket || !activeChannelId || !el || !timelineShown || !isWindowFocused()) return;
    const m = lastDisplayed(el, messages, messageRefs.current);
    if (!m) return;
    const at = new Date(m.createdAt).getTime();
    const prev = reportedRef.current;
    if (prev.channelId === activeChannelId && at <= prev.at) return;
    reportedRef.current = { channelId: activeChannelId, at };
    socket.emit("channel:read", { channelId: activeChannelId, messageId: m.id });
  }
  // Version à jour pour les écouteurs posés par les effets (focus, minuteur).
  const reportRef = useRef(reportDisplayed);
  useLayoutEffect(() => {
    reportRef.current = reportDisplayed;
  });
  // Après chaque maj du fil (ouverture, message reçu, pagination), une fois la
  // vue calée par l'effet ci-dessus et son frame de re-calage.
  useEffect(() => {
    const id = requestAnimationFrame(() => reportRef.current());
    return () => cancelAnimationFrame(id);
  }, [messages]);
  // Au défilement : au plus une fois par REPORT_THROTTLE_MS, sur la position du moment.
  function scheduleReport() {
    if (reportTimerRef.current) return;
    reportTimerRef.current = setTimeout(() => {
      reportTimerRef.current = null;
      reportRef.current();
    }, REPORT_THROTTLE_MS);
  }
  useEffect(
    () => () => {
      if (reportTimerRef.current) clearTimeout(reportTimerRef.current);
    },
    []
  );

  // Suit si l'utilisateur est (encore) au bas de la conversation : dès qu'il
  // remonte lire l'historique, on cesse de le re-caler en bas. Seul un
  // défilement de SON fait (cf. USER_SCROLL_WINDOW_MS) décolle la vue : un
  // scroll né du contenu — image qui se dimensionne juste après le scroll
  // initial, ancrage du navigateur — mesurait un écart au bas et coupait le
  // collage, laissant la conversation ouverte au milieu (#389).
  function onScrollContainer() {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    const byUser = Date.now() - userScrollAtRef.current < USER_SCROLL_WINDOW_MS;
    if (atBottom) stickBottomRef.current = true;
    else if (byUser) stickBottomRef.current = false;
    else if (stickBottomRef.current) el.scrollTop = el.scrollHeight;
    // Chargement auto des messages plus anciens dès qu'on approche du haut du
    // chunk courant (loadOlder préserve la position ; le bouton reste en secours).
    // Jamais tant qu'on colle au bas : à l'ouverture, les images pas encore
    // dimensionnées rendent le fil court, et la page d'anciens préfixée
    // coupait le collage.
    if (el.scrollTop < 200 && hasMore && !loadingOlder && !stickBottomRef.current) loadOlder();
    scheduleReport();
  }

  // Le contenu grandit APRÈS le scroll initial : images de pièces jointes,
  // polices, mais aussi le composer (brouillon restauré, réponse) qui rétrécit
  // le fil. Tant qu'on est censé être en bas (ou sur le séparateur « non lus »),
  // on se re-cale à chaque `load` d'un descendant — en capture, car le `load`
  // d'une <img> ne remonte pas — et à chaque changement de taille du fil ou d'un
  // de ses messages (ResizeObserver : une image se dimensionne avant son `load`).
  //
  // Rejoué à chaque conversation : ChannelView reste monté et rend « Sélectionnez
  // une conversation » sans fil. Posé une seule fois au montage (`[]`), il ne
  // s'attachait jamais quand l'app démarrait sans conversation ouverte — cas
  // courant sur la PWA mobile —, d'où une ouverture tantôt en bas, tantôt au
  // milieu (#389).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const restick = () => {
      const s = scrollRef.current;
      if (!s) return;
      if (stickBottomRef.current) s.scrollTop = s.scrollHeight;
      else if (unreadAnchorRef.current && unreadElRef.current) {
        unreadElRef.current.scrollIntoView({ block: "start" });
      }
    };
    // Une interaction manuelle (molette / doigt / clavier / clic, y compris sur
    // la barre de défilement) libère l'ancre « premier non-lu » et autorise
    // onScrollContainer à décoller la vue du bas.
    const onUserScroll = () => {
      userScrollAtRef.current = Date.now();
      unreadAnchorRef.current = false;
    };
    const sizes = typeof ResizeObserver !== "undefined" ? new ResizeObserver(restick) : null;
    let mo: MutationObserver | null = null;
    if (sizes) {
      sizes.observe(el);
      for (const child of Array.from(el.children)) sizes.observe(child);
      // Les messages sont des enfants directs du fil : on suit ceux qui arrivent
      // ou partent (changement de conversation, pagination, temps réel).
      mo = new MutationObserver((records) => {
        for (const r of records) {
          for (const n of Array.from(r.addedNodes)) {
            if (n instanceof Element) sizes.observe(n);
          }
          for (const n of Array.from(r.removedNodes)) {
            if (n instanceof Element) sizes.unobserve(n);
          }
        }
      });
      mo.observe(el, { childList: true });
    }
    el.addEventListener("load", restick, true);
    el.addEventListener("wheel", onUserScroll, { passive: true });
    el.addEventListener("touchmove", onUserScroll, { passive: true });
    el.addEventListener("keydown", onUserScroll);
    el.addEventListener("pointerdown", onUserScroll);
    return () => {
      sizes?.disconnect();
      mo?.disconnect();
      el.removeEventListener("load", restick, true);
      el.removeEventListener("wheel", onUserScroll);
      el.removeEventListener("touchmove", onUserScroll);
      el.removeEventListener("keydown", onUserScroll);
      el.removeEventListener("pointerdown", onUserScroll);
    };
  }, [activeChannelId]);

  // Charge les 200 messages antérieurs au plus ancien affiché et les préfixe,
  // en conservant la position de lecture (la hauteur grandit par le haut).
  function loadOlder() {
    const cursor = messages[0]?.id;
    if (loadingOlder || !hasMore || !cursor || !channel) return;
    const channelId = channel.id;
    setLoadingOlder(true);
    api
      .messages(channelId, cursor)
      .then((res: MessagesResponse) => {
        const el = scrollRef.current;
        const prevHeight = el ? el.scrollHeight : 0;
        const prevTop = el ? el.scrollTop : 0;
        // Posée avant l'updater, pour la même raison qu'au-dessus (un updater
        // peut être rejoué) ; sans effet si la page n'est finalement pas préfixée.
        scrollModeRef.current = { type: "preserve", prevHeight, prevTop, anchorId: cursor };
        setTimeline((t) => {
          // Page périmée — autre conversation ouverte entre-temps, ou fil reparti
          // d'une page plus récente : son ancre n'est plus en tête, on l'ignore.
          if (t.channelId !== channelId || t.messages[0]?.id !== cursor) return t;
          const seen = new Set(t.messages.map((m) => m.id));
          const older = (res.messages || []).filter((m) => !seen.has(m.id));
          return {
            ...t,
            messages: older.length ? [...older, ...t.messages] : t.messages,
            hasMore: !!res.hasMore,
          };
        });
      })
      .finally(() => setLoadingOlder(false));
  }

  // Ferme le menu de notifications au clic en dehors / changement de channel.
  useEffect(() => {
    if (!showNotifyMenu) return;
    function onDocMouseDown(e: MouseEvent) {
      if (!notifyMenuRef.current?.contains(e.target as Node)) setShowNotifyMenu(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [showNotifyMenu]);

  useEffect(() => {
    setShowNotifyMenu(false);
  }, [channel?.id]);

  async function changeNotifyLevel(level: NotifyLevel) {
    setShowNotifyMenu(false);
    if (!channel || level === (channel.notifyLevel || "all")) return;
    try {
      await api.setChannelNotifyLevel(channel.id, level);
      onNotifyLevelChange?.(channel.id, level);
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }

  async function clearConversation() {
    if (!channel) return;
    setShowClearConfirm(false);
    try {
      await api.clearClaudeConversation(channel.id);
      setTimeline((t) => (t.channelId === channel.id ? { ...t, messages: [], hasMore: false } : t));
      setFirstUnreadId(null);
      setScheduled([]);
      alert("Conversation vidée et session réinitialisée.");
    } catch (e) {
      alert("Erreur en vidant la conversation: " + (e instanceof Error ? e.message : String(e)));
    }
  }

  function send(payload: SendPayload) {
    if (!channel || !socket) return;
    const parentId = replyingTo?.id || null;
    socket.emit(
      "message:send",
      { channelId: channel.id, parentId, ...payload },
      (resp?: SendAck) => {
        if (resp?.error) return alert(resp.error);
        if (resp?.scheduled) {
          // Le raffinement de `resp.scheduled` (test juste au-dessus) ne survit pas
          // au passage dans l'updater : l'assertion le rétablit, sans effet runtime.
          setScheduled((prev) => [...prev, resp.scheduled!]);
        }
      }
    );
    // Always release the reply target on send — Discord-style: one reply, one quote.
    setReplyingTo(null);
  }

  // Transfert (#124) : on renvoie le contenu du message dans la conversation
  // cible via le même `message:send` que l'envoi normal, puis on bascule dessus
  // pour que l'utilisateur voie le résultat.
  function forwardMessage(targetChannel: Channel) {
    if (!socket || !targetChannel || !forwardingMessage) return;
    const body = buildForwardBody(forwardingMessage);
    socket.emit(
      "message:send",
      { channelId: targetChannel.id, body },
      (resp?: SendAck) => {
        if (resp?.error) return alert(resp.error);
        setForwardingMessage(null);
        onSwitchChannel?.(targetChannel);
      }
    );
  }

  function notifyTyping() {
    if (!channel || !socket) return;
    const now = Date.now();
    if (now - lastTypingSent.current < 2000) return;
    lastTypingSent.current = now;
    socket.emit("typing", { channelId: channel.id });
  }

  async function cancelScheduled(id: string) {
    await api.deleteScheduled(id);
    setScheduled((prev) => prev.filter((m) => m.id !== id));
  }

  async function updateScheduled(id: string, body: ScheduledPatch) {
    try {
      const res: { scheduled: ScheduledMessage } = await api.updateScheduled(id, body);
      setScheduled((prev) => prev.map((m) => (m.id === id ? res.scheduled : m)));
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  async function editMessage(id: string, body: string) {
    try {
      const res: { message: Message } = await api.editMessage(id, body);
      setTimeline((t) => applyToTimeline(t, channel?.id, { type: "updated", message: res.message }));
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  async function deleteMessage(message: Message) {
    if (!window.confirm("Supprimer ce message ?")) return;
    try {
      await api.deleteMessage(message.id);
      setTimeline((t) => applyToTimeline(t, channel?.id, { type: "deleted", id: message.id }));
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }

  // Message d'un autre : on ne peut que le masquer pour soi, il reste visible
  // des autres membres.
  async function hideMessage(message: Message) {
    if (!window.confirm("Supprimer ce message pour vous ? Les autres le verront toujours.")) return;
    try {
      await api.hideMessage(message.id);
      setTimeline((t) => applyToTimeline(t, channel?.id, { type: "hidden", id: message.id }));
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }

  // Réponse du serveur à une de nos actions sur un sondage (vote, ajout,
  // clôture) : appliquée tout de suite, sans attendre `poll:update`.
  // Clôturer le sondage d'un autre : admin du salon ou admin du chat (le serveur
  // accepte aussi l'auteur, que PollCard reconnaît seul).
  const canModeratePolls =
    !!channel && !!currentUser && (!!currentUser.isAdmin || isSalonAdmin(channel, currentUser));

  function applyPoll(messageId: string, poll: Poll) {
    setTimeline((t) => applyToTimeline(t, activeChannelId, { type: "poll", messageId, poll }));
  }

  async function reactToMessage(messageId: string, emoji: string) {
    try {
      await api.react(messageId, emoji);
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }

  if (!channel) {
    return (
      <div className="flex-1 grid place-items-center text-slate-400 bg-white">
        Sélectionnez une conversation
      </div>
    );
  }

  // Conversation avec un expert Claude : même vue, mais un en-tête sans « # »,
  // un sous-titre explicatif (la description du canal = l'expert consulté) et
  // pas de gestion de membres (canal figé à {utilisateur, bot} — voir
  // server/src/routes/claude.ts).
  const isClaude = channel.kind === "claude";
  // Conversation d'une petite app (factures…) : elle écrit, on lit. Elle ne lit
  // pas les réponses, alors ni saisie, ni réponse, ni réaction — le serveur les
  // refuse de toute façon (read_only). On agit en ouvrant le lien du message.
  const readOnly = channel.kind === "app";
  const headerTitle = channel.isDirect
    ? channel.displayName
    : isClaude
    ? channel.name || "Expert Claude"
    : salonLabel(channel);
  const currentNotifyOption =
    NOTIFY_OPTIONS.find((o) => o.value === (channel.notifyLevel || "all")) ||
    NOTIFY_OPTIONS[0];
  const dmOther = channel.isDirect
    ? channel.members.find((m) => m.id !== currentUser?.id) || channel.members[0]
    : null;
  const dmOnline = dmOther && onlineUserIds?.has(dmOther.id);
  // Salon (ni DM, ni expert) : le bouton « Détails » (et le nombre de membres)
  // ouvre le panneau de gestion, ouvert à tout membre depuis la 1.6.0 (le
  // panneau n'affiche que les actions permises).
  const salon = isSalon(channel);

  let lastDay: string | null = null;

  return (
    <section
      className="relative flex-1 flex flex-col bg-white text-slate-900 min-w-0 h-full"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {dragging && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-aubergine-700/10 backdrop-blur-xs pointer-events-none">
          <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-aubergine-700 bg-white/90 px-8 py-6 shadow-lg">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-aubergine-700" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <div className="text-lg font-semibold text-aubergine-700">Déposez ici pour envoyer</div>
          </div>
        </div>
      )}
      <header
        className="border-b border-slate-200 px-3 sm:px-4 py-2.5 flex items-center gap-2 sm:gap-3"
        style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}
      >
        {/* Bouton retour : visible uniquement sur mobile (md:hidden). Ferme la conversation
            active dans App.jsx → la Sidebar reprend tout l'écran. Touch target 44×44 minimum
            (recommandation Apple HIG). */}
        {onBackToList && (
          <button
            type="button"
            onClick={onBackToList}
            className="md:hidden -ml-1 w-11 h-11 grid place-items-center rounded-sm text-slate-600 hover:bg-slate-100"
            aria-label="Retour à la liste des conversations"
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6" aria-hidden="true">
              <path
                fill="currentColor"
                d="M15.7 4.3a1 1 0 0 1 0 1.4L9.4 12l6.3 6.3a1 1 0 1 1-1.4 1.4l-7-7a1 1 0 0 1 0-1.4l7-7a1 1 0 0 1 1.4 0Z"
              />
            </svg>
          </button>
        )}
        <div className="flex-1 min-w-0">
          <div className="font-bold truncate">{headerTitle}</div>
          {channel.isDirect ? (
            channel.members.length > 2 ? (
              <div className="text-xs text-slate-500 truncate">
                Groupe · {channel.members.length} personnes
              </div>
            ) : (
              <div className="text-xs text-slate-500 flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    dmOnline ? "bg-green-500" : "bg-slate-400"
                  }`}
                />
                <span className="truncate">{dmOnline ? "En ligne" : "Hors ligne"}</span>
              </div>
            )
          ) : isClaude ? (
            <div className="text-xs text-slate-500 truncate">
              {channel.description || "Expert Claude"} — les analyses peuvent prendre
              plusieurs minutes
            </div>
          ) : (
            <div className="text-xs text-slate-500 truncate">
              <button onClick={() => onShowDetails?.("members")} className="hover:underline">
                {channel.members.length} membre{channel.members.length > 1 ? "s" : ""}
              </button>
              {channel.description ? ` · ${channel.description}` : ""}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {canManageMembers(channel) && (
            <button
              onClick={onAddMembers}
              className="text-xs px-2 py-1.5 rounded-sm border border-slate-300 hover:bg-slate-100 hidden sm:inline-block"
              title="Ajouter des personnes"
            >
              + Membres
            </button>
          )}
          {/* Version compacte du bouton "+ Membres" sur mobile : icône seule. */}
          {canManageMembers(channel) && (
            <button
              onClick={onAddMembers}
              className="sm:hidden w-10 h-10 grid place-items-center rounded-sm text-slate-600 hover:bg-slate-100"
              aria-label="Ajouter des membres"
            >
              <span className="text-xl leading-none">+</span>
            </button>
          )}
          {salon && onShowDetails && (
            <button
              onClick={() => onShowDetails("about")}
              className="w-10 h-10 sm:w-auto sm:h-auto sm:px-2 sm:py-1.5 grid place-items-center sm:inline-block text-xs rounded-sm text-slate-600 hover:bg-slate-100 sm:border sm:border-slate-300"
              title="Détails du groupe"
              aria-label="Détails du groupe"
            >
              <span aria-hidden="true">ⓘ</span>
              <span className="hidden sm:inline ml-1">Détails</span>
            </button>
          )}
          <button
            onClick={() => setShowSearch((v) => !v)}
            className={`w-10 h-10 sm:w-auto sm:h-auto sm:px-2 sm:py-1.5 grid place-items-center sm:inline-block text-xs rounded-sm ${
              showSearch
                ? "bg-aubergine-700 text-white"
                : "text-slate-600 hover:bg-slate-100 sm:border sm:border-slate-300"
            }`}
            title="Rechercher dans la conversation"
            aria-label="Rechercher dans la conversation"
          >
            <span aria-hidden="true">🔍</span>
            <span className="hidden sm:inline ml-1">Rechercher</span>
          </button>
          <button
            onClick={() => setShowScheduled((v) => !v)}
            className={`text-xs px-2 py-1.5 rounded ${
              showScheduled ? "bg-aubergine-700 text-white" : "border border-slate-300"
            }`}
            title="Messages planifiés"
          >
            <span className="hidden sm:inline">Planifiés </span>
            <span aria-hidden="true">⏰</span>
            <span className="ml-1">({scheduled.length})</span>
          </button>
          {isClaude && (
            <button
              onClick={() => setShowClearConfirm(true)}
              className="text-xs px-2 py-1.5 rounded-sm border border-slate-300 hover:bg-slate-100"
              title="Vider l'historique et réinitialiser la session"
            >
              Vider
            </button>
          )}
          <div className="relative" ref={notifyMenuRef}>
            <button
              onClick={() => setShowNotifyMenu((v) => !v)}
              className="w-10 h-10 sm:w-auto sm:h-auto sm:px-2 sm:py-1.5 grid place-items-center sm:inline-block text-xs rounded-sm text-slate-600 hover:bg-slate-100 sm:border sm:border-slate-300"
              title={`Notifications : ${currentNotifyOption.label}`}
              aria-label={`Notifications du groupe : ${currentNotifyOption.label}`}
            >
              <span aria-hidden="true">{currentNotifyOption.icon}</span>
            </button>
            {showNotifyMenu && (
              <div className="absolute right-0 top-full mt-1 z-50 w-60 rounded-lg border border-slate-200 bg-white shadow-xl py-1">
                <div className="px-3 py-1.5 text-xs font-semibold text-slate-500">
                  Notifications de ce groupe
                </div>
                {NOTIFY_OPTIONS.map((opt) => {
                  const active = (channel.notifyLevel || "all") === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => changeNotifyLevel(opt.value)}
                      className={`w-full text-left px-3 py-2 flex items-start gap-2 hover:bg-slate-50 ${
                        active ? "bg-aubergine-700/5" : ""
                      }`}
                    >
                      <span aria-hidden="true" className="text-base leading-5">{opt.icon}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-slate-900">{opt.label}</span>
                        <span className="block text-xs text-slate-500">{opt.hint}</span>
                      </span>
                      {active && <span className="text-aubergine-700" aria-hidden="true">✓</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </header>

      {showScheduled && (
        <div className="border-b border-slate-200 bg-amber-50 px-4 py-2 max-h-40 overflow-y-auto">
          {scheduled.length === 0 ? (
            <div className="text-sm text-slate-500">Aucun message planifié</div>
          ) : (
            scheduled.map((m) => (
              <ScheduledRow
                key={m.id}
                message={m}
                onCancel={() => cancelScheduled(m.id)}
                onSave={(payload) => updateScheduled(m.id, payload)}
              />
            ))
          )}
        </div>
      )}

      {showSearch && (
        <div className="border-b border-slate-200 bg-slate-50 px-3 sm:px-4 py-2.5 space-y-2">
          <div className="flex items-center gap-2">
            <input
              autoFocus
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher dans cette conversation…"
              className="flex-1 min-w-0 rounded-sm border border-slate-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-aubergine-500"
            />
            <button
              type="button"
              onClick={() => setShowSearch(false)}
              className="w-9 h-9 grid place-items-center rounded-sm text-slate-500 hover:bg-slate-200 shrink-0"
              aria-label="Fermer la recherche"
            >
              ✕
            </button>
          </div>
          {searchQuery.trim() && (
            <div className="max-h-56 overflow-y-auto scroll-thin">
              {searchResults.length === 0 ? (
                <div className="text-sm text-slate-500 px-1 py-1">
                  {searchLoading ? "Recherche…" : "Aucun message trouvé"}
                </div>
              ) : (
                searchResults.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => jumpToMessage(m.id)}
                    className="w-full text-left px-2 py-1.5 rounded-sm hover:bg-slate-200"
                  >
                    <span className="block text-sm text-slate-900 truncate">
                      {renderSnippet(m.snippet)}
                    </span>
                    <span className="block text-xs text-slate-500 truncate">
                      {m.author?.displayName || "?"} ·{" "}
                      {new Date(m.createdAt).toLocaleDateString()}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={onScrollContainer}
        className="flex-1 overflow-y-auto scroll-thin px-4 py-3"
      >
        {hasMore && (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              onClick={loadOlder}
              disabled={loadingOlder}
              className="text-sm text-aubergine-700 hover:underline disabled:opacity-50"
            >
              {loadingOlder ? "Chargement…" : "Charger les messages plus anciens"}
            </button>
          </div>
        )}
        {messages.map((m, idx) => {
          const day = dayLabel(m.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          const prev = messages[idx - 1];
          // Replies break the grouping (visual separator on top of the quote
          // bubble), even if the same author posted just before.
          // Un message de service ne se regroupe avec rien (ni avant, ni après).
          const groupWithPrev =
            m.kind !== "system" &&
            !m.parent &&
            prev &&
            prev.kind !== "system" &&
            !prev.parent &&
            prev.author?.id === m.author?.id &&
            // Soustraction de deux Date : JS les convertit en millisecondes ; le
            // cast ne fait que l'expliciter pour TS (rien ne change à l'exécution).
            (new Date(m.createdAt) as unknown as number) -
              (new Date(prev.createdAt) as unknown as number) <
              5 * 60_000 &&
            !showDay;
          const readers = markers.get(m.id);
          return (
            <div key={m.id}>
              {showDay && (
                <div className="flex items-center my-3">
                  <div className="flex-1 border-t border-slate-200" />
                  <div className="px-3 text-xs text-slate-500">{day}</div>
                  <div className="flex-1 border-t border-slate-200" />
                </div>
              )}
              {m.id === firstUnreadId && (
                <div ref={unreadElRef} className="flex items-center my-3 select-none">
                  <div className="flex-1 border-t border-slackred/50" />
                  <div className="px-3 text-xs font-semibold text-slackred uppercase tracking-wide">
                    Nouveaux messages
                  </div>
                  <div className="flex-1 border-t border-slackred/50" />
                </div>
              )}
              {m.kind === "system" ? (
                <SystemMessageRow
                  rowRef={(el) => {
                    if (el) messageRefs.current[m.id] = el;
                    else delete messageRefs.current[m.id];
                  }}
                  message={m}
                />
              ) : (
                <MessageRow
                  rowRef={(el) => {
                    if (el) messageRefs.current[m.id] = el;
                    else delete messageRefs.current[m.id];
                  }}
                  message={m}
                  grouped={groupWithPrev}
                  currentUser={currentUser}
                  onEdit={editMessage}
                  onDelete={deleteMessage}
                  onHide={hideMessage}
                  onReply={readOnly ? undefined : () => setReplyingTo(m)}
                  onForward={() => setForwardingMessage(m)}
                  onReact={readOnly ? undefined : reactToMessage}
                  onJumpToParent={jumpToMessage}
                  canModeratePolls={canModeratePolls}
                  onPollChange={applyPoll}
                />
              )}
              {readers && <ReadMarkers users={readers} />}
            </div>
          );
        })}
        {timelineShown ? (
          messages.length === 0 && (
            <div className="text-center text-slate-400 mt-12 text-sm">
              Premier message dans cette conversation.
            </div>
          )
        ) : failedChannelId === channel.id ? (
          <div className="text-center text-slate-500 mt-12 text-sm">
            Impossible de charger les messages, nouvel essai automatique…{" "}
            <button
              type="button"
              onClick={() => setRetryKey((k) => k + 1)}
              className="text-aubergine-700 hover:underline"
            >
              Réessayer
            </button>
          </div>
        ) : (
          <div className="text-center text-slate-400 mt-12 text-sm">Chargement…</div>
        )}
      </div>

      {readOnly ? (
        <div
          className="border-t border-slate-200 px-4 pt-3 text-sm text-slate-500 text-center"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
          data-testid="app-readonly-notice"
        >
          {channel.displayName || "Cette app"} ne lit pas les réponses : pour agir, ouvrez
          le lien du message.
        </div>
      ) : (
        <div
          className="border-t border-slate-200 px-3 pt-1"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <div className="h-4 px-1 text-xs italic text-slate-500 truncate">
            {claudeStatus
              ? `✳️ ${claudeStatus}…`
              : typingUserIds.length > 0
              ? `${typingLabel(typingUserIds, channel, currentUser)}…`
              : ""}
          </div>
          {replyingTo && (
            <div className="mb-1 flex items-center gap-2 px-2 py-1.5 rounded-sm bg-aubergine-700/10 border border-aubergine-700/30 text-xs">
              <span className="text-aubergine-700 font-semibold">↩ Réponse à</span>
              <span className="font-medium text-slate-900">
                {replyingTo.author?.displayName || "?"}
              </span>
              <span className="flex-1 truncate text-slate-600">
                {previewSnippet(replyingTo.body, 90)}
              </span>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                className="text-slate-500 hover:text-slate-900 px-1"
                title="Annuler la réponse"
              >
                ✕
              </button>
            </div>
          )}
          <Composer
            // Un brouillon est propre à SA conversation : le remontage par salon
            // (`key`) garantit qu'il ne « fuit » jamais vers une autre conversation
            // (risque d'envoi au mauvais destinataire — #144), tandis que
            // `initialDraft`/`onDraftChange` le conservent et le restaurent au
            // retour sur le salon (#165). Le store vit dans `draftsRef` (ci-dessus).
            key={channel.id}
            ref={composerRef}
            initialDraft={draftsRef.current[channel.id]}
            onDraftChange={(draft) => {
              draftsRef.current[channel.id] = draft;
            }}
            onSend={send}
            onTyping={notifyTyping}
            onCreatePoll={isSalon(channel) ? () => setPollChannelId(channel.id) : undefined}
            members={channel.members}
            currentUser={currentUser}
            placeholder={
              channel.isDirect
                ? `Message à ${channel.displayName}`
                : `Message dans #${channel.name}`
            }
          />
        </div>
      )}

      {pollChannelId === channel.id && (
        <PollModal
          channelId={channel.id}
          channelName={channel.name}
          onClose={() => setPollChannelId(null)}
          onCreated={(message) =>
            setTimeline((t) => applyToTimeline(t, channel.id, { type: "new", message }))
          }
        />
      )}

      {forwardingMessage && (
        <ForwardMessageModal
          message={forwardingMessage}
          channels={channels}
          onClose={() => setForwardingMessage(null)}
          onPick={forwardMessage}
        />
      )}

      {showClearConfirm && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50">
          <div className="bg-white rounded-lg shadow-xl max-w-sm mx-4 p-6">
            <h2 className="text-lg font-bold mb-2">Vider la conversation ?</h2>
            <p className="text-sm text-slate-600 mb-6">
              Cela supprimera tous les messages et réinitialisera la session avec l'expert. Cette action est irréversible.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-sm hover:bg-slate-100"
              >
                Annuler
              </button>
              <button
                onClick={clearConversation}
                className="px-4 py-2 text-sm bg-red-600 text-white rounded-sm hover:bg-red-700"
              >
                Vider
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function toLocalIso(value: string | Date) {
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

interface ScheduledRowProps {
  message: ScheduledMessage;
  onCancel: () => void;
  onSave: (payload: ScheduledPatch) => Promise<boolean>;
}

function ScheduledRow({ message, onCancel, onSave }: ScheduledRowProps) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(message.body);
  const [when, setWhen] = useState(toLocalIso(message.scheduledAt));
  const [saving, setSaving] = useState(false);

  function startEdit() {
    setBody(message.body);
    setWhen(toLocalIso(message.scheduledAt));
    setEditing(true);
  }

  async function save() {
    const payload: ScheduledPatch = {};
    if (body.trim() && body.trim() !== message.body) payload.body = body.trim();
    const newDate = new Date(when);
    if (
      !isNaN(newDate.getTime()) &&
      newDate.getTime() !== new Date(message.scheduledAt).getTime()
    ) {
      payload.scheduledAt = newDate.toISOString();
    }
    if (Object.keys(payload).length === 0) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const ok = await onSave(payload);
    setSaving(false);
    if (ok) setEditing(false);
  }

  if (editing) {
    return (
      <div className="py-2 text-sm border-b border-amber-100 last:border-0 space-y-1">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onPaste={pasteAsMarkdown}
          rows={2}
          className="w-full border border-amber-300 rounded-sm px-2 py-1 text-slate-900 resize-none"
        />
        <div className="flex items-center gap-2">
          <input
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className="border border-amber-300 rounded-sm px-2 py-1"
          />
          <button
            onClick={save}
            disabled={saving || !body.trim()}
            className="bg-slackgreen text-white px-3 py-1 rounded-sm font-medium disabled:opacity-50"
          >
            Enregistrer
          </button>
          <button
            onClick={() => setEditing(false)}
            className="text-slate-600 hover:underline"
          >
            Annuler
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 py-1 text-sm border-b border-amber-100 last:border-0">
      <span className="text-amber-700">⏰</span>
      <span className="font-medium whitespace-nowrap">
        {new Date(message.scheduledAt).toLocaleString()}
      </span>
      <span className="text-slate-700 truncate flex-1">{message.body}</span>
      <button onClick={startEdit} className="text-aubergine-700 hover:underline">
        Modifier
      </button>
      <button onClick={onCancel} className="text-red-600 hover:underline">
        Supprimer
      </button>
    </div>
  );
}

// Inline quote bubble for replies. Clicking it jumps to the original message.
// Native `title` provides the full-body tooltip on hover (the user asked for
// "infobulle + lien vers le message").
interface QuoteBubbleProps {
  parent: Message["parent"];
  onJump?: (id: string) => void;
}

function QuoteBubble({ parent, onJump }: QuoteBubbleProps) {
  if (!parent) return null;
  const label = parent.author?.displayName || "?";
  const snippet = previewSnippet(parent.body, 100);
  return (
    <button
      type="button"
      onClick={() => onJump?.(parent.id)}
      title={parent.body || ""}
      className="block w-full text-left mb-1 pl-2 border-l-2 border-aubergine-700/60 hover:border-aubergine-700 group/quote"
    >
      <div className="text-xs text-aubergine-700 font-semibold">↩ {label}</div>
      <div className="text-xs text-slate-600 truncate group-hover/quote:text-slate-900">
        {snippet || <em>(pièce jointe)</em>}
      </div>
    </button>
  );
}

// Accusés de lecture sous un message : les avatars des membres dont c'est le
// dernier message vu (MAX_READ_AVATARS au plus, puis « +N »). Leurs noms
// s'affichent au survol des avatars, pas du message, qui ne montre que sa barre
// d'actions. Au tactile, il n'y a pas de survol (cf. #439) : toucher les avatars
// affiche les noms, toucher ailleurs les masque.
function ReadMarkers({ users }: { users: User[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const shown = users.slice(0, MAX_READ_AVATARS);
  const more = users.length - shown.length;
  const label = seenLabel(users);
  return (
    <div className="flex justify-end pr-4 pb-0.5 select-none">
      <div
        ref={ref}
        role="img"
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className="relative group/seen flex items-center gap-0.5"
      >
        {shown.map((u) => (
          <Avatar key={u.id} user={u} size={18} />
        ))}
        {more > 0 && <span className="pl-0.5 text-[11px] leading-none text-slate-500">+{more}</span>}
        <div
          className={`pointer-events-none absolute bottom-full right-0 z-50 mb-1 w-max max-w-64 rounded-md bg-slate-800 px-2 py-1 text-xs text-white shadow-lg ${
            open ? "block" : "hidden group-hover/seen:block"
          }`}
        >
          {label}
        </div>
      </div>
    </div>
  );
}

// Message de service (« Charles a ajouté Bob au salon ») : une ligne
// d'information centrée, sans avatar ni actions — on ne le modifie, ne le
// supprime, n'y réagit ni n'y répond (le serveur le refuse aussi).
function SystemMessageRow({
  message,
  rowRef,
}: {
  message: Message;
  rowRef?: (el: HTMLDivElement | null) => void;
}) {
  const time = new Date(message.createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div
      ref={rowRef}
      data-system-message
      className="my-1.5 px-4 text-center text-xs text-slate-500"
    >
      <span className="font-semibold text-slate-600">
        {message.author?.displayName || "Quelqu'un"}
      </span>{" "}
      {message.body}
      <span className="ml-1.5 text-slate-400">{time}</span>
    </div>
  );
}

interface MessageRowProps {
  rowRef: (el: HTMLDivElement | null) => void;
  message: Message;
  grouped?: boolean;
  currentUser: User | null;
  onEdit: (id: string, body: string) => Promise<boolean>;
  onDelete: (message: Message) => void;
  onHide: (message: Message) => void;
  onReply?: (message: Message) => void;
  onForward?: () => void;
  onReact?: (messageId: string, emoji: string) => void;
  onJumpToParent?: (id: string) => void;
  /** Admin du salon ou du chat : peut clôturer le sondage d'un autre membre. */
  canModeratePolls?: boolean;
  onPollChange?: (messageId: string, poll: Poll) => void;
}

function MessageRow({
  rowRef,
  message,
  grouped,
  currentUser,
  onEdit,
  onDelete,
  onHide,
  onReply,
  onForward,
  onReact,
  onJumpToParent,
  canModeratePolls = false,
  onPollChange,
}: MessageRowProps) {
  const isOwn = message.author?.id === currentUser?.id;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.body || "");
  const [showPicker, setShowPicker] = useState(false);
  // Retour visuel transitoire du bouton « Copier » (« Copié ✓ »).
  const [copied, setCopied] = useState(false);
  // Appui long (mobile/PWA) / clic droit : rend visible la barre d'actions, qui
  // n'apparaît sinon qu'au survol — inaccessible au tactile faute de `:hover` (#439).
  const [menuOpen, setMenuOpen] = useState(false);
  // Pas d'`onClickCapture` sur la ligne : la barre d'actions y est rendue, et le
  // garde-fou avalerait le premier clic sur Modifier/Transférer après un clic
  // droit. Le clic de relâchement d'un appui long est déjà annulé au touchend.
  const longPress = useLongPress(() => {
    if (!editing) setMenuOpen(true);
  });
  // Point du clic droit à la souris, où s'ouvre le menu. Reste null à l'appui
  // long : la barre d'actions s'affiche alors en haut de la ligne.
  const [menuPos, setMenuPos] = useState<LongPressPosition | null>(null);
  function closeMenu() {
    setMenuOpen(false);
    setMenuPos(null);
  }
  // Le menu du navigateur reste disponible là où il sert : dans le champ de
  // modification (coller), sur un message touché par la sélection (copier un
  // extrait) et, à la souris, sur un lien ou un média (copier l'adresse, l'image).
  // Partout ailleurs sur la ligne, c'est le menu d'actions.
  function onRowContextMenu(e: ReactMouseEvent<HTMLDivElement>) {
    if (editing) return;
    const selection = window.getSelection();
    // Contenance partielle : une sélection à cheval sur plusieurs messages compte
    // pour chacun d'eux, quel que soit le sens du glissé.
    if (selection && !selection.isCollapsed && selection.containsNode(e.currentTarget, true)) {
      return;
    }
    // Android déclenche aussi `contextmenu` à l'appui long.
    const isTouch = (e.nativeEvent as PointerEvent).pointerType === "touch";
    if (!isTouch && (e.target as Element).closest("a, img, video")) return;
    setMenuPos(isTouch ? null : { x: e.clientX, y: e.clientY });
    longPress.handlers.onContextMenu(e);
  }
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const reactBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!showPicker) return;
    function onDocMouseDown(e: MouseEvent) {
      if (pickerRef.current?.contains(e.target as Node)) return;
      if (reactBtnRef.current?.contains(e.target as Node)) return;
      setShowPicker(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [showPicker]);

  function startEdit() {
    setDraft(message.body || "");
    setEditing(true);
  }
  // Copie le texte du message dans le presse-papiers. Repli sur un <textarea>
  // + execCommand quand l'API Clipboard est absente (contexte non sécurisé),
  // même tactique que la copie des logs du rapport de bug.
  async function copy() {
    const text = message.body || "";
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        closeMenu();
      }, 1500);
    } catch {
      // Copie refusée (permission, contexte) : on laisse l'utilisateur
      // sélectionner le texte manuellement, sans bloquer l'UI.
    }
  }
  async function save() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (trimmed === message.body) {
      setEditing(false);
      return;
    }
    const ok = await onEdit(message.id, trimmed);
    if (ok) setEditing(false);
  }
  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setEditing(false);
    }
  }

  const body = editing ? (
    <div className="mt-0.5">
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onPaste={pasteAsMarkdown}
        rows={2}
        className="w-full border border-slate-300 rounded-sm px-2 py-1 text-slate-900 resize-none outline-hidden focus:border-aubergine-700"
      />
      <div className="flex items-center gap-2 mt-1 text-xs">
        <button
          onClick={save}
          disabled={!draft.trim()}
          className="bg-slackgreen text-white px-2 py-1 rounded-sm font-medium disabled:opacity-50"
        >
          Enregistrer
        </button>
        <button onClick={() => setEditing(false)} className="text-slate-600 hover:underline">
          Annuler
        </button>
        <span className="text-slate-400">Entrée pour enregistrer · Échap pour annuler</span>
      </div>
    </div>
  ) : message.poll ? (
    <PollCard
      poll={message.poll}
      authorId={message.author?.id}
      currentUserId={currentUser?.id}
      canModerate={canModeratePolls}
      onChange={(poll) => onPollChange?.(message.id, poll)}
    />
  ) : (
    message.body && (
      <div className="text-slate-900 wrap-break-word">
        <MessageMarkdown>{message.body}</MessageMarkdown>
        {message.editedAt && (
          <span
            className="text-xs text-slate-400 ml-1"
            title={`Modifié le ${new Date(message.editedAt).toLocaleString()}`}
          >
            (modifié)
          </span>
        )}
      </div>
    )
  );

  // Le transfert ne reporte que le texte ; on masque l'action pour un message
  // sans corps (pièce jointe / GIF seul) qui n'aurait rien à transférer (#124).
  const canForward = onForward && !!message.body;
  // Rien à copier pour un message sans corps (pièce jointe / GIF seul).
  const canCopy = !!message.body;
  // Toujours au moins une action : supprimer (son message) ou supprimer pour soi.
  const actions = !editing && (
    <>
      {/* Backdrop invisible : referme le menu d'appui long au tap extérieur, comme
          le menu contextuel de la Sidebar. Absent au survol desktop. */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-40"
          onClick={closeMenu}
          onContextMenu={(e) => {
            // stopPropagation : le backdrop est rendu dans la ligne, dont le clic
            // droit rouvrirait aussitôt le menu.
            e.preventDefault();
            e.stopPropagation();
            closeMenu();
          }}
          aria-hidden="true"
        />
      )}
      <div
        className={
          menuPos
            ? "fixed z-50 w-48 select-none overflow-hidden rounded-md bg-white shadow-lg [&>button]:block [&>button]:w-full [&>button]:px-3 [&>button]:py-1.5 [&>button]:text-left [&>button]:text-sm [&>button:hover]:bg-slate-100"
            : `absolute right-2 top-1 select-none items-center gap-1 bg-white border border-slate-200 rounded-sm shadow-xs ${
                menuOpen ? "flex z-50" : "hidden group-hover:flex"
              }`
        }
        style={
          menuPos
            ? {
                left: Math.min(menuPos.x, window.innerWidth - 200),
                top: Math.min(menuPos.y, window.innerHeight - 200),
              }
            : undefined
        }
      >
        {onReact && (
          <button
            ref={reactBtnRef}
            onClick={() => {
              if (menuPos) closeMenu();
              setShowPicker((v) => !v);
            }}
            className="text-xs text-slate-600 hover:text-aubergine-700 px-2 py-1"
            title="Réagir"
          >
            {menuPos ? "😀 Réagir" : "😀"}
          </button>
        )}
        {onReply && (
          <button
            onClick={() => {
              closeMenu();
              onReply(message);
            }}
            className="text-xs text-slate-600 hover:text-aubergine-700 px-2 py-1"
            title="Répondre"
          >
            Répondre
          </button>
        )}
        {canCopy && (
          <button
            onClick={copy}
            className="text-xs text-slate-600 hover:text-aubergine-700 px-2 py-1"
            title="Copier le texte du message"
          >
            {copied ? "Copié ✓" : "Copier"}
          </button>
        )}
        {canForward && (
          <button
            onClick={() => {
              closeMenu();
              onForward?.();
            }}
            className="text-xs text-slate-600 hover:text-aubergine-700 px-2 py-1"
            title="Transférer vers une autre conversation"
          >
            Transférer
          </button>
        )}
        {/* Un sondage ne se modifie pas : son texte n'est que le repli de la question. */}
        {isOwn && !message.poll && (
          <button
            onClick={() => {
              closeMenu();
              startEdit();
            }}
            className="text-xs text-slate-600 hover:text-aubergine-700 px-2 py-1"
            title="Modifier"
          >
            Modifier
          </button>
        )}
        {isOwn ? (
          <button
            onClick={() => {
              closeMenu();
              onDelete(message);
            }}
            className="text-xs text-slate-600 hover:text-red-600 px-2 py-1"
            title="Supprimer"
          >
            Supprimer
          </button>
        ) : (
          <button
            onClick={() => {
              closeMenu();
              onHide(message);
            }}
            className="text-xs text-slate-600 hover:text-red-600 px-2 py-1"
            title="Supprimer ce message de votre côté seulement"
          >
            Supprimer pour moi
          </button>
        )}
      </div>
    </>
  );

  const picker = showPicker && onReact && (
    <div ref={pickerRef} className="absolute right-2 top-8 z-50 shadow-xl rounded-sm">
      <EmojiPicker
        onEmojiClick={(e) => {
          onReact(message.id, e.emoji);
          setShowPicker(false);
        }}
        width={300}
        height={380}
        previewConfig={{ showPreview: false }}
        lazyLoadEmojis
      />
    </div>
  );

  const reactionChips = message.reactions?.length > 0 && (
    <div className="mt-1 flex flex-wrap gap-1 select-none">
      {message.reactions.map((r) => {
        const mine = r.users?.some((u) => u.id === currentUser?.id);
        return (
          <div key={r.emoji} className="relative group/chip">
            <button
              onClick={() => onReact?.(message.id, r.emoji)}
              className={`text-xs rounded-full border px-2 py-0.5 flex items-center gap-1 ${
                mine
                  ? "border-aubergine-700 bg-aubergine-700/10 text-aubergine-800"
                  : "border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
              }`}
            >
              <span>{r.emoji}</span>
              <span>{r.count}</span>
            </button>
            <div className="pointer-events-none absolute bottom-full left-0 z-50 mb-1 hidden whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-xs text-white shadow-lg group-hover/chip:block">
              {reactionLabel(r.users)}
            </div>
          </div>
        );
      })}
    </div>
  );

  if (grouped) {
    return (
      <div
        ref={rowRef}
        {...longPress.handlers}
        onContextMenu={onRowContextMenu}
        className="relative pl-12 pr-4 py-0.5 hover:bg-slate-50 group rounded-sm pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]"
      >
        {actions}
        {picker}
        <div className="flex items-start gap-2">
          <div className="text-xs text-slate-400 w-0 group-hover:w-10 overflow-hidden transition-all select-none">
            {formatDate(message.createdAt)}
          </div>
          <div className="flex-1 min-w-0">
            {body}
            <Attachments attachments={message.attachments} />
            {reactionChips}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      ref={rowRef}
      {...longPress.handlers}
      onContextMenu={onRowContextMenu}
      className="relative px-2 py-1.5 hover:bg-slate-50 rounded-sm group pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]"
    >
      {actions}
      {picker}
      <div className="flex items-start gap-2">
        <Avatar user={message.author} size={36} />
        <div className="flex-1 min-w-0">
          <QuoteBubble parent={message.parent} onJump={onJumpToParent} />
          <div className="flex items-baseline gap-2">
            <span className="font-bold">{message.author?.displayName}</span>
            <span className="text-xs text-slate-500">{formatDate(message.createdAt)}</span>
          </div>
          {body}
          <Attachments attachments={message.attachments} />
          {reactionChips}
        </div>
      </div>
    </div>
  );
}
