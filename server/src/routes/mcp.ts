// Serveur MCP distant (issue #587) : permet, depuis le mode vocal de Claude,
// d'écouter ses messages non lus et d'y répondre. Branché sur le backend du chat,
// il s'ajoute dans Claude comme connecteur personnalisé (transport « Streamable
// HTTP »). Quatre outils, volontairement peu nombreux et aux noms explicites :
//   - lister_non_lus   : conversations avec des messages non lus ;
//   - lire_conversation: derniers messages d'une conversation ;
//   - envoyer_message  : écrit un texte dans une conversation ;
//   - marquer_comme_lu : à appeler seulement après lecture.
//
// Authentification : comme le relais (routes/relais.ts), un secret lu à chaque
// requête (MCP_TOKEN) — le jeton d'accès que Claude porte en en-tête
// `Authorization: Bearer` — et un unique compte propriétaire (MCP_ACCOUNT_EMAIL)
// au nom duquel le connecteur agit : l'accès est ainsi limité à ce seul compte.
// Sans secret configuré, l'endpoint répond 503 (fonctionnalité désactivée).
//
// Transport : JSON-RPC 2.0 en POST, sans état (pas de session Mcp-Session-Id),
// écrit à la main pour rester cohérent avec le style du dépôt (aucune dépendance
// ajoutée). Le serveur n'ouvre pas de flux SSE : GET/DELETE renvoient donc 405.
//
// Messages vocaux : l'app ne stocke pas de transcription. Un message vocal (pièce
// jointe `audio/*`) est donc clairement signalé, avec la mention « vocal » et
// « transcription indisponible » — jamais deviné ni passé sous silence.
import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import type { RequestHandler } from "express";
import type { Server } from "socket.io";
import type { Message, Attachment, User } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db.ts";
import { encryptBody, decryptBody } from "../crypto.ts";
import { notifyMembers } from "../socket.ts";
import {
  LAST_MESSAGE_WHERE,
  serializeChannel,
  serializeMessage,
  unhideConversation,
} from "./channels.ts";

const router = Router();

// Lus à chaque requête : un déploiement les pose sans changer le code (cf. relais).
function mcpToken() {
  return process.env.MCP_TOKEN || "";
}
// Compte propriétaire, comparé en minuscules : le chat range les adresses ainsi.
function mcpAccountEmail() {
  return (process.env.MCP_ACCOUNT_EMAIL || "").toLowerCase();
}

export function mcpEnabled() {
  return Boolean(mcpToken() && mcpAccountEmail());
}

function tokenMatches(provided: string) {
  const expected = mcpToken();
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const requireMcpToken: RequestHandler = (req, res, next) => {
  if (!mcpEnabled()) return res.status(503).json({ error: "mcp_disabled" });
  const auth = req.headers.authorization || "";
  if (!tokenMatches(auth.startsWith("Bearer ") ? auth.slice(7) : "")) {
    return res.status(401).json({ error: "unauthorized" });
  }
  next();
};

// Le compte au nom duquel le connecteur agit. Relu à chaque requête : il peut
// être créé/réactivé sans redémarrer le serveur. Null si introuvable ou inactif.
async function compteProprietaire(): Promise<User | null> {
  const user = await prisma.user.findUnique({ where: { email: mcpAccountEmail() } });
  if (!user || user.status !== "active") return null;
  return user;
}

// ———————————————————————————————————————————————————————————————————————————
// Rendu texte, pensé pour la lecture à voix haute : court et en texte simple.
// ———————————————————————————————————————————————————————————————————————————

type MessageAvecPieces = Message & { attachments?: Attachment[]; author?: User | null };

function estVocal(att: Attachment) {
  return att.mimeType.startsWith("audio/");
}

// Texte d'un message pour le mode vocal. Un message vocal est signalé sans
// ambiguïté : l'app ne transcrit pas encore les vocaux, donc la transcription
// est déclarée indisponible plutôt que devinée ou tue.
function texteDuMessage(m: MessageAvecPieces): string {
  const pieces = m.attachments || [];
  const vocal = pieces.find(estVocal);
  const corps = decryptBody(m.body).trim();
  if (vocal) {
    return corps
      ? `🎙️ message vocal (transcription indisponible) — légende : ${corps}`
      : "🎙️ message vocal (transcription indisponible)";
  }
  if (corps) return corps;
  if (pieces.length) return `(pièce jointe : ${pieces[0].filename})`;
  return "(message vide)";
}

function tronquer(texte: string, max = 100) {
  const t = texte.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function heureCourte(date: Date) {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
  }).format(date);
}

