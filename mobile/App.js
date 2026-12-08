import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, View, Text, StyleSheet } from "react-native";

import { ChatProvider, useChat } from "./src/ChatContext";
import LoginScreen from "./src/screens/LoginScreen";
import ChannelListScreen from "./src/screens/ChannelListScreen";
import ChannelScreen from "./src/screens/ChannelScreen";
import MembersScreen from "./src/screens/MembersScreen";
import AddMembersScreen from "./src/screens/AddMembersScreen";
import NewChannelScreen from "./src/screens/NewChannelScreen";
import NewDmScreen from "./src/screens/NewDmScreen";
import BrowseChannelsScreen from "./src/screens/BrowseChannelsScreen";
import DndScreen from "./src/screens/DndScreen";
import AdminPanelScreen from "./src/screens/AdminPanelScreen";
import BugReportsScreen from "./src/screens/BugReportsScreen";
import SearchScreen from "./src/screens/SearchScreen";
import UpdateBanner from "./src/components/UpdateBanner";
import ConnectionBanner from "./src/components/ConnectionBanner";
import SsoNudgeBanner from "./src/components/SsoNudgeBanner";
import { colors } from "./src/theme";
import { installLogCapture } from "./src/logbuffer";

// Start capturing console warnings/errors into the diagnostic ring as early as
// possible, so a bug report can include what happened before the user noticed.
installLogCapture();

const Stack = createNativeStackNavigator();

// Notification d'un message reçu ailleurs : glisse et apparaît en fondu, puis
// repart de même (le dernier contenu reste affiché pendant la sortie).
function Toast() {
  const { toast } = useChat();
  const v = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(toast);
  useEffect(() => {
    if (toast) setShown(toast);
    Animated.timing(v, {
      toValue: toast ? 1 : 0,
      duration: toast ? 220 : 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !toast) setShown(null);
    });
  }, [toast, v]);
  if (!shown) return null;
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [16, 0] });
  return (
    <Animated.View
      style={[styles.toast, { opacity: v, transform: [{ translateY }] }]}
      pointerEvents="none"
    >
      <Text style={styles.toastTitle}>{shown.title}</Text>
      <Text style={styles.toastBody} numberOfLines={1}>
        {shown.body}
      </Text>
    </Animated.View>
  );
}

function Root() {
  const { user, bootstrapped } = useChat();

  if (!bootstrapped) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }

  return (
    <NavigationContainer>
      <StatusBar style="light" />
      {/* Colonne explicite : les bandeaux (connexion, mise à jour) passent SOUS les
          écrans quel que soit le conteneur racine (en rangée sur l'export web). */}
      <View style={styles.app}>
        {/* Les écrans au-dessus du bandeau de mise à jour, pas dessous : posé en
            surimpression, il cachait la barre d'onglets de l'accueil et le composer. */}
        <View style={styles.screens}>
          {user ? (
            <Stack.Navigator
              screenOptions={{
                headerStyle: { backgroundColor: colors.aubergine },
                headerTintColor: colors.white,
                headerTitleStyle: { color: colors.white },
                // Glissement latéral entre écrans, comme les messageries Android,
                // au lieu du fondu/zoom par défaut qui varie selon la version.
                animation: "slide_from_right",
                contentStyle: { backgroundColor: colors.white },
              }}
            >
              {/* L'accueil à onglets (Récents / Salons / Directs) : son titre suit l'onglet. */}
              <Stack.Screen name="Channels" component={ChannelListScreen} options={{ title: "Récents" }} />
              <Stack.Screen name="Channel" component={ChannelScreen} />
              <Stack.Screen name="Members" component={MembersScreen} options={{ title: "Membres" }} />
              <Stack.Screen name="AddMembers" component={AddMembersScreen} options={{ title: "Ajouter des membres" }} />
              <Stack.Screen name="NewChannel" component={NewChannelScreen} options={{ title: "Créer une conversation" }} />
              <Stack.Screen name="NewDm" component={NewDmScreen} options={{ title: "Nouveau message" }} />
              <Stack.Screen name="Browse" component={BrowseChannelsScreen} options={{ title: "Parcourir les salons" }} />
              <Stack.Screen name="Dnd" component={DndScreen} options={{ title: "Ne pas déranger" }} />
              <Stack.Screen name="AdminPanel" component={AdminPanelScreen} options={{ title: "Administration" }} />
              <Stack.Screen name="BugReports" component={BugReportsScreen} options={{ title: "Rapports de bug" }} />
              <Stack.Screen name="Search" component={SearchScreen} options={{ title: "Rechercher" }} />
            </Stack.Navigator>
          ) : (
            <LoginScreen />
          )}
        </View>
        {user && <ConnectionBanner />}
        {user && <SsoNudgeBanner />}
        <UpdateBanner />
      </View>
      <Toast />
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <ChatProvider>
      <Root />
    </ChatProvider>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, flexDirection: "column" },
  screens: { flex: 1 },
  splash: { flex: 1, backgroundColor: colors.aubergine, alignItems: "center", justifyContent: "center" },
  toast: {
    position: "absolute",
    // Au-dessus de la barre d'onglets de l'accueil et du composer d'une conversation.
    bottom: 84,
    left: 16,
    right: 16,
    backgroundColor: colors.aubergineDark,
    borderRadius: 10,
    padding: 12,
  },
  toastTitle: { color: colors.white, fontWeight: "700", fontSize: 14 },
  toastBody: { color: "#ddd", fontSize: 13, marginTop: 2 },
});
