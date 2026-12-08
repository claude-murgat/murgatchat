// @ts-check
import { io } from "socket.io-client";
import type { Socket } from "socket.io-client";
import { getApiBaseUrl } from "./api.ts";
import { logEvent, setLogContext } from "./logbuffer.ts";

let socket: Socket | null = null;

// Record connection lifecycle into the diagnostic ring + keep the "socket"
// diagnostic field in sync. Bound once per socket instance.
function instrument(s: Socket) {
  setLogContext({ socket: "connecting" });
  s.on("connect", () => {
    setLogContext({ socket: "connected" });
    logEvent("info", `socket connected (${s.io?.engine?.transport?.name || "?"})`);
  });
  s.on("disconnect", (reason) => {
    setLogContext({ socket: "disconnected" });
    logEvent("warn", `socket disconnected: ${reason}`);
  });
  s.on("connect_error", (err) => {
    setLogContext({ socket: "error" });
    logEvent("error", `socket connect_error: ${err?.message || err}`);
  });
  s.io?.on("reconnect", (n) => logEvent("info", `socket reconnected after ${n} attempt(s)`));
}

export function getSocket(token: string): Socket {
  if (socket && socket.connected) return socket;
  if (socket) socket.disconnect();
  // Resolve the server URL at connect time so it follows the runtime-configured
  // address (set on the login screen), not a value baked at build time.
  socket = io(getApiBaseUrl(), {
    // Même marqueur que isTauri()/platformLabel() : `__TAURI_INTERNALS__` est
    // présent dans le webview desktop, contrairement à `__TAURI__` (injecté
    // seulement sous `withGlobalTauri`) qui laissait le desktop s'annoncer « web ».
    auth: { token, platform: window.__TAURI_INTERNALS__ ? "desktop" : "web" },
    transports: ["websocket", "polling"],
  });
  instrument(socket);
  return socket;
}

// Nouveau jeton pour le MÊME compte (« Relier mon compte Keycloak » depuis
// l'app de bureau) : socket.io renvoie `auth` à chaque reconnexion. Sans ceci,
// il garderait l'ancien jeton, refusé à son expiration (« unauthorized »), ce
// qui fermerait la session alors que le nouveau jeton est encore valide.
// Recréer le socket, lui, rechargerait la conversation ouverte.
export function setSocketToken(token: string) {
  if (socket) socket.auth = { ...(socket.auth as Record<string, unknown>), token };
}

export function closeSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
