// Contrats de données aux frontières (phases 1 et 3 de la feuille de route typage).
//
// PREMIER fichier converti en TypeScript (pilote de la phase 3). Il n'est PAS
// compilé : Node 24 retire les annotations de type à la volée, et Vite fait de
// même côté web. D'où l'extension `.ts` explicite dans les imports — Node ne
// résout pas `./contracts.js` vers `contracts.ts`.
//
// Schémas zod décrivant EXACTEMENT ce que le serveur sérialise, pour valider au
// runtime aux frontières (le client valide ce qu'il reçoit, le serveur ce qu'il
// émet). Volontairement PUR : n'importe que `zod`. Vit dans le mini-package
// autonome `shared/`, importé en relatif par web/ et server/ (pas de workspaces).
//
// Sources (server/src/routes/channels.js) :
//   - serializeMessage()    -> MessageSchema
//   - serializeAttachment() -> AttachmentSchema
//   - publicUser()          -> UserRefSchema (souple : parfois juste { id })
//   - GET /channels/:id/messages -> MessagesResponseSchema
//   - évènement socket "notification" (socket.js) -> NotificationEventSchema
//
// Choix de robustesse :
//   - `.passthrough()` : un champ ajouté côté serveur n'invalide pas (compat avant).
//   - `z.coerce.date()` : la même donnée est un Date côté serveur et une chaîne ISO
//     une fois passée sur le fil — la coercition accepte les deux.
import { z } from "zod";

const zId = z.string().min(1);
const zDate = z.coerce.date();

// Chaque forme est déclarée en DEUX temps :
//   - `…Base`  : l'objet strict — sert de source aux TYPES (z.infer), pour que
//                les fautes de frappe soient détectées à l'analyse ;
//   - exporté  : la version `.passthrough()` — sert à la VALIDATION runtime, qui
//                doit rester tolérante à un champ ajouté côté serveur.
// Sans cette séparation, `.passthrough()` ajoute une signature d'index au type
// inféré et `msg.bodyy` passerait silencieusement.

// Un utilisateur embarqué dans un message : en général le publicUser complet,
// parfois juste { id } (repli quand la relation n'a pas été chargée). On n'exige
// que ce dont le client se sert, le reste passe.
const UserRefSchema = z
  .object({
    id: zId,
    username: z.string().optional(),
    displayName: z.string().optional(),
    avatarColor: z.string().optional(),
  })
  .passthrough();

export const AttachmentSchema = z.object({
  id: zId,
  filename: z.string(),
  mimeType: z.string(),
  size: z.number(),
});

const ReactionGroupSchema = z.object({
  emoji: z.string(),
  count: z.number(),
  users: z.array(z.object({ id: zId, displayName: z.string().optional() })),
});

// Sondage porté par un message (POST /polls ; serializePoll côté serveur).
// `voters` : qui a voté pour la réponse, comme les réactions ; `voterCount` :
// votants distincts (en choix multiple, une personne compte sur plusieurs
// réponses).
const PollOptionSchema = z.object({
  id: zId,
  text: z.string(),
  addedById: zId.nullable(),
  count: z.number(),
  voters: z.array(z.object({ id: zId, displayName: z.string().optional() })),
});
const PollBase = z.object({
  id: zId,
  question: z.string(),
  multiple: z.boolean(),
  allowAddOptions: z.boolean(),
  closedAt: zDate.nullable(),
  // Croît à chaque changement : un client n'applique pas un état plus ancien.
  version: z.number(),
  voterCount: z.number(),
  options: z.array(PollOptionSchema),
});
export const PollSchema = PollBase.passthrough();

// Évènement socket "poll:update" : un vote, une réponse ajoutée ou la clôture.
const PollUpdateEventBase = z.object({ messageId: zId, channelId: zId, poll: PollBase });
export const PollUpdateEventSchema = PollUpdateEventBase.extend({ poll: PollSchema }).passthrough();

const MessageBase = z.object({
  id: zId,
  channelId: zId,
  // "system" = message de service (« Charles a ajouté Bob ») : affiché comme une
  // ligne d'information, jamais notifié ni compté comme non lu. Optionnel : un
  // serveur antérieur à la 1.6.0 ne l'envoie pas (tout y est "user").
  kind: z.enum(["user", "system"]).optional(),
  parentId: zId.nullable(),
  parent: z.object({ id: zId, body: z.string(), author: UserRefSchema }).nullable(),
  body: z.string(),
  createdAt: zDate,
  editedAt: zDate.nullable(),
  scheduledAt: zDate.nullable(),
  reactions: z.array(ReactionGroupSchema),
  author: UserRefSchema,
  attachments: z.array(AttachmentSchema),
  // Sondage porté par le message, null sinon. Optionnel : un serveur antérieur
  // aux sondages ne l'envoie pas.
  poll: PollBase.nullable().optional(),
});
export const MessageSchema = MessageBase.passthrough();

