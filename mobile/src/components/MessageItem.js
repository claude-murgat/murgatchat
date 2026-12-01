import { useState } from "react";
import {
  View,
  Text,
  Pressable,
  TextInput,
  Modal,
  StyleSheet,
  Platform,
  ToastAndroid,
} from "react-native";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import Avatar from "./Avatar";
import MessageMarkdown from "./MessageMarkdown";
import EmojiPicker from "./EmojiPicker";
import AttachmentModal from "./AttachmentModal";
import PollCard from "./PollCard";
import { colors } from "../theme";
import { formatTime, reactionLabel, fmtBytes } from "../format";
import { attachmentUrl } from "../api";

function Attachments({ attachments }) {
  // Tapping an attachment opens an in-app preview/download modal instead of
  // bouncing the user out to the browser on the raw server URL.
  const [selected, setSelected] = useState(null);
  if (!attachments?.length) return null;
  return (
    <View style={styles.attachments}>
      {attachments.map((a) => {
        const isImg = a.mimeType?.startsWith("image/");
        if (isImg) {
          return (
            <Pressable key={a.id} onPress={() => setSelected(a)}>
              <Image
                source={{ uri: attachmentUrl(a.id) }}
                style={styles.image}
                contentFit="cover"
              />
            </Pressable>
          );
        }
        return (
          <Pressable key={a.id} style={styles.fileChip} onPress={() => setSelected(a)}>
            <Text style={styles.fileIcon}>📄</Text>
            <Text style={styles.fileName} numberOfLines={1}>
              {a.filename}
            </Text>
            <Text style={styles.fileSize}>{fmtBytes(a.size)}</Text>
          </Pressable>
        );
      })}
      <AttachmentModal
        attachment={selected}
        visible={!!selected}
        onClose={() => setSelected(null)}
      />
    </View>
  );
}

// Inline quote bubble for replies. Tapping it scrolls the timeline to the
// original message.
function QuoteBubble({ parent, onJump }) {
  if (!parent) return null;
  const label = parent.author?.displayName || "?";
  const snippet = (parent.body || "").trim();
  return (
    <Pressable onPress={() => onJump?.(parent.id)} style={styles.quote}>
      <Text style={styles.quoteLabel}>↩ {label}</Text>
      <Text style={styles.quoteSnippet} numberOfLines={1}>
        {snippet || "(pièce jointe)"}
      </Text>
    </Pressable>
  );
}