// ———————————————————————————————————————————————————————————————————————————
// Résolution d'une conversation désignée par Claude (id OU nom). Destinataire
// ambigu : on renvoie les choix possibles, on ne devine JAMAIS.
// ———————————————————————————————————————————————————————————————————————————

type ChannelDuProprio = Awaited<ReturnType<typeof conversationsDuProprio>>[number];

function conversationsDuProprio(ownerId: string) {
  return prisma.channel.findMany({
    where: { memberships: { some: { userId: ownerId } } },
    include: {
      memberships: { include: { user: true } },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        where: { ...LAST_MESSAGE_WHERE, hiddenBy: { none: { userId: ownerId } } },
        include: { author: true, attachments: true },
      },
    },
  });
}

function nomConversation(channel: ChannelDuProprio, ownerId: string) {
  return serializeChannel(channel, ownerId).displayName || channel.name || "Conversation";
}

type Resolution =
  | { statut: "ok"; channel: ChannelDuProprio }
  | { statut: "aucune" }
  | { statut: "ambigu"; choix: { id: string; nom: string }[] };

async function resoudreConversation(ownerId: string, reference: string): Promise<Resolution> {
  const ref = reference.trim();
  const channels = await conversationsDuProprio(ownerId);

  // 1) Correspondance exacte par identifiant : sans ambiguïté possible.
  const parId = channels.find((c) => c.id === ref);
  if (parId) return { statut: "ok", channel: parId };

  const cible = ref.toLowerCase();
  const avecNom = channels.map((c) => ({ channel: c, nom: nomConversation(c, ownerId) }));

  // 2) Correspondance exacte par nom (insensible à la casse).
  const exacts = avecNom.filter((c) => c.nom.toLowerCase() === cible);
  const retenus = exacts.length ? exacts : avecNom.filter((c) => c.nom.toLowerCase().includes(cible));

  if (retenus.length === 1) return { statut: "ok", channel: retenus[0].channel };
  if (retenus.length === 0) return { statut: "aucune" };
  return {
    statut: "ambigu",
    choix: retenus.map((c) => ({ id: c.channel.id, nom: c.nom })),
  };
}

// Phrase d'aide commune quand plusieurs conversations correspondent.
function texteAmbigu(choix: { id: string; nom: string }[]) {
  const lignes = choix.map((c) => `- ${c.nom} (id : ${c.id})`).join("\n");
  return `Plusieurs conversations correspondent, précise laquelle :\n${lignes}`;
}

// ———————————————————————————————————————————————————————————————————————————
// Anti-doublon : si un envoi est relancé avec la même clé d'idempotence, on
// renvoie le résultat précédent sans réécrire le message. Mémoire de courte
// durée (comme la map d'in-flight du relais), purgée au-delà du TTL.
// ———————————————————————————————————————————————————————————————————————————

const IDEMPOTENCE_TTL_MS = 10 * 60 * 1000;
const envoisVus = new Map<string, { at: number; texte: string }>();

function purgerEnvois(maintenant: number) {
  for (const [cle, v] of envoisVus) {
    if (maintenant - v.at > IDEMPOTENCE_TTL_MS) envoisVus.delete(cle);
  }
}

// ———————————————————————————————————————————————————————————————————————————
// Implémentation des outils. Chacun rend un texte court, prêt à lire à voix haute.
// ———————————————————————————————————————————————————————————————————————————

