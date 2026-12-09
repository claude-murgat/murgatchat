import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./db.ts";

// Mot de passe oublié sans recours Keycloak (Keycloak pas configuré, ou personne
// sans compte Keycloak) : le chat n'envoie aucun e-mail (toutes les adresses
// arrivent dans une boîte commune), donc l'administrateur du serveur pose un
// mot de passe temporaire et le donne de vive voix ; la personne le change
// ensuite dans son profil. Lancé par scripts/set-password.js, jamais par une
// route : seul qui a la main sur le serveur peut le faire.

// Sans caractère ambigu à l'oral ou à l'écrit (0/o, 1/l/i).
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** Trois groupes de quatre caractères (`abcd-efgh-jkmn`), ~59 bits d'aléa. */
export function temporaryPassword(): string {
  const group = () =>
    Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
  return [group(), group(), group()].join("-");
}

export type TemporaryPasswordResult =
  | {
      ok: true;
      password: string;
      user: { username: string; email: string; displayName: string };
    }
  | { ok: false; error: "not_found" | "disabled" };

/**
 * Pose un mot de passe temporaire sur le compte d'adresse e-mail ou
 * d'identifiant `identifier` (comme la connexion : sans tenir compte de la
 * casse) et le renvoie en clair, pour être donné de vive voix. Un compte
 * désactivé n'en reçoit pas : à réactiver d'abord dans le panneau d'admin.
 */
export async function setTemporaryPassword(identifier: string): Promise<TemporaryPasswordResult> {
  const id = identifier.trim().toLowerCase();
  if (!id) return { ok: false, error: "not_found" };
  const user = await prisma.user.findFirst({ where: { OR: [{ email: id }, { username: id }] } });
  if (!user) return { ok: false, error: "not_found" };
  if (user.status === "disabled") return { ok: false, error: "disabled" };
  const password = temporaryPassword();
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(password, 10) },
  });
  return {
    ok: true,
    password,
    user: { username: user.username, email: user.email, displayName: user.displayName },
  };
}
