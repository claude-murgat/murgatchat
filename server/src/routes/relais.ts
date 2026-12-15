// Messages privés des petites apps de la plateforme de déploiement (dépôt
// Murgat-Ingenierie/deployer), par exemple « Facture Dupont, 1 240 €, à valider »
// avec le lien de la facture. Seul le relais de la plateforme (plateforme/relais-chat)
// appelle POST /relais/message, avec son propre secret (RELAIS_TOKEN, distinct de
// SUPPORT_NOTIFY_TOKEN) : il a déjà reconnu l'app, vérifié le message et compté les
// envois. Le chat revérifie tout, puis écrit en conversation directe au compte qui a
// exactement cette adresse, sous le compte technique de l'app (« factures »).
import { randomBytes, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import type { Request, RequestHandler } from "express";
import type { User } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db.ts";
import { encryptBody } from "../crypto.ts";
import { notifyMembers } from "../socket.ts";
import { APP_CHANNEL_KIND, APP_EMAIL_DOMAIN, isTechnicalAccount } from "../notify.ts";
import { CHANNEL_INCLUDE, serializeChannel, serializeMessage, unhideConversation } from "./channels.ts";

const router = Router();

const TEXTE_MAX = 500;
const LIEN_MAX = 500;

// Lus à chaque requête : un déploiement les pose sans changer le code.
function relaisToken() {
  return process.env.RELAIS_TOKEN || "";
}
// Domaine des apps (`apps.charlesmurgat.com`) : un lien ne mène qu'à l'app qui écrit,
// https://<app>.<domaine>/… Vide : aucun lien accepté.
function appsDomain() {
  return (process.env.RELAIS_APPS_DOMAIN || "").toLowerCase();
}

export function relaisEnabled() {
  return Boolean(relaisToken());
}

function tokenMatches(provided: string) {
  const expected = relaisToken();
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const requireRelaisToken: RequestHandler = (req, res, next) => {
  if (!relaisEnabled()) return res.status(503).json({ error: "relais_disabled" });
  const auth = req.headers.authorization || "";
  if (!tokenMatches(auth.startsWith("Bearer ") ? auth.slice(7) : "")) {
    return res.status(401).json({ error: "unauthorized" });
  }
  next();
};

const messageSchema = z.strictObject({
  app: z.string().regex(/^[a-z0-9][a-z0-9-]{0,40}$/),
  // Comparée en minuscules : le relais l'envoie ainsi, et le chat range les adresses
  // en minuscules (inscription, connexion Keycloak, rattrapage au démarrage).
  email: z
    .string()
    .max(254)
    .transform((s) => s.trim().toLowerCase())
    .pipe(z.string().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)),
  texte: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1).max(TEXTE_MAX)),
  lien: z.string().max(LIEN_MAX).optional(),
});

// Caractères invisibles ou de contrôle (catégories Unicode C*, séparateurs de ligne
// et de paragraphe), sauf le retour à la ligne : de quoi maquiller un texte.
const INVISIBLE = /(?!\n)[\p{C}\p{Zl}\p{Zp}]/u;
// Le seul lien d'un message est le champ `lien`, vérifié : rien qui ressemble à une
// adresse dans le texte (les clients rendent cliquables http(s)://… et www.…).
const ADRESSE = /:\/\/|\bwww\./i;

export function texteRefuse(texte: string): string | null {
  if (INVISIBLE.test(texte)) return "texte : caractère invisible ou de contrôle";
  if (ADRESSE.test(texte)) return "texte : pas d'adresse web, le lien va dans le champ lien";
  return null;
}