async function outilListerNonLus(owner: User): Promise<string> {
  const memberships = await prisma.membership.findMany({
    where: { userId: owner.id },
    include: {
      channel: {
        include: {
          memberships: { include: { user: true } },
          messages: {
            orderBy: { createdAt: "desc" },
            take: 1,
            where: { ...LAST_MESSAGE_WHERE, hiddenBy: { none: { userId: owner.id } } },
            include: { author: true, attachments: true },
          },
        },
      },
    },
    orderBy: { joinedAt: "asc" },
  });

  const nonLus = memberships
    .map((m) => ({ membership: m, last: m.channel.messages[0] as MessageAvecPieces | undefined }))
    .filter(
      (x) =>
        x.last &&
        x.last.authorId !== owner.id &&
        x.membership.lastReadAt &&
        x.last.createdAt > x.membership.lastReadAt
    );

  if (nonLus.length === 0) return "Aucun message non lu.";

  // Les plus récents d'abord (le dernier message le plus frais en tête).
  nonLus.sort((a, b) => b.last!.createdAt.getTime() - a.last!.createdAt.getTime());

  const lignes = nonLus.map(({ membership, last }) => {
    const nom = nomConversation(membership.channel, owner.id);
    const expediteur = last!.author?.displayName || "Quelqu'un";
    const heure = heureCourte(last!.createdAt);
    const extrait = tronquer(texteDuMessage(last!));
    // En conversation directe, le nom de la conversation EST l'expéditeur : on
    // évite de le répéter. En salon, on précise qui a écrit.
    const entete = nom === expediteur ? nom : `${nom} — ${expediteur}`;
    return `• ${entete} (${heure}) : ${extrait}`;
  });

  const en_tete =
    nonLus.length === 1
      ? "1 conversation avec des messages non lus :"
      : `${nonLus.length} conversations avec des messages non lus :`;
  return `${en_tete}\n${lignes.join("\n")}`;
}

async function outilLireConversation(owner: User, reference: string): Promise<string> {
  const r = await resoudreConversation(owner.id, reference);
  if (r.statut === "aucune") return `Aucune conversation ne correspond à « ${reference} ».`;
  if (r.statut === "ambigu") return texteAmbigu(r.choix);

  const nom = nomConversation(r.channel, owner.id);
  const messages = await prisma.message.findMany({
    where: {
      channelId: r.channel.id,
      ...LAST_MESSAGE_WHERE,
      hiddenBy: { none: { userId: owner.id } },
    },
    orderBy: { createdAt: "desc" },
    take: 10,
    include: { author: true, attachments: true },
  });

  if (messages.length === 0) return `« ${nom} » : aucun message.`;

  // Remis dans l'ordre chronologique pour la lecture.
  messages.reverse();
  const lignes = messages.map((m) => {
    const qui = m.authorId === owner.id ? "Moi" : m.author?.displayName || "Quelqu'un";
    return `${qui} (${heureCourte(m.createdAt)}) : ${texteDuMessage(m)}`;
  });
  return `« ${nom} » — ${messages.length} derniers messages :\n${lignes.join("\n")}`;
}

async function outilEnvoyerMessage(
  io: Server,
  owner: User,
  args: { conversation: string; texte: string; cle_idempotence?: string }
): Promise<string> {
  const texte = args.texte.trim();
  if (!texte) return "Le message est vide : rien n'a été envoyé.";

  const maintenant = Date.now();
  purgerEnvois(maintenant);
  const cle = args.cle_idempotence?.trim();
  if (cle && envoisVus.has(cle)) {
    // Envoi relancé avec la même clé : on ne réécrit rien (pas de doublon).
    return "Message déjà envoyé (clé d'idempotence connue) — aucun doublon créé.";
  }

  const r = await resoudreConversation(owner.id, args.conversation);
  if (r.statut === "aucune") return `Aucune conversation ne correspond à « ${args.conversation} ».`;
  if (r.statut === "ambigu") return texteAmbigu(r.choix);

  const nom = nomConversation(r.channel, owner.id);
  const msg = await prisma.message.create({
    data: {
      channelId: r.channel.id,
      authorId: owner.id,
      body: encryptBody(texte),
      // Copie en clair pour l'index de recherche (cf. note du schéma).
      searchableBody: texte,
      delivered: true,
    },
    include: { author: true, attachments: true, parent: { include: { author: true } } },
  });

  const serialized = serializeMessage(msg);
  io.to(`channel:${r.channel.id}`).emit("message:new", serialized);
  if (r.channel.isDirect) await unhideConversation(io, r.channel.id);
  await notifyMembers(io, r.channel.id, owner.id, serialized);

  if (cle) envoisVus.set(cle, { at: maintenant, texte });
  return `Message envoyé à « ${nom} ».`;
}