// Réponse de GET /channels/:id/messages (firstUnreadId n'est renseigné qu'au
// chargement initial — null en pagination `before`).
// `…Base` porte le message STRICT (pour les types) ; la version exportée réinjecte
// le message tolérant (`.extend`) pour la validation runtime.
// Accusés de lecture : jusqu'où un membre a vu le fil (`seenAt`), et depuis
// quand il en fait partie (`joinedAt`).
const MessageReadSchema = z.object({
  userId: zId,
  seenAt: zDate,
  joinedAt: zDate,
});
const MessagesResponseBase = z.object({
  messages: z.array(MessageBase),
  hasMore: z.boolean(),
  nextCursor: zId.nullable(),
  firstUnreadId: zId.nullable(),
  // Vide en pagination `before` ; absent d'un serveur antérieur à la 1.6.5.
  reads: z.array(MessageReadSchema).optional(),
});
export const MessagesResponseSchema = MessagesResponseBase.extend({
  messages: z.array(MessageSchema),
}).passthrough();

// Évènement socket "notification" : { channelId, message }.
const NotificationEventBase = z.object({
  channelId: zId,
  message: MessageBase,
});
export const NotificationEventSchema = NotificationEventBase.extend({
  message: MessageSchema,
}).passthrough();

// ── Connexion Keycloak (SSO) — routes/sso.ts côté serveur ─────────────────
//
// Le serveur est le seul client Keycloak (modèle « courtier ») : un client
// (web, app de bureau, Android) lance la connexion (POST /auth/sso/start), le
// navigateur passe par Keycloak puis revient sur `returnTo` avec
// `sso_login` + `sso_code` (ou `sso_error`), et seul le client qui détient le
// `secret` reçu au départ peut échanger ce code contre une session
// (POST /auth/sso/exchange → même réponse que POST /auth/login).

// Qui lance la connexion : décide de la forme permise pour `returnTo`.
export const SsoClientSchema = z.enum(["web", "desktop", "android"]);

// Valeurs de `sso_error` ajoutées à `returnTo` quand la connexion échoue.
export const SsoErrorSchema = z.enum([
  "cancelled", // annulée sur la page Keycloak
  "conflict", // compte Keycloak déjà relié à un autre compte du chat
  "disabled", // compte du chat désactivé
  "email_missing", // pas d'adresse e-mail dans Keycloak (création impossible)
  "email_mismatch", // « Relier » : le compte Keycloak ne mène pas à ce compte du chat
  "email_unverified", // adresse non vérifiée dans Keycloak
  "expired", // web : connexion déjà terminée ou expirée (retour arrière vers Keycloak)
  "server_error", // tout le reste
]);

// GET /auth/sso/config (public). `passwordLogin` est la valeur EFFECTIVE :
// toujours vrai quand la connexion Keycloak n'est pas configurée.
const SsoConfigBase = z.object({ enabled: z.boolean(), passwordLogin: z.boolean() });
export const SsoConfigSchema = SsoConfigBase.passthrough();

// POST /auth/sso/start (public). `link: true` : lancée par « Relier mon compte
// Keycloak » depuis une session ouverte, dont le jeton (Authorization) est alors
// exigé ; la connexion ne peut mener qu'à CE compte du chat (sinon
// sso_error=email_mismatch ou conflict), jamais en créer ni basculer vers un autre.
export const SsoStartRequestSchema = z.object({
  returnTo: z.string().min(1).max(2048),
  client: SsoClientSchema,
  link: z.boolean().optional(),
});
const SsoStartResponseBase = z.object({
  // Page de connexion Keycloak où envoyer le navigateur.
  url: z.string(),
  loginId: z.string(),
  // À garder côté client (jamais dans une URL) : exigé par l'échange.
  secret: z.string(),
});
export const SsoStartResponseSchema = SsoStartResponseBase.passthrough();

// POST /auth/sso/exchange (public).
export const SsoExchangeRequestSchema = z.object({
  loginId: z.string().min(1).max(256),
  code: z.string().min(1).max(256),
  secret: z.string().min(1).max(256),
});

