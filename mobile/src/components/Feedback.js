import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator, Animated, Easing, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors } from "../theme";

// Briques d'état partagées par les écrans : chargement, erreur, vide, et une
// apparition en fondu. Sur une connexion lente, un écran ne doit jamais
// afficher « vide » tant qu'il ne sait pas encore ce qu'il contient.

// Fondu (et léger glissement) à l'apparition, pour que le contenu chargé
// n'arrive pas d'un coup.
export function FadeIn({ children, style, duration = 220, offset = 6 }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, {
      toValue: 1,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [v, duration]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] });
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

// Pulsation douce des squelettes de chargement.
function usePulse() {
  const v = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0.45, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return v;
}

// Montré seulement après un court délai : sur un bon réseau, le contenu arrive
// avant et rien ne clignote.
function useDelayed(ms) {
  const [shown, setShown] = useState(ms <= 0);
  useEffect(() => {
    if (ms <= 0) return undefined;
    const t = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return shown;
}

const BUBBLE_WIDTHS = [
  ["55%", "80%"],
  ["40%"],
  ["70%", "35%"],
  ["60%"],
  ["45%", "75%"],
  ["30%"],
];

// Squelette d'un fil de messages (avatar + lignes), en bas de l'écran comme le
// vrai fil qui s'ouvre sur les messages récents.
export function MessagesSkeleton({ delay = 150 }) {
  const opacity = usePulse();
  const shown = useDelayed(delay);
  return (
    <View
      style={styles.skeletonWrap}
      accessibilityLabel="Chargement des messages"
      accessibilityRole="progressbar"
    >
      {shown && (
        <FadeIn>
          <Animated.View style={{ opacity }}>
            {BUBBLE_WIDTHS.map((lines, i) => (
              <View key={i} style={styles.skelRow}>
                <View style={styles.skelAvatar} />
                <View style={{ flex: 1, gap: 6 }}>
                  <View style={[styles.skelLine, styles.skelName]} />
                  {lines.map((w, j) => (
                    <View key={j} style={[styles.skelLine, { width: w }]} />
                  ))}
                </View>
              </View>
            ))}
          </Animated.View>
          <Text style={styles.skelLabel}>Chargement des messages…</Text>
        </FadeIn>
      )}
    </View>
  );
}

// Squelette de la liste des conversations (accueil).
export function RowsSkeleton({ count = 7, delay = 150 }) {
  const opacity = usePulse();
  const shown = useDelayed(delay);
  if (!shown) return <View style={{ flex: 1 }} />;
  return (
    <FadeIn style={{ flex: 1 }}>
      <Animated.View style={{ opacity }} accessibilityLabel="Chargement des conversations">
        {Array.from({ length: count }, (_, i) => (
          <View key={i} style={styles.rowSkel}>
            <View style={styles.rowSkelIcon} />
            <View style={{ flex: 1, gap: 7 }}>
              <View style={[styles.skelLine, { width: `${45 + ((i * 17) % 35)}%` }]} />
              <View style={[styles.skelLine, styles.skelThin, { width: `${60 + ((i * 11) % 30)}%` }]} />
            </View>
          </View>
        ))}
      </Animated.View>
    </FadeIn>
  );
}

// Petit chargement centré (listes secondaires, recherche).
export function LoadingState({ label = "Chargement…", delay = 150, style }) {
  const shown = useDelayed(delay);
  if (!shown) return <View style={[styles.center, style]} />;
  return (
    <FadeIn style={[styles.center, style]}>
      <ActivityIndicator color={colors.aubergine} />
      <Text style={styles.muted}>{label}</Text>
    </FadeIn>
  );
}

// Erreur de chargement avec « Réessayer ». `busy` : nouvelle tentative en cours.
export function ErrorState({
  title = "Chargement impossible",
  message = "Vérifiez votre connexion, puis réessayez.",
  onRetry,
  busy = false,
  style,
}) {
  return (
    <FadeIn style={[styles.center, style]}>
      <Ionicons name="cloud-offline-outline" size={40} color={colors.textMuted} />
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.hint}>{message}</Text>
      {onRetry && (
        <Pressable
          onPress={onRetry}
          disabled={busy}
          style={({ pressed }) => [styles.retry, (pressed || busy) && styles.retryPressed]}
          android_ripple={{ color: "rgba(255,255,255,0.25)" }}
          accessibilityRole="button"
        >
          {busy ? (
            <ActivityIndicator color={colors.white} size="small" />
          ) : (
            <Ionicons name="refresh" size={16} color={colors.white} />
          )}
          <Text style={styles.retryText}>Réessayer</Text>
        </Pressable>
      )}
    </FadeIn>
  );
}

// « Mise à jour… » flottant en haut d'une liste déjà affichée pendant qu'elle
// se recharge. Retardé : une mise à jour rapide ne fait rien clignoter.
export function UpdatingPill({ delay = 400 }) {
  const shown = useDelayed(delay);
  if (!shown) return null;
  return (
    <View style={styles.pillWrap} pointerEvents="none">
      <FadeIn style={styles.pill}>
        <ActivityIndicator size="small" color={colors.aubergine} />
        <Text style={styles.pillText}>Mise à jour…</Text>
      </FadeIn>
    </View>
  );
}

// État vide illustré.
export function EmptyState({ icon = "chatbubbles-outline", title, hint, style }) {
  return (
    <FadeIn style={[styles.center, style]}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={30} color={colors.aubergine} />
      </View>
      <Text style={styles.title}>{title}</Text>
      {!!hint && <Text style={styles.hint}>{hint}</Text>}
    </FadeIn>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 8 },
  muted: { color: colors.textMuted, fontSize: 13, marginTop: 6 },
  title: { color: colors.text, fontSize: 16, fontWeight: "700", textAlign: "center", marginTop: 4 },
  hint: { color: colors.textMuted, fontSize: 13, textAlign: "center", lineHeight: 18 },
  retry: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
    backgroundColor: colors.aubergine,
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 9,
    overflow: "hidden",
  },
  retryPressed: { opacity: 0.8 },
  retryText: { color: colors.white, fontWeight: "700" },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.aubergineTint,
    alignItems: "center",
    justifyContent: "center",
  },
  pillWrap: { position: "absolute", top: 8, left: 0, right: 0, alignItems: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.white,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.border,
    elevation: 2,
  },
  pillText: { color: colors.textMuted, fontSize: 12, fontWeight: "600" },
  skeletonWrap: { flex: 1, justifyContent: "flex-end", paddingVertical: 8 },
  skelRow: { flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: 7 },
  skelAvatar: { width: 36, height: 36, borderRadius: 8, backgroundColor: colors.border },
  skelLine: { height: 12, borderRadius: 6, backgroundColor: colors.border },
  skelName: { width: 90, height: 11, backgroundColor: "#D6D3D6" },
  skelThin: { height: 10 },
  skelLabel: { textAlign: "center", color: colors.textMuted, fontSize: 12, paddingVertical: 8 },
  rowSkel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowSkelIcon: { width: 40, height: 40, borderRadius: 8, backgroundColor: colors.border },
});