async function outilMarquerCommeLu(owner: User, reference: string): Promise<string> {
  const r = await resoudreConversation(owner.id, reference);
  if (r.statut === "aucune") return `Aucune conversation ne correspond à « ${reference} ».`;
  if (r.statut === "ambigu") return texteAmbigu(r.choix);

  const nom = nomConversation(r.channel, owner.id);
  await prisma.membership.updateMany({
    where: { userId: owner.id, channelId: r.channel.id },
    data: { lastReadAt: new Date() },
  });
  return `« ${nom} » marquée comme lue.`;
}

// ———————————————————————————————————————————————————————————————————————————
// Déclaration des outils (tools/list) et schémas d'arguments (tools/call).
// ———————————————————————————————————————————————————————————————————————————

const OUTILS = [
  {
    name: "lister_non_lus",
    description:
      "Liste les conversations qui ont des messages non lus, avec l'expéditeur, " +
      "l'heure et un extrait du dernier message. À appeler en premier pour savoir " +
      "ce qu'il y a à écouter.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "lire_conversation",
    description:
      "Donne les derniers messages d'une conversation. Le paramètre `conversation` " +
      "accepte le nom affiché ou l'identifiant renvoyé par lister_non_lus. Si " +
      "plusieurs conversations correspondent, les choix possibles sont renvoyés : " +
      "ne devine pas, redemande.",
    inputSchema: {
      type: "object",
      properties: {
        conversation: { type: "string", description: "Nom ou identifiant de la conversation." },
      },
      required: ["conversation"],
      additionalProperties: false,
    },
  },
  {
    name: "envoyer_message",
    description:
      "Envoie un message texte dans une conversation. IMPORTANT : relis le message " +
      "à voix haute et obtiens la confirmation explicite de l'utilisateur AVANT " +
      "d'appeler cet outil. Si le destinataire est ambigu, les choix sont renvoyés : " +
      "ne devine jamais. Fournis une `cle_idempotence` stable (même valeur si tu " +
      "relances le même envoi) pour éviter tout doublon.",
    inputSchema: {
      type: "object",
      properties: {
        conversation: { type: "string", description: "Nom ou identifiant de la conversation." },
        texte: { type: "string", description: "Le texte à envoyer." },
        cle_idempotence: {
          type: "string",
          description: "Clé stable pour dédupliquer un envoi relancé (optionnel).",
        },
      },
      required: ["conversation", "texte"],
      additionalProperties: false,
    },
  },
  {
    name: "marquer_comme_lu",
    description:
      "Marque une conversation comme lue. À appeler SEULEMENT après avoir " +
      "effectivement lu ses messages à l'utilisateur.",
    inputSchema: {
      type: "object",
      properties: {
        conversation: { type: "string", description: "Nom ou identifiant de la conversation." },
      },
      required: ["conversation"],
      additionalProperties: false,
    },
  },
] as const;

const argsLire = z.object({ conversation: z.string().min(1) });
const argsEnvoyer = z.object({
  conversation: z.string().min(1),
  texte: z.string(),
  cle_idempotence: z.string().optional(),
});
const argsMarquer = z.object({ conversation: z.string().min(1) });

// ———————————————————————————————————————————————————————————————————————————
// JSON-RPC 2.0 (Streamable HTTP, sans état).
// ———————————————————————————————————————————————————————————————————————————