// Le compte tel que les routes /auth/* le renvoient à son titulaire (et aux
// admins) : publicUser + l'état de connexion. Ces quatre champs ne figurent
// PAS dans les membres et auteurs diffusés aux autres utilisateurs.
const LoginMethodSchema = z.enum(["password", "keycloak"]);
const AuthUserBase = z.object({
  id: zId,
  email: z.string(),
  username: z.string(),
  displayName: z.string(),
  avatarColor: z.string(),
  status: z.string(),
  isAdmin: z.boolean(),
  isOwner: z.boolean(),
  // Relié à un compte Keycloak.
  ssoLinked: z.boolean(),
  // A un mot de passe local (faux pour un compte créé par Keycloak).
  hasPassword: z.boolean(),
  lastLoginAt: zDate.nullable(),
  lastLoginMethod: LoginMethodSchema.nullable(),
});
export const AuthUserSchema = AuthUserBase.passthrough();
const AuthResponseBase = z.object({ token: z.string(), user: AuthUserBase });
export const AuthResponseSchema = AuthResponseBase.extend({ user: AuthUserSchema }).passthrough();

// GET /auth/sso/directory (admin) : chaque compte du chat (hors bot) face à
// l'annuaire Keycloak.
//   linked     : relié à un compte Keycloak qui existe ;
//   found      : un compte Keycloak a son adresse (vérifiée), pas encore relié ;
//   unverified : idem, mais l'adresse n'est pas vérifiée dans Keycloak ;
//   disabled   : le compte Keycloak correspondant est désactivé ;
//   missing    : aucun compte Keycloak avec cet identifiant ni cette adresse ;
//   unknown    : annuaire indisponible (`available: false`, raison dans `reason`).
export const KeycloakStatusSchema = z.enum([
  "linked",
  "found",
  "unverified",
  "disabled",
  "missing",
  "unknown",
]);
const SsoDirectoryUserBase = z.object({
  id: zId,
  username: z.string(),
  displayName: z.string(),
  email: z.string(),
  status: z.string(),
  isAdmin: z.boolean(),
  keycloak: KeycloakStatusSchema,
  lastLoginAt: zDate.nullable(),
  lastLoginMethod: LoginMethodSchema.nullable(),
});
const SsoDirectoryBase = z.object({
  available: z.boolean(),
  reason: z.string().optional(),
  users: z.array(SsoDirectoryUserBase),
});
export const SsoDirectorySchema = SsoDirectoryBase.extend({
  users: z.array(SsoDirectoryUserBase.passthrough()),
}).passthrough();

// PUT /auth/sso/settings (admin) ; la réponse porte la valeur EFFECTIVE.
export const SsoSettingsRequestSchema = z.object({ passwordLogin: z.boolean() });
const SsoSettingsBase = z.object({ passwordLogin: z.boolean() });
export const SsoSettingsSchema = SsoSettingsBase.passthrough();

// ── Types dérivés (phase 2) ───────────────────────────────────────────────
//
// Les types sont INFÉRÉS des schémas ci-dessus : une seule source de vérité, et
// impossible qu'ils divergent du contrôle runtime. À consommer depuis un fichier
// JS annoté, sans rien renommer en .ts :
//
//   /** @type {import("../../shared/contracts.js").Message} */
//
// (voir web/src/api.js pour un exemple câblé).

export type Attachment = z.infer<typeof AttachmentSchema>;
export type Message = z.infer<typeof MessageBase>;
export type MessagesResponse = z.infer<typeof MessagesResponseBase>;
export type MessageRead = z.infer<typeof MessageReadSchema>;
export type NotificationEvent = z.infer<typeof NotificationEventBase>;
export type Poll = z.infer<typeof PollBase>;
export type PollOption = z.infer<typeof PollOptionSchema>;
export type PollUpdateEvent = z.infer<typeof PollUpdateEventBase>;
export type SsoClient = z.infer<typeof SsoClientSchema>;
export type SsoError = z.infer<typeof SsoErrorSchema>;
export type SsoConfig = z.infer<typeof SsoConfigBase>;
export type SsoStartRequest = z.infer<typeof SsoStartRequestSchema>;
export type SsoStartResponse = z.infer<typeof SsoStartResponseBase>;
export type SsoExchangeRequest = z.infer<typeof SsoExchangeRequestSchema>;
export type LoginMethod = z.infer<typeof LoginMethodSchema>;
export type AuthUser = z.infer<typeof AuthUserBase>;
export type AuthResponse = z.infer<typeof AuthResponseBase>;
export type KeycloakStatus = z.infer<typeof KeycloakStatusSchema>;
export type SsoDirectoryUser = z.infer<typeof SsoDirectoryUserBase>;
export type SsoDirectory = z.infer<typeof SsoDirectoryBase>;
export type SsoSettings = z.infer<typeof SsoSettingsBase>;
