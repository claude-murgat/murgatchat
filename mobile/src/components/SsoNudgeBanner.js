import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useChat } from "../ChatContext";
import {
  useSsoConfig,
  startSso,
  cancelSso,
  ssoErrorMessage,
  ssoRequestErrorMessage,
  useSsoRedirect,
} from "../sso";
import { colors } from "../theme";

const DISMISS_KEY = "chat_sso_nudge_dismissed_at";
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

// Passage à Keycloak, pour un compte qui se connecte encore par mot de passe ou
// qui n'est pas relié (le serveur relie à la connexion, par l'adresse e-mail).
// « Relier mon compte Keycloak » lance la connexion Keycloak pour CE compte
// (`link`, avec le jeton de la session) : réussie, elle renouvelle la session du
// même compte. Si l'adresse de Keycloak est différente, rien n'est créé ni
// changé : le serveur refuse (email_mismatch), la session actuelle reste et le
// message s'affiche ici. Jamais de bascule vers un autre compte (completeSso et
// replaceSession le revérifient). Masquable 7 jours : ✕ abandonne aussi la
// liaison, même encore en cours de lancement (le navigateur ne s'ouvre pas).
// Monté pour tout utilisateur connecté (App.js), même masqué : c'est lui qui
// reçoit le retour de Keycloak d'une liaison lancée ici.
export default function SsoNudgeBanner() {
  const { user, replaceSession } = useChat();
  // Relue tant que le serveur ne répond pas (useSsoConfig).
  const [sso] = useSsoConfig();
  const [dismissed, setDismissed] = useState(true); // jusqu'à lecture du stockage
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false); // page Keycloak ouverte
  const [error, setError] = useState(null);
  // Lancement en cours (startSso) : interrompu par ✕ ou par la déconnexion.
  const starting = useRef(null);

  useEffect(() => () => starting.current?.abort(), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      let at = 0;
      try {
        at = Number(await AsyncStorage.getItem(DISMISS_KEY)) || 0;
      } catch {}
      if (alive) setDismissed(Date.now() - at < DISMISS_MS);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Seule la liaison de CE compte, lancée ici, est échangée (completeSso).
  useSsoRedirect(
    async (result) => {
      setWaiting(false);
      if (result.error) {
        setError(result.error);
        return;
      }
      // Session d'un autre compte (garde-fou) : refusée, l'actuelle reste.
      const replaced = await replaceSession(result.res.token, result.res.user);
      setError(replaced ? null : ssoErrorMessage("email_mismatch"));
    },
    { link: user?.id }
  );

  const needed = user?.lastLoginMethod === "password" || user?.ssoLinked === false;
  // Une erreur reste affichée même si le compte n'a plus besoin du rappel.
  if (!error && (!sso.enabled || dismissed || !needed)) return null;

  async function link() {
    if (!user?.id) return;
    const controller = new AbortController();
    starting.current?.abort();
    starting.current = controller;
    setBusy(true);
    setError(null);
    try {
      await startSso({ link: user.id, signal: controller.signal });
      // ✕ pendant l'ouverture du navigateur : la liaison n'est plus attendue.
      if (controller.signal.aborted) {
        await cancelSso();
        return;
      }
      setWaiting(true);
    } catch (e) {
      if (!controller.signal.aborted) setError(ssoRequestErrorMessage(e));
    } finally {
      if (starting.current === controller) starting.current = null;
      setBusy(false);
    }
  }

  async function cancel() {
    await cancelSso();
    setWaiting(false);
  }

  async function dismiss() {
    setDismissed(true);
    setError(null);
    // Liaison en cours de lancement (startSso s'arrête avant d'ouvrir le
    // navigateur) ou page Keycloak ouverte : abandonnée dans les deux cas.
    starting.current?.abort();
    await cancel();
    try {
      await AsyncStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
  }

  return (
    <View style={styles.banner}>
      <View style={styles.body}>
        <Text style={styles.text}>
          {waiting
            ? "Connexion en cours dans votre navigateur…"
            : "Le chat passe à la connexion Keycloak."}
        </Text>
        {error && <Text style={styles.error}>{error}</Text>}
        <View style={styles.actions}>
          {waiting ? (
            <Pressable onPress={cancel} hitSlop={6}>
              <Text style={styles.cancel}>Annuler</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={link}
              disabled={busy}
              style={[styles.button, busy && styles.buttonBusy]}
              hitSlop={6}
            >
              <Text style={styles.buttonText}>
                {busy ? "…" : "Relier mon compte Keycloak"}
              </Text>
            </Pressable>
          )}
        </View>
        <Text style={styles.small}>Pas de compte Keycloak ? Demandez-le à l'informatique.</Text>
      </View>
      <Pressable onPress={dismiss} hitSlop={10} accessibilityLabel="Masquer">
        <Text style={styles.close}>✕</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // Dans le flux sous les écrans, comme UpdateBanner.
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: colors.aubergineTint,
    borderTopWidth: 1,
    borderTopColor: colors.aubergineMuted,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  body: { flex: 1 },
  text: { color: colors.aubergine, fontSize: 13, fontWeight: "600" },
  error: { color: colors.red, fontSize: 12.5, marginTop: 4 },
  actions: { flexDirection: "row", marginTop: 8 },
  button: {
    backgroundColor: colors.aubergine,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  buttonBusy: { opacity: 0.6 },
  buttonText: { color: colors.white, fontSize: 13, fontWeight: "700" },
  cancel: { color: colors.aubergine, fontSize: 13, fontWeight: "700", paddingVertical: 6 },
  small: { color: colors.textMuted, fontSize: 12, marginTop: 6 },
  close: { color: colors.aubergine, fontSize: 16, fontWeight: "700" },
});
