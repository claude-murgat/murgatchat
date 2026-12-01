import { Platform, ToastAndroid } from "react-native";

// Confirmation brève (« Texte copié », « Message planifié »…) : toast natif
// d'Android. Ailleurs (export web de test), rien.
export function shortToast(message) {
  if (Platform.OS === "android") ToastAndroid.show(message, ToastAndroid.SHORT);
}
