// Paramètres de l'adresse de la page (liens d'invitation, de réinitialisation,
// retour de la connexion Keycloak). Partagé par Login.tsx et sso.ts.

export function tokenFromUrl(key: string) {
  try {
    return new URLSearchParams(window.location.search).get(key) || "";
  } catch {
    return "";
  }
}

// Retire de l'adresse affichée (sans recharger) les paramètres `keys`, ou toute
// la requête sans argument : un code à usage unique n'a rien à faire dans
// l'historique ni dans un favori.
export function clearUrlQuery(keys?: string[]) {
  try {
    const u = new URL(window.location.href);
    if (!u.search) return;
    if (keys) {
      for (const k of keys) u.searchParams.delete(k);
    } else {
      u.search = "";
    }
    window.history.replaceState(window.history.state, "", u.toString());
  } catch {
    /* ignore */
  }
}
