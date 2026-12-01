// Derniers messages connus par conversation, en mémoire seulement (rien sur le
// disque) : rouvrir une conversation l'affiche aussitôt, puis la met à jour en
// arrière-plan. Vidé à la déconnexion du compte.
const MAX_CHANNELS = 20;
const cache = new Map();

export function getCachedMessages(channelId) {
  return cache.get(channelId) || null;
}

export function setCachedMessages(channelId, messages) {
  cache.delete(channelId); // réinsertion : la plus récente en dernier
  cache.set(channelId, messages);
  while (cache.size > MAX_CHANNELS) cache.delete(cache.keys().next().value);
}

export function clearMessageCache() {
  cache.clear();
}
