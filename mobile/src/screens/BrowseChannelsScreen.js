import { useEffect, useState } from "react";
import { View, Text, TextInput, ScrollView, Pressable, ActivityIndicator, StyleSheet } from "react-native";
import { api } from "../api";
import { useChat } from "../ChatContext";
import { LoadingState, ErrorState, FadeIn } from "../components/Feedback";
import { useRemote } from "../useRemote";
import { shortToast } from "../notify";
import { colors } from "../theme";

export default function BrowseChannelsScreen({ navigation }) {
  const { upsertChannel } = useChat();
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    navigation.setOptions({ title: "Parcourir les salons" });
  }, [navigation]);

  const list = useRemote(() => api.publicChannels(q).then((res) => res.channels), [q]);
  const channels = list.data || [];

  async function join(c) {
    setBusyId(c.id);
    try {
      const res = await api.joinChannel(c.id);
      upsertChannel(res.channel);
      navigation.replace("Channel", { channelId: res.channel.id });
    } catch {
      setBusyId(null);
      shortToast("Impossible de rejoindre ce salon, réessayez");
    }
  }

  return (
    <View style={styles.container}>
      <TextInput style={styles.search} placeholder="Rechercher un salon public…" value={q} onChangeText={setQ} autoCapitalize="none" />
      {list.status === "loading" ? (
        <LoadingState label="Chargement des salons…" />
      ) : list.status === "error" ? (
        <ErrorState title="Salons indisponibles" onRetry={list.retry} />
      ) : (
        <FadeIn style={{ flex: 1 }} offset={0}>
          <ScrollView>
            {channels.map((c) => (
              <View key={c.id} style={styles.row}>
                <Text style={styles.hash}>#</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{c.name}</Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {c.members.length} membre{c.members.length > 1 ? "s" : ""}
                    {c.description ? ` · ${c.description}` : ""}
                  </Text>
                </View>
                <Pressable
                  style={({ pressed }) => [styles.joinBtn, (pressed || busyId === c.id) && styles.joinBusy]}
                  disabled={!!busyId}
                  onPress={() => join(c)}
                >
                  {busyId === c.id ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <Text style={styles.joinText}>Rejoindre</Text>
                  )}
                </Pressable>
              </View>
            ))}
            {channels.length === 0 && <Text style={styles.empty}>Aucun salon public à rejoindre.</Text>}
          </ScrollView>
        </FadeIn>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  search: { margin: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, color: colors.text },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 10, gap: 10 },
  hash: { color: colors.textMuted, fontSize: 18 },
  name: { fontWeight: "600", color: colors.text },
  meta: { color: colors.textMuted, fontSize: 12 },
  joinBtn: { backgroundColor: colors.aubergine, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  joinText: { color: colors.white, fontWeight: "600", fontSize: 13 },
  joinBusy: { opacity: 0.75 },
  empty: { textAlign: "center", color: colors.textMuted, padding: 24 },
});
