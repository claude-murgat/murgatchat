// Types de domaine côté client (phase 3).
//
// Ils décrivent ce que le SERVEUR sérialise réellement — les sources font foi :
//   - `User`    ← publicUser()        (server/src/routes/auth.ts)
//   - `Channel` ← serializeChannel()  (server/src/routes/channels.ts)
//   - `Message` / `Attachment` sont déjà inférés des schémas zod partagés, on
//     les ré-exporte plutôt que de les redéclarer : une seule source de vérité,
//     et impossible de diverger du contrôle runtime.
//
// Ce fichier n'existe qu'à la compilation : aucun code émis.
export type {
  Message,
  Attachment,
  MessagesResponse,
  MessageRead,
  NotificationEvent,
  Poll,
  PollOption,
  PollUpdateEvent,
  SsoConfig,
  SsoStartResponse,
  KeycloakStatus,
  LoginMethod,
} from "../../shared/contracts.ts";
import type { KeycloakStatus, LoginMethod } from "../../shared/contracts.ts";

/** Utilisateur tel qu'exposé par l'API (publicUser). */
export interface User {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarColor: string;
  status: "active" | "disabled";
  isAdmin: boolean;
  isOwner: boolean;
  dndUntil: string | null;
  dndScheduleEnabled: boolean;
  dndStart: string | null;
  dndEnd: string | null;
  // État de connexion (bascule vers Keycloak) : seulement dans les réponses
  // /auth/* sur son propre compte et dans la liste des comptes de
  // l'administration (accountUser côté serveur) — jamais chez les membres ni
  // les auteurs de messages. Absents d'un serveur antérieur.
  /** Relié à un compte Keycloak. */
  ssoLinked?: boolean;
  /** A un mot de passe local (faux pour un compte créé par Keycloak). */
  hasPassword?: boolean;
  lastLoginAt?: string | null;
  lastLoginMethod?: LoginMethod | null;
}

/** Un compte du chat face à l'annuaire Keycloak (GET /auth/sso/directory). */
export interface SsoDirectoryUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  status: string;
  isAdmin: boolean;
  keycloak: KeycloakStatus;
  lastLoginAt: string | null;
  lastLoginMethod: LoginMethod | null;
}

/** Réponse de GET /auth/sso/directory (admins). */
export interface SsoDirectory {
  /** Faux : annuaire injoignable ou refusé, raison en français dans `reason`. */
  available: boolean;
  reason?: string;
  users: SsoDirectoryUser[];
}

/** Aperçu du dernier message d'une conversation (liste latérale). */
export interface LastMessagePreview {
  id: string;
  body: string;
  createdAt: string;
  authorId: string;
}

/** Niveau de notification choisi par le membre pour une conversation. */
export type NotifyLevel = "all" | "mentions" | "none";

/** Rôle d'un membre dans un salon géré (PATCH /channels/:id/members/:userId). */
export type SalonRole = "admin" | "member";

/** Conversation (salon ou message direct), telle que sérialisée par le serveur. */
export interface Channel {
  id: string;
  name: string | null;
  /** Nom à afficher : pour un DM, la liste des autres participants. */
  displayName: string | null;
  isDirect: boolean;
  isPrivate: boolean;
  isDefault: boolean;
  /** Créateur du salon (null = salon historique ou ancien groupe) — information seule depuis la 1.6.0. */
  createdById: string | null;
  /**
   * Conversation directe masquée par le lecteur (horodatage ISO), null sinon :
   * elle reste cachée tant qu'aucun message n'est arrivé depuis (voir isHiddenDm).
   * Absent d'un serveur antérieur à la 1.6.0.
   */
  hiddenAt?: string | null;
  /**
   * "claude" = conversation privée avec un expert Claude (section CLAUDE).
   * "app" = conversation directe d'une petite app (factures…) : en lecture seule.
   */
  kind?: "standard" | "claude" | "app";
  /** Clé de l'expert consulté (canaux kind="claude") : "supervision", "management"… */
  expert?: string | null;
  description: string | null;
  notifyLevel: NotifyLevel;
  members: User[];
  /**
   * Admins du salon (identifiants de membres) : son créateur, puis ceux qu'un
   * admin a nommés. Ils changent sa visibilité, le suppriment, nomment ou
   * retirent des admins. Toujours vide hors des salons gérés (conversations
   * directes ou d'expert, « Général », salon du pipeline de support) ; absent
   * d'un serveur 1.6.0, qui n'a pas d'admins de salon.
   */
  adminIds?: string[];
  lastMessage: LastMessagePreview | null;
  unread: boolean;
}

/** Un expert Claude ouvert sur le serveur (GET /claude/experts, voir server/src/experts.ts). */
export interface ClaudeExpert {
  key: string;
  name: string;
  tagline: string;
  /** Libellé du bouton d'ouverture dans la barre latérale. */
  button: string;
}

/** Toast in-app affiché à la réception d'un message. */
export interface Toast {
  title: string;
  body: string;
  open: () => void;
}

/** Un message correspondant à une recherche par mot-clé (GET /search). */
export interface SearchResult {
  id: string;
  channelId: string;
  channel: Pick<Channel, "id" | "name" | "isDirect"> | null;
  author: Pick<User, "id" | "displayName" | "username" | "avatarColor"> | null;
  createdAt: string;
  editedAt: string | null;
  parentId: string | null;
  /** Extrait HTML avec les termes entourés de <mark> (voir routes/search.ts). */
  snippet: string;
  score: number;
}

/** Résultat du contrôle de version (GET /version) ou de l'updater desktop. */
export interface UpdateInfo {
  updateAvailable: boolean;
  latest?: string;
  downloadUrl?: string;
}