export default function MessageItem({
  message,
  grouped,
  currentUser,
  onReact,
  onReply,
  onEdit,
  onDelete,
  onJumpToParent,
  // Sondages : admin du salon ou du chat (peut clôturer celui d'un autre), et
  // sondage à jour renvoyé par une action ({ messageId, channelId, poll }).
  canModeratePolls,
  onPollUpdate,
}) {
  const isOwn = message.author?.id === currentUser?.id;
  const [menu, setMenu] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.body || "");
  const [picker, setPicker] = useState(false);
  const [whoReacted, setWhoReacted] = useState(null);

  function openMenu() {
    setConfirmDel(false);
    setMenu(true);
  }

  // Comme « Copier » sur le web : seul moyen de copier le message d'un autre
  // (« Modifier » ne s'offre que sur les siens).
  async function copyText() {
    setMenu(false);
    try {
      await Clipboard.setStringAsync(message.body);
      if (Platform.OS === "android") ToastAndroid.show("Texte copié", ToastAndroid.SHORT);
    } catch {
      if (Platform.OS === "android") ToastAndroid.show("Copie impossible", ToastAndroid.SHORT);
    }
  }

  async function saveEdit() {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === message.body) {
      setEditing(false);
      return;
    }
    const ok = await onEdit(message.id, trimmed);
    if (ok) setEditing(false);
  }

  const Body = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <QuoteBubble parent={message.parent} onJump={onJumpToParent} />
      {!grouped && (
        <View style={styles.headerRow}>
          <Text style={styles.author}>{message.author?.displayName}</Text>
          <Text style={styles.time}>{formatTime(message.createdAt)}</Text>
        </View>
      )}
      {editing ? (
        <View>
          <TextInput
            style={styles.editInput}
            value={draft}
            onChangeText={setDraft}
            multiline
            autoFocus
          />
          <View style={styles.editBtns}>
            <Pressable style={styles.saveBtn} onPress={saveEdit}>
              <Text style={styles.saveBtnText}>Enregistrer</Text>
            </Pressable>
            <Pressable onPress={() => setEditing(false)}>
              <Text style={styles.cancelText}>Annuler</Text>
            </Pressable>
          </View>
        </View>
      ) : message.poll ? (
        // Le corps d'un sondage n'est que son texte de repli : la carte le remplace.
        <PollCard
          message={message}
          currentUser={currentUser}
          canModerate={canModeratePolls}
          onPollUpdate={onPollUpdate}
        />
      ) : (
        !!message.body && (
          <View>
            <MessageMarkdown>{message.body}</MessageMarkdown>
            {message.editedAt && <Text style={styles.edited}>(modifié)</Text>}
          </View>
        )
      )}
      <Attachments attachments={message.attachments} />

      {message.reactions?.length > 0 && (
        <View style={styles.chips}>
          {message.reactions.map((r) => {
            const mine = r.users?.some((u) => u.id === currentUser?.id);
            return (
              <Pressable
                key={r.emoji}
                onPress={() => onReact?.(message.id, r.emoji)}
                onLongPress={() => setWhoReacted(reactionLabel(r.users))}
                style={[styles.chip, mine && styles.chipMine]}
              >
                <Text style={styles.chipEmoji}>{r.emoji}</Text>
                <Text style={[styles.chipCount, mine && styles.chipCountMine]}>{r.count}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {whoReacted && (
        <Pressable onPress={() => setWhoReacted(null)}>
          <Text style={styles.whoReacted}>{whoReacted}</Text>
        </Pressable>
      )}
    </View>
  );

  return (
    <Pressable
      onLongPress={openMenu}
      delayLongPress={250}
      style={[styles.row, grouped && styles.rowGrouped]}
    >
      {grouped ? (
        <View style={styles.gutter} />
      ) : (
        <View style={{ marginRight: 10 }}>
          <Avatar user={message.author} size={36} />
        </View>
      )}
      {Body}

      {!editing && (
        <Pressable style={styles.kebab} onPress={openMenu} hitSlop={8}>
          <Text style={styles.kebabText}>⋯</Text>
        </Pressable>
      )}

      {/* Action menu */}
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable style={styles.backdrop} onPress={() => setMenu(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            {!confirmDel ? (
              <>
                <MenuItem
                  label="😀  Réagir"
                  onPress={() => {
                    setMenu(false);
                    setPicker(true);
                  }}
                />
                {onReply && (
                  <MenuItem
                    label="↩  Répondre"
                    onPress={() => {
                      setMenu(false);
                      onReply(message);
                    }}
                  />
                )}
                {!!message.body && <MenuItem label="📋  Copier le texte" onPress={copyText} />}
                {/* Un sondage ne se modifie pas (poll_not_editable) : les votes portent sur lui. */}
                {isOwn && !message.poll && (
                  <MenuItem
                    label="✏️  Modifier"
                    onPress={() => {
                      setMenu(false);
                      setDraft(message.body || "");
                      setEditing(true);
                    }}
                  />
                )}
                {isOwn && (
                  <MenuItem label="🗑️  Supprimer" danger onPress={() => setConfirmDel(true)} />
                )}
              </>
            ) : (
              <View style={{ padding: 8 }}>
                <Text style={styles.confirmText}>Supprimer ce message ?</Text>
                <View style={styles.confirmBtns}>
                  <Pressable
                    style={styles.delBtn}
                    onPress={() => {
                      setMenu(false);
                      onDelete(message);
                    }}
                  >
                    <Text style={styles.delBtnText}>Supprimer</Text>
                  </Pressable>
                  <Pressable onPress={() => setConfirmDel(false)}>
                    <Text style={styles.cancelText}>Annuler</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <EmojiPicker
        visible={picker}
        onSelect={(emoji) => onReact?.(message.id, emoji)}
        onClose={() => setPicker(false)}
      />
    </Pressable>
  );
}

function MenuItem({ label, onPress, danger }) {
  return (
    <Pressable style={styles.menuItem} onPress={onPress}>
      <Text style={[styles.menuItemText, danger && { color: colors.red }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", paddingHorizontal: 12, paddingVertical: 6 },
  rowGrouped: { paddingVertical: 1 },
  kebab: { position: "absolute", right: 8, top: 4, paddingHorizontal: 6, paddingVertical: 2 },
  kebabText: { color: colors.textMuted, fontSize: 18, fontWeight: "700" },
  gutter: { width: 46 },
  headerRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  author: { fontWeight: "700", color: colors.text },
  time: { color: colors.textMuted, fontSize: 11 },
  body: { color: colors.text, marginTop: 1, lineHeight: 20 },
  edited: { color: colors.textMuted, fontSize: 11 },
  attachments: { marginTop: 4, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  image: { width: 180, height: 140, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  fileChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#F1F1F1",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    maxWidth: 240,
  },
  fileIcon: { fontSize: 16 },
  fileName: { flex: 1, color: colors.text, fontSize: 13 },
  fileSize: { color: colors.textMuted, fontSize: 11 },
  quote: {
    borderLeftWidth: 2,
    borderLeftColor: colors.aubergine,
    paddingLeft: 8,
    marginBottom: 4,
  },
  quoteLabel: { color: colors.aubergine, fontWeight: "700", fontSize: 11 },
  quoteSnippet: { color: colors.textMuted, fontSize: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#FAFAFA",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  chipMine: { borderColor: colors.aubergine, backgroundColor: "#3F0E4015" },
  chipEmoji: { fontSize: 13 },
  chipCount: { fontSize: 12, color: colors.textMuted },
  chipCountMine: { color: colors.aubergine, fontWeight: "700" },
  whoReacted: { fontSize: 11, color: colors.textMuted, marginTop: 3, fontStyle: "italic" },
  editInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    color: colors.text,
    marginTop: 2,
  },
  editBtns: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 6 },
  saveBtn: { backgroundColor: colors.green, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
  saveBtnText: { color: colors.white, fontWeight: "600", fontSize: 13 },
  cancelText: { color: colors.textMuted, fontSize: 13 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 8, paddingBottom: 24 },
  menuItem: { paddingVertical: 14, paddingHorizontal: 12 },
  menuItemText: { fontSize: 16, color: colors.text },
  confirmText: { fontSize: 16, color: colors.text, paddingVertical: 8, paddingHorizontal: 4 },
  confirmBtns: { flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 4, paddingTop: 8 },
  delBtn: { backgroundColor: colors.red, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 6 },
  delBtnText: { color: colors.white, fontWeight: "700" },
});
