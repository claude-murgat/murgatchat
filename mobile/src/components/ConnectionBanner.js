import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Text, ActivityIndicator, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useChat } from "../ChatContext";
import { colors } from "../theme";

// Délai avant d'annoncer une coupure : une micro-coupure (changement d'antenne,
// passage Wi-Fi → 4G) se rétablit seule sans faire clignoter de bandeau.
const SHOW_AFTER_MS = 1500;
// Durée du « Connexion rétablie » avant que le bandeau ne se replie.
const RESTORED_MS = 1800;
const HEIGHT = 30;

// Bandeau d'état de la liaison temps réel, dans le flux sous les écrans (comme
// UpdateBanner) : « Connexion… » pendant une coupure, puis « Connexion
// rétablie » quelques instants. Les messages envoyés pendant la coupure restent
// en attente dans le fil (« Envoi… ») et partent à la reconnexion.
export default function ConnectionBanner() {
  const { user, connection } = useChat();
  const [mode, setMode] = useState(null); // null | "down" | "restored"
  const everConnected = useRef(false);
  const shownDown = useRef(false);
  const height = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!user) {
      everConnected.current = false;
      shownDown.current = false;
      setMode(null);
      return undefined;
    }
    if (connection === "connected") {
      everConnected.current = true;
      if (!shownDown.current) {
        setMode(null);
        return undefined;
      }
      shownDown.current = false;
      setMode("restored");
      const t = setTimeout(() => setMode(null), RESTORED_MS);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => {
      shownDown.current = true;
      setMode("down");
    }, SHOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [user, connection]);

  useEffect(() => {
    Animated.timing(height, {
      toValue: mode ? HEIGHT : 0,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [mode, height]);

  // Le dernier contenu reste affiché pendant le repli.
  const last = useRef("down");
  if (mode) last.current = mode;
  const restored = last.current === "restored";

  return (
    <Animated.View
      style={[styles.wrap, { height }, restored ? styles.ok : styles.down]}
      accessibilityLiveRegion="polite"
      pointerEvents="none"
    >
      <View style={styles.row}>
        {restored ? (
          <Ionicons name="checkmark-circle" size={15} color={colors.white} />
        ) : (
          <ActivityIndicator size="small" color={colors.white} />
        )}
        <Text style={styles.text} numberOfLines={1}>
          {restored
            ? "Connexion rétablie"
            : everConnected.current
              ? "Connexion perdue · reconnexion…"
              : "Connexion au serveur…"}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: "hidden", justifyContent: "center" },
  down: { backgroundColor: colors.aubergineDark },
  ok: { backgroundColor: colors.green },
  row: {
    height: HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  text: { color: colors.white, fontSize: 12.5, fontWeight: "600" },
});