// Les clients rendent les messages en Markdown (web : react-markdown + GFM ; Android :
// markdown-it) : le texte d'une app s'affiche tel quel, sans gras, lien, image, titre,
// liste, tableau ni code. On échappe le strict nécessaire, pour que l'extrait des
// notifications push (le corps brut) reste lisible.
export function sansMarkdown(texte: string) {
  return texte
    .split("\n")
    .map((ligne) =>
      ligne
        .trim() // 4 espaces en tête = bloc de code
        .replace(/[\\`*_~[\]<>#|]/g, "\\$&")
        .replace(/&(?=#?[a-z0-9]+;)/gi, "\\&") // entités HTML (&lt; …)
        .replace(/^([-+=])/, "\\$1") // puce, titre souligné, trait
        .replace(/^(\d+)([.)])/, "$1\\$2") // liste numérotée
    )
    .join("\n");
}

// Le lien, s'il mène bien à l'app qui écrit : https, sans identifiants ni port, hôte
// exactement <app>.<domaine des apps>, pas vers /oauth2/ (connexion de la
// plateforme). Renvoie l'adresse normalisée, ou null.
export function lienVerifie(app: string, lien: string): string | null {
  const domaine = appsDomain();
  if (!domaine || !/^[A-Za-z0-9\-._~:/?#@!$&()*+,;=%]+$/.test(lien)) return null;
  const origine = `https://${app}.${domaine}`;
  const brut = lien.toLowerCase();
  if (!brut.startsWith(origine) || !["", "/", "?", "#"].includes(brut.charAt(origine.length))) {
    return null;
  }
  let url: URL;
  let chemin: string;
  try {
    url = new URL(lien);
    chemin = decodeURIComponent(url.pathname).toLowerCase();
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (url.hostname !== `${app}.${domaine}` || chemin.includes("oauth2")) return null;
  return url.href;
}

// Compte technique de l'app, créé au premier message : jamais connecté (empreinte
// qui n'est pas un hash bcrypt, aucun compte Keycloak), reconnu à son adresse.
async function compteApp(app: string): Promise<User> {
  const email = `${app}@${APP_EMAIL_DOMAIN}`;
  const existant = await prisma.user.findUnique({ where: { email } });
  if (existant) return existant;
  for (let n = 1; n <= 20; n++) {
    const base = `app-${app}`.slice(0, n === 1 ? 30 : 27);
    const username = n === 1 ? base : `${base}-${n}`;
    try {
      return await prisma.user.create({
        data: {
          email,
          username,
          displayName: app,
          passwordHash: randomBytes(24).toString("hex"),
          avatarColor: "#2E7D32",
        },
      });
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
      // Adresse prise : créé entre-temps par un envoi parallèle. Sinon, nom pris.
      const cree = await prisma.user.findUnique({ where: { email } });
      if (cree) return cree;
    }
  }
  throw new Error(`aucun nom de compte libre pour l'app ${app}`);
}

// La conversation directe entre l'app et la personne, créée au premier message.
// Deux envois simultanés vers la même personne attendent la même création.
const enCreation = new Map<string, Promise<string>>();

function conversation(req: Request, appId: string, userId: string) {
  const cle = `${appId}:${userId}`;
  let p = enCreation.get(cle);
  if (!p) {
    p = trouverOuCreer(req, appId, userId).finally(() => enCreation.delete(cle));
    enCreation.set(cle, p);
  }
  return p;
}

async function trouverOuCreer(req: Request, appId: string, userId: string) {
  const candidates = await prisma.channel.findMany({
    where: {
      isDirect: true,
      kind: APP_CHANNEL_KIND,
      AND: [{ memberships: { some: { userId: appId } } }, { memberships: { some: { userId } } }],
    },
    select: { id: true, _count: { select: { memberships: true } } },
  });
  const existante = candidates.find((c) => c._count.memberships === 2);
  if (existante) return existante.id;
  const channel = await prisma.channel.create({
    data: {
      isDirect: true,
      kind: APP_CHANNEL_KIND, // lecture seule pour le salarié (socket.ts, réactions)
      memberships: { create: [{ userId: appId }, { userId }] },
    },
    include: CHANNEL_INCLUDE,
  });
  // Comme POST /channels/dm : la personne la voit arriver sur tous ses appareils.
  req.io?.to(`user:${userId}`).emit("channel:created", serializeChannel(channel, userId));
  req.io?.in(`user:${userId}`).socketsJoin(`channel:${channel.id}`);
  return channel.id;
}

router.post("/message", requireRelaisToken, async (req, res) => {
  const parsed = messageSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: "invalid_payload" });
  const { app, email, texte, lien } = parsed.data;
  const refus = texteRefuse(texte);
  if (refus) return res.status(400).json({ error: "invalid_payload", detail: refus });
  let adresse: string | null = null;
  if (lien !== undefined) {
    adresse = lienVerifie(app, lien);
    if (!adresse) return res.status(400).json({ error: "invalid_payload", detail: "lien refusé" });
  }

  // Comparaison exacte (index unique), jamais de LIKE : une adresse = un compte.
  const destinataire = await prisma.user.findUnique({ where: { email } });
  if (!destinataire || destinataire.status !== "active" || isTechnicalAccount(destinataire)) {
    return res.status(404).json({ error: "unknown_recipient" });
  }

  try {
    const compte = await compteApp(app);
    const channelId = await conversation(req, compte.id, destinataire.id);
    const corps = adresse ? `${sansMarkdown(texte)}\n${adresse}` : sansMarkdown(texte);
    const msg = await prisma.message.create({
      data: {
        channelId,
        authorId: compte.id,
        body: encryptBody(corps),
        // La recherche porte sur le texte tel que l'app l'a écrit.
        searchableBody: adresse ? `${texte}\n${adresse}` : texte,
        delivered: true,
      },
      include: { author: true, attachments: true, parent: { include: { author: true } } },
    });
    const serialized = serializeMessage(msg);
    if (req.io) {
      req.io.to(`channel:${channelId}`).emit("message:new", serialized);
      await unhideConversation(req.io, channelId);
      await notifyMembers(req.io, channelId, compte.id, serialized);
    }
    console.log(`[relais] ${app} → compte ${destinataire.id} : envoyé`);
    res.json({ ok: true });
  } catch (e) {
    console.error("[relais] échec :", e instanceof Error ? e.message : e);
    res.status(500).json({ error: "relais_failed" });
  }
});

export default router;