const PROTOCOL_VERSION = "2025-06-18";

type JsonRpcId = string | number | null;
interface JsonRpcRequest {
  jsonrpc?: string;
  id?: JsonRpcId;
  method?: string;
  params?: unknown;
}

function reponse(id: JsonRpcId, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}
function erreur(id: JsonRpcId, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}
function contenuTexte(texte: string, estErreur = false) {
  return { content: [{ type: "text", text: texte }], isError: estErreur };
}

async function appelerOutil(io: Server, owner: User, params: unknown) {
  const p = (params || {}) as { name?: string; arguments?: unknown };
  const nom = p.name;
  const args = p.arguments ?? {};
  try {
    switch (nom) {
      case "lister_non_lus":
        return contenuTexte(await outilListerNonLus(owner));
      case "lire_conversation": {
        const a = argsLire.safeParse(args);
        if (!a.success) return contenuTexte("Paramètre `conversation` manquant.", true);
        return contenuTexte(await outilLireConversation(owner, a.data.conversation));
      }
      case "envoyer_message": {
        const a = argsEnvoyer.safeParse(args);
        if (!a.success) return contenuTexte("Paramètres `conversation` et `texte` requis.", true);
        return contenuTexte(await outilEnvoyerMessage(io, owner, a.data));
      }
      case "marquer_comme_lu": {
        const a = argsMarquer.safeParse(args);
        if (!a.success) return contenuTexte("Paramètre `conversation` manquant.", true);
        return contenuTexte(await outilMarquerCommeLu(owner, a.data.conversation));
      }
      default:
        return null; // outil inconnu → erreur JSON-RPC côté appelant
    }
  } catch (e) {
    console.error("[mcp] outil en échec :", e instanceof Error ? e.message : e);
    return contenuTexte("Une erreur est survenue côté serveur.", true);
  }
}

async function traiter(io: Server, owner: User, rpc: JsonRpcRequest) {
  const id = rpc.id ?? null;
  switch (rpc.method) {
    case "initialize":
      return reponse(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: "murgatchat", version: "1.0.0" },
        instructions:
          "Chat de l'équipe. Écoute d'abord lister_non_lus, lis les conversations, " +
          "réponds en te faisant confirmer avant d'envoyer, puis marque comme lu.",
      });
    case "tools/list":
      return reponse(id, { tools: OUTILS });
    case "tools/call": {
      const result = await appelerOutil(io, owner, rpc.params);
      if (result === null) return erreur(id, -32602, "Outil inconnu.");
      return reponse(id, result);
    }
    case "ping":
      return reponse(id, {});
    default:
      return erreur(id, -32601, `Méthode inconnue : ${rpc.method}`);
  }
}

// POST /mcp : une requête JSON-RPC (ou une notification sans `id`). Les
// notifications (ex. notifications/initialized) ne reçoivent pas de corps (202).
router.post("/", requireMcpToken, async (req, res) => {
  const owner = await compteProprietaire();
  if (!owner) return res.status(503).json({ error: "mcp_account_unavailable" });

  const rpc = req.body as JsonRpcRequest;
  if (!rpc || typeof rpc !== "object" || Array.isArray(rpc)) {
    return res.status(400).json(erreur(null, -32600, "Requête JSON-RPC invalide."));
  }
  // Une notification n'a pas d'`id` : rien à renvoyer.
  if (rpc.id === undefined || rpc.id === null) {
    if (typeof rpc.method === "string" && rpc.method.startsWith("notifications/")) {
      return res.status(202).end();
    }
  }
  const out = await traiter(req.io, owner, rpc);
  res.json(out);
});

// Le serveur n'offre pas de flux SSE initié côté serveur : conforme au transport
// Streamable HTTP, GET et DELETE répondent 405 (pas de session à gérer).
const methodeNonAutorisee: RequestHandler = (_req, res) =>
  res.status(405).json({ error: "method_not_allowed" });
router.get("/", requireMcpToken, methodeNonAutorisee);
router.delete("/", requireMcpToken, methodeNonAutorisee);

export default router;
