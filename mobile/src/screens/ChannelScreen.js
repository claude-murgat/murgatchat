import { useEffect, useRef, useState, useCallback, useLayoutEffect, useMemo } from "react";
import {
  View,
  Text,
  FlatList,
  Pressable,
  Modal,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  AppState,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { api } from "../api";
import { useChat } from "../ChatContext";
import MessageItem from "../components/MessageItem";
import Composer from "../components/Composer";
import PresenceDot from "../components/PresenceDot";
import {
  MessagesSkeleton,
  ErrorState,
  EmptyState,
  FadeIn,
  UpdatingPill,
} from "../components/Feedback";
import { colors } from "../theme";
import { dayLabel, typingLabel } from "../format";
import { canPollIn } from "../polls";
import { getCachedMessages, setCachedMessages } from "../messageCache";
import { shortToast } from "../notify";

// Délai au-delà duquel un envoi sans réponse du serveur passe en « Non envoyé »
// (avec « Réessayer »). Le paquet encore en attente d'une reconnexion est alors
// retiré de la file de socket.io : il ne partira pas en double plus tard.
const SEND_TIMEOUT_MS = 20000;

// Un message local (en cours d'envoi, ou non envoyé) et le message du serveur
// qui lui correspond : même texte, même nombre de pièces jointes.
function sameContent(local, msg) {
  return (
    (local.body || "") === (msg.body || "") &&
    (local.pendingAttachments || 0) === (msg.attachments?.length || 0)
  );
}

// Insère un message du serveur avant les messages locaux (qui restent en bas
// du fil), ou remplace le message local qu'il confirme.
function insertServerMessage(prev, msg, userId) {
  if (prev.some((m) => m.id === msg.id)) return prev;
  if (userId && msg.author?.id === userId) {
    const i = prev.findIndex((m) => m.local && sameContent(m, msg));
    if (i !== -1) {
      const next = [...prev];
      next[i] = msg;
      return next;
    }
  }
  const firstLocal = prev.findIndex((m) => m.local);
  if (firstLocal === -1) return [...prev, msg];
  return [...prev.slice(0, firstLocal), msg, ...prev.slice(firstLocal)];
}

export default function ChannelScreen({ route, navigation }) {
  const { channelId } = route.params;
  const { user, socket, channels, onlineUserIds, setActiveChannel, markRead, syncTick } = useChat();
  const channel = channels.find((c) => c.id === channelId);

  // Rouvrir une conversation déjà vue l'affiche tout de suite (cache mémoire),
  // puis la met à jour ; sinon, squelette de chargement jusqu'à la réponse — et
  // non plus « Premier message… » affiché pendant le chargement.
  const [messages, setMessages] = useState(() => getCachedMessages(channelId) || []);
  const [status, setStatus] = useState(() => (getCachedMessages(channelId) ? "ready" : "loading"));
  const [refreshing, setRefreshing] = useState(() => !!getCachedMessages(channelId));
  const [retrying, setRetrying] = useState(false);
  const mounted = useRef(true);
  const loadSeq = useRef(0);
  const localSeq = useRef(0);
  const [typingUserIds, setTypingUserIds] = useState([]);
  const [scheduled, setScheduled] = useState([]);
  const [showScheduled, setShowScheduled] = useState(false);
  // Discord-style: tap "Répondre" sets the quoted target; the next send carries
  // `parentId` and clears it. No more push to a Thread screen.
  const [replyingTo, setReplyingTo] = useState(null);
  const listRef = useRef(null);
  const messageIndexRef = useRef({}); // id → index, for FlatList.scrollToIndex
  // Liste inversée (fil de discussion classique en React Native) : l'offset 0
  // est le bas, la conversation s'ouvre donc d'office sur les messages récents.
  // Avant, elle se chargeait par le haut puis un `scrollToEnd` tentait de
  // descendre avant que la FlatList (virtualisée, 10 messages rendus d'abord)
  // ait mesuré son contenu : il s'arrêtait en haut ou au milieu. Les données
  // vont donc du plus récent au plus ancien.
  const newestFirst = useMemo(() => [...messages].reverse(), [messages]);
  const typingTimers = useRef({});
  const lastTypingSent = useRef(0);

  // Tap a quote bubble → scroll to the original message in the timeline.
  // FlatList needs a numeric index, so we keep a fresh map alongside `messages`.
  useEffect(() => {
    const next = {};
    newestFirst.forEach((m, i) => {
      next[m.id] = i;
    });
    messageIndexRef.current = next;
  }, [newestFirst]);

  function jumpToMessage(id) {
    const idx = messageIndexRef.current[id];
    if (idx == null) return;
    try {
      listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
    } catch {
      /* index briefly stale during a re-render — ignore */
    }
  }

  // Mark active + read while focused.
  useFocusEffect(
    useCallback(() => {
      setActiveChannel(channelId);
      markRead(channelId);
      return () => setActiveChannel(null);
    }, [channelId, setActiveChannel, markRead])
  );

  // If the channel disappears (left/removed), go back.
  useEffect(() => {
    if (channels.length && !channel) navigation.goBack();
  }, [channel, channels.length, navigation]);

  const dmOther = channel?.isDirect
    ? channel.members.find((m) => m.id !== user?.id) || channel.members[0]
    : null;
  const isGroup = channel?.isDirect && channel.members.length > 2;
  // Sondages : salons seulement ; un admin du salon ou du chat clôture ceux des autres.
  const pollsAllowed = canPollIn(channel);
  // Conversation d'une petite app (factures…) : elle écrit, on lit. Elle ne lit
  // pas les réponses, alors ni saisie, ni réponse, ni réaction — le serveur les
  // refuse de toute façon (read_only). On agit en ouvrant le lien du message.
  const readOnly = channel?.kind === "app";
  const canModeratePolls = !!user?.isAdmin || !!channel?.adminIds?.includes(user?.id);
  const title = channel?.isDirect ? channel.displayName : `# ${channel?.name || ""}`;

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <View>
          <Text style={styles.hTitle} numberOfLines={1}>
            {title}
          </Text>
          {channel?.isDirect ? (
            isGroup ? (
              <Text style={styles.hSub}>Groupe · {channel.members.length} personnes</Text>
            ) : (
              <View style={styles.hSubRow}>
                <PresenceDot online={onlineUserIds?.has(dmOther?.id)} size={8} />
                <Text style={styles.hSub}>
                  {onlineUserIds?.has(dmOther?.id) ? "En ligne" : "Hors ligne"}
                </Text>
              </View>
            )
          ) : (
            <Pressable onPress={() => navigation.navigate("Members", { channelId })}>
              <Text style={styles.hSubLink}>
                {channel?.members.length} membre{channel?.members.length > 1 ? "s" : ""}
              </Text>
            </Pressable>
          )}
        </View>
      ),
      headerRight: () => (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingRight: 4 }}>
          <Pressable onPress={() => setShowScheduled(true)}>
            <Text style={styles.hAction}>⏰ {scheduled.length}</Text>
          </Pressable>
          {channel && !channel.isDirect && (
            <Pressable onPress={() => navigation.navigate("AddMembers", { channelId })}>
              <Text style={styles.hAction}>+ Membres</Text>
            </Pressable>
          )}
        </View>
      ),
    });
  }, [navigation, title, channel, isGroup, dmOther, onlineUserIds, scheduled.length, channelId]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Charge (ou recharge) le fil. Les messages locaux (en cours d'envoi, non
  // envoyés) restent en bas, sauf ceux que le serveur a déjà reçus. Un échec ne
  // remplace pas un fil déjà affiché par l'écran d'erreur.
  const loadMessages = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const res = await api.messages(channelId);
      if (!mounted.current || seq !== loadSeq.current) return false;
      setMessages((prev) => {
        const locals = prev.filter(
          (m) =>
            m.local &&
            !res.messages.some((r) => r.author?.id === user?.id && sameContent(m, r))
        );
        return [...res.messages, ...locals];
      });
      setStatus("ready");
      return true;
    } catch {
      if (!mounted.current || seq !== loadSeq.current) return false;
      setStatus((s) => (s === "ready" ? s : "error"));
      return false;
    } finally {
      if (mounted.current && seq === loadSeq.current) setRefreshing(false);
    }
  }, [channelId, user?.id]);

  // Au montage, puis à chaque reconnexion (`syncTick`) : ce qui a été dit
  // pendant une coupure n'est pas rejoué par le serveur.
  useEffect(() => {
    if (syncTick > 0) setRefreshing(true);
    loadMessages();
  }, [loadMessages, syncTick]);

  async function retryLoad() {
    setRetrying(true);
    await loadMessages();
    if (mounted.current) setRetrying(false);
  }

  // Le fil affiché sert de point de départ à la prochaine ouverture.
  useEffect(() => {
    if (status === "ready") setCachedMessages(channelId, messages.filter((m) => !m.local));
  }, [channelId, messages, status]);

  // Scheduled list + room join + read receipt.
  useEffect(() => {
    let cancelled = false;
    setTypingUserIds([]);
    api
      .scheduled(channelId)
      .then((res) => !cancelled && setScheduled(res.scheduled))
      .catch(() => {});
    socket?.emit("channel:join", channelId);
    // Only mark read when the app is actually in the foreground (not merely
    // because this screen is mounted) — a backgrounded app must not clear unread
    // on the user's other devices.
    if (AppState.currentState === "active") socket?.emit("channel:read", { channelId });
    return () => {
      cancelled = true;
    };
  }, [channelId, socket]);

  // Returning the app to the foreground with this channel open marks it read
  // (covers messages received while it was backgrounded).
  useEffect(() => {
    if (!socket) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") socket.emit("channel:read", { channelId });
    });
    return () => sub.remove();
  }, [socket, channelId]);

  // Message-level realtime.
  useEffect(() => {
    if (!socket) return;
    function onNew(msg) {
      // Discord-style: replies arrive on `message:new` too (parent quote
      // carried inline in `msg.parent`), so a single handler covers both.
      if (msg.channelId !== channelId) return;
      setMessages((prev) => insertServerMessage(prev, msg, user?.id));
      if (AppState.currentState === "active") socket.emit("channel:read", { channelId });
    }
    function onUpdated(msg) {
      if (msg.channelId !== channelId) return;
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
    }
    function onDeleted({ id, channelId: cid }) {
      if (cid !== channelId) return;
      setMessages((prev) => prev.filter((m) => m.id !== id));
      setReplyingTo((curr) => (curr?.id === id ? null : curr));
    }
    function onReaction({ messageId, reactions }) {
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions } : m)));
    }
    function onPoll(update) {
      if (update?.channelId === channelId) applyPoll(update);
    }
    function onTyping({ channelId: cid, userId }) {
      if (cid !== channelId || userId === user?.id) return;
      setTypingUserIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
      clearTimeout(typingTimers.current[userId]);
      typingTimers.current[userId] = setTimeout(() => {
        setTypingUserIds((prev) => prev.filter((id) => id !== userId));
        delete typingTimers.current[userId];
      }, 4000);
    }
    socket.on("message:new", onNew);
    socket.on("message:updated", onUpdated);
    socket.on("message:deleted", onDeleted);
    socket.on("reaction:update", onReaction);
    socket.on("poll:update", onPoll);
    socket.on("typing:update", onTyping);
    return () => {
      socket.off("message:new", onNew);
      socket.off("message:updated", onUpdated);
      socket.off("message:deleted", onDeleted);
      socket.off("reaction:update", onReaction);
      socket.off("poll:update", onPoll);
      socket.off("typing:update", onTyping);
      Object.values(typingTimers.current).forEach(clearTimeout);
      typingTimers.current = {};
    };
  }, [socket, channelId, user?.id]);

  // Un nouveau message (reçu ou envoyé) ramène en bas, comme avant ; pas une
  // suppression ou une modification plus haut dans le fil.
  const newestId = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (newestId) listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [newestId]);

  // Envoi : le message s'affiche aussitôt en bas du fil (« Envoi… »), puis est
  // remplacé par celui du serveur, ou passe en « Non envoyé » avec « Réessayer ».
  // Pendant une coupure, socket.io le garde en file et l'envoie à la reconnexion.
  function send(payload) {
    // Liaison pas encore établie (juste après la connexion au compte) : le
    // composer garde le texte au lieu de le perdre.
    if (!socket) {
      shortToast("Connexion en cours, réessayez dans un instant");
      return false;
    }
    const parent = replyingTo;
    const parentId = parent?.id || null;
    setReplyingTo(null);
    if (payload.scheduledAt) {
      socket
        .timeout(SEND_TIMEOUT_MS)
        .emit("message:send", { channelId, parentId, ...payload }, (err, resp) => {
          if (!err && resp?.scheduled) {
            if (mounted.current) setScheduled((prev) => [...prev, resp.scheduled]);
            shortToast("Message planifié");
          } else {
            shortToast("Planification impossible, réessayez");
          }
        });
      return;
    }
    const local = {
      id: `local-${Date.now()}-${++localSeq.current}`,
      local: "pending",
      channelId,
      body: payload.body || "",
      author: user,
      createdAt: new Date().toISOString(),
      reactions: [],
      attachments: [],
      pendingAttachments: payload.attachmentIds?.length || 0,
      parent: parent ? { id: parent.id, body: parent.body, author: parent.author } : null,
      payload: { channelId, parentId, ...payload },
    };
    setMessages((prev) => [...prev, local]);
    emitLocal(local);
  }

  function emitLocal(local) {
    socket.timeout(SEND_TIMEOUT_MS).emit("message:send", local.payload, (err, resp) => {
      if (!mounted.current) return;
      if (!err && resp?.ok && resp.message) {
        const real = resp.message;
        setMessages((prev) =>
          prev.some((m) => m.id === real.id)
            ? prev.filter((m) => m.id !== local.id)
            : prev.map((m) => (m.id === local.id ? real : m))
        );
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === local.id ? { ...m, local: "failed" } : m))
        );
      }
    });
  }

  function retryLocal(local) {
    if (!socket) return;
    setMessages((prev) => prev.map((m) => (m.id === local.id ? { ...m, local: "pending" } : m)));
    emitLocal(local);
  }

  function discardLocal(local) {
    setMessages((prev) => prev.filter((m) => m.id !== local.id));
  }

  function notifyTyping() {
    const now = Date.now();
    if (now - lastTypingSent.current < 2000) return;
    lastTypingSent.current = now;
    socket?.emit("typing", { channelId });
  }

  async function editMessage(id, body) {
    try {
      const res = await api.editMessage(id, body);
      setMessages((prev) => prev.map((m) => (m.id === id ? res.message : m)));
      return true;
    } catch {
      shortToast("Modification impossible, réessayez");
      return false;
    }
  }
  async function deleteMessage(message) {
    try {
      await api.deleteMessage(message.id);
      setMessages((prev) => prev.filter((m) => m.id !== message.id));
    } catch {
      shortToast("Suppression impossible, réessayez");
    }
  }
  async function react(messageId, emoji) {
    try {
      await api.react(messageId, emoji);
    } catch {
      shortToast("Réaction non envoyée");
    }
  }
  // Sondage à jour, qu'il vienne de `poll:update` ou de la réponse HTTP d'un vote,
  // d'un ajout de réponse ou d'une clôture (même forme { messageId, poll }).
  function applyPoll({ messageId, poll }) {
    if (!messageId || !poll) return;
    // Un état plus ancien que celui affiché (réponse HTTP doublée par le
    // `poll:update` d'un vote suivant) est ignoré.
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && !((m.poll?.version ?? -1) > (poll.version ?? 0)) ? { ...m, poll } : m
      )
    );
  }
  // Sondage publié : il arrive aussi par `message:new`, d'où le dédoublonnage.
  function addPublishedMessage(msg) {
    if (!msg || msg.channelId !== channelId) return;
    setMessages((prev) => insertServerMessage(prev, msg, null));
  }
  async function cancelScheduled(id) {
    try {
      await api.deleteScheduled(id);
      setScheduled((prev) => prev.filter((m) => m.id !== id));
    } catch {
      shortToast("Annulation impossible, réessayez");
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
    >
      {status === "loading" ? (
        <MessagesSkeleton />
      ) : status === "error" ? (
        <ErrorState
          title="Messages indisponibles"
          message="La conversation n'a pas pu être chargée. Vérifiez votre connexion, puis réessayez."
          onRetry={retryLoad}
          busy={retrying}
        />
      ) : messages.length === 0 ? (
        <EmptyState
          icon={channel?.isDirect ? "chatbubble-ellipses-outline" : "chatbubbles-outline"}
          title="Aucun message pour l'instant"
          hint="Écrivez le premier message ci-dessous."
        />
      ) : (
        <FadeIn style={{ flex: 1 }} offset={0}>
          <FlatList
            ref={listRef}
            inverted
            data={newestFirst}
            keyExtractor={(m) => m.id}
            contentContainerStyle={{ paddingVertical: 8 }}
            renderItem={({ item, index }) => {
              // Le message précédent dans le temps est le suivant dans la liste. Le
              // séparateur de jour se décide par rapport à lui, et non plus par une
              // variable partagée entre les appels de renderItem, dont l'ordre ne
              // suit pas celui du fil (cellules rendues par lots, ou seules).
              const prev = newestFirst[index + 1];
              const day = dayLabel(item.createdAt);
              const showDay = !prev || dayLabel(prev.createdAt) !== day;
              const grouped =
                prev &&
                !showDay &&
                prev.author?.id === item.author?.id &&
                new Date(item.createdAt) - new Date(prev.createdAt) < 5 * 60_000;
              return (
                <View>
                  {showDay && (
                    <View style={styles.dayRow}>
                      <View style={styles.dayLine} />
                      <Text style={styles.dayText}>{day}</Text>
                      <View style={styles.dayLine} />
                    </View>
                  )}
                  <MessageItem
                    message={item}
                    grouped={grouped}
                    currentUser={user}
                    onReact={readOnly ? undefined : react}
                    onReply={readOnly ? undefined : (m) => setReplyingTo(m)}
                    onEdit={editMessage}
                    onDelete={deleteMessage}
                    onJumpToParent={jumpToMessage}
                    canModeratePolls={canModeratePolls}
                    onPollUpdate={applyPoll}
                    onRetrySend={retryLocal}
                    onDiscardSend={discardLocal}
                  />
                </View>
              );
            }}
          />
        </FadeIn>
      )}

      {refreshing && status === "ready" && <UpdatingPill />}

      {typingUserIds.length > 0 && (
        <Text style={styles.typing}>{typingLabel(typingUserIds, channel, user)}</Text>
      )}

      {replyingTo && (
        <View style={styles.replyBanner}>
          <Text style={styles.replyBannerLabel}>
            ↩ Réponse à {replyingTo.author?.displayName || "?"}
          </Text>
          <Text style={styles.replyBannerSnippet} numberOfLines={1}>
            {(replyingTo.body || "").trim() || "(pièce jointe)"}
          </Text>
          <Pressable onPress={() => setReplyingTo(null)} hitSlop={8}>
            <Text style={styles.replyBannerClose}>✕</Text>
          </Pressable>
        </View>
      )}

      {readOnly ? (
        <Text style={styles.readOnly}>
          {title || "Cette app"} ne lit pas les réponses : pour agir, ouvrez le lien du message.
        </Text>
      ) : (
        <Composer
          onSend={send}
          onTyping={notifyTyping}
          placeholder={channel?.isDirect ? `Message à ${title}` : `Message dans ${title}`}
          pollChannelId={pollsAllowed ? channelId : null}
          onPollCreated={addPublishedMessage}
        />
      )}

      <Modal visible={showScheduled} transparent animationType="fade" onRequestClose={() => setShowScheduled(false)}>
        <Pressable style={styles.backdrop} onPress={() => setShowScheduled(false)}>
          <FadeIn offset={60} duration={240}>
            <Pressable style={styles.schedSheet} onPress={() => {}}>
              <Text style={styles.schedTitle}>Messages planifiés</Text>
              {scheduled.length === 0 ? (
                <Text style={styles.empty}>Aucun message planifié</Text>
              ) : (
                scheduled.map((m) => (
                  <View key={m.id} style={styles.schedRow}>
                    <Text style={styles.schedWhen}>
                      {new Date(m.scheduledAt).toLocaleString()}
                    </Text>
                    <Text style={styles.schedBody} numberOfLines={1}>
                      {m.body}
                    </Text>
                    <Pressable onPress={() => cancelScheduled(m.id)}>
                      <Text style={styles.schedCancel}>Annuler</Text>
                    </Pressable>
                  </View>
                ))
              )}
              <Pressable style={styles.closeBtn} onPress={() => setShowScheduled(false)}>
                <Text style={styles.closeBtnText}>Fermer</Text>
              </Pressable>
            </Pressable>
          </FadeIn>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  hTitle: { color: colors.white, fontWeight: "700", fontSize: 16, maxWidth: 220 },
  hSub: { color: colors.aubergineMuted, fontSize: 12 },
  hSubLink: { color: colors.aubergineMuted, fontSize: 12, textDecorationLine: "underline" },
  hSubRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  hAction: { color: colors.white, fontSize: 13, fontWeight: "600" },
  dayRow: { flexDirection: "row", alignItems: "center", marginVertical: 10, paddingHorizontal: 12 },
  dayLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dayText: { paddingHorizontal: 10, color: colors.textMuted, fontSize: 12 },
  empty: { textAlign: "center", color: colors.textMuted, padding: 24 },
  typing: { paddingHorizontal: 14, paddingVertical: 2, fontStyle: "italic", color: colors.textMuted, fontSize: 12 },
  readOnly: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
  },
  replyBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.aubergineLight + "20",
    borderTopWidth: 1,
    borderTopColor: colors.aubergineLight + "60",
  },
  replyBannerLabel: { color: colors.aubergine, fontWeight: "700", fontSize: 12 },
  replyBannerSnippet: { flex: 1, color: colors.textMuted, fontSize: 12 },
  replyBannerClose: { color: colors.textMuted, fontSize: 16, paddingHorizontal: 4 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end" },
  schedSheet: { backgroundColor: colors.white, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, paddingBottom: 28 },
  schedTitle: { fontSize: 17, fontWeight: "700", color: colors.text, marginBottom: 10 },
  schedRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  schedWhen: { fontSize: 12, color: colors.text, fontWeight: "600" },
  schedBody: { flex: 1, color: colors.textMuted, fontSize: 13 },
  schedCancel: { color: colors.red, fontWeight: "600", fontSize: 13 },
  closeBtn: { marginTop: 16, alignSelf: "center" },
  closeBtnText: { color: colors.aubergine, fontWeight: "600", fontSize: 15 },
});
