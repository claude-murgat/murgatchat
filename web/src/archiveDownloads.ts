import { useSyncExternalStore } from "react";
import { downloadAllAttachments } from "./api.ts";
import type { Attachment } from "./types.ts";

export interface ArchiveDownload {
  state: "running" | "done" | "error";
  percent: number;
}

// Hors des composants : changer de conversation démonte le message, pas le
// téléchargement. La barre est donc toujours là quand on y revient.
// Clé : la première pièce jointe du message.
const downloads = new Map<string, ArchiveDownload>();
const listeners = new Set<() => void>();

function update(key: string, download: ArchiveDownload) {
  downloads.set(key, download);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useArchiveDownload(key: string) {
  return useSyncExternalStore(subscribe, () => downloads.get(key));
}

export async function startArchiveDownload(attachments: Attachment[]) {
  const key = attachments[0].id;
  const total = attachments.reduce((sum, a) => sum + a.size, 0);
  let percent = 0;
  update(key, { state: "running", percent });
  const archived = await downloadAllAttachments(attachments, (received) => {
    // Un rendu par point de pourcentage, pas un par paquet réseau.
    const next = Math.min(100, Math.floor((received / total) * 100));
    if (next === percent) return;
    percent = next;
    update(key, { state: "running", percent });
  });
  update(key, { state: archived ? "done" : "error", percent });
}
