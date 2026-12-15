// Pipeline → chat notifier. The support pipeline (claude-fix) calls
// POST /support/notify (see routes/support.js) when a PR is opened; this module
// posts that as an in-app message into a team channel so the team is notified
// without leaving MurgaChat.
//
// Optional, secret-gated: with no SUPPORT_NOTIFY_TOKEN the endpoint is disabled.
// Messages are authored by a dedicated bot user and reuse the normal message
// path (encrypted body + searchable plaintext), so they render like any message.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "./db.ts";
import { encryptBody } from "./crypto.ts";
import type { Prisma } from "@prisma/client";
import type { Server } from "socket.io";
import { serializeMessage, isMember, removeMember } from "./routes/channels.ts";

// Exporté : le panneau d'admin écarte ce compte technique (routes/auth.ts).
export const BOT_USERNAME = "claude";

// Comptes techniques des petites apps de la plateforme de déploiement, auteurs de
// leurs messages privés (routes/relais.ts) : `<app>@apps.murgatchat.local`, un
// domaine qu'aucune personne ni aucun compte Keycloak n'a. Comme le bot, ils ne
// se connectent jamais et n'apparaissent dans aucune liste de personnes.
export const APP_EMAIL_DOMAIN = "apps.murgatchat.local";

// Conversation d'une petite app avec un salarié (Channel.kind) : directe, figée à
// {compte de l'app, salarié}, et en lecture seule pour le salarié. L'app ne lit
// rien de ce qu'on y écrirait : un « ok, c'est validé » tapé là ne validerait
// rien. Ni message, ni réaction, ni réponse — on agit en ouvrant le lien.
export const APP_CHANNEL_KIND = "app";

/** Compte technique : le bot « Claude » ou le compte d'une petite app. */
export function isTechnicalAccount(u: { username: string; email: string }) {
  return u.username === BOT_USERNAME || u.email.endsWith(`@${APP_EMAIL_DOMAIN}`);
}

/**
 * Filtre Prisma des personnes : ni le bot, ni un compte d'app. Une fonction, pas
 * une constante : routes/channels.ts et ce module s'importent l'un l'autre.
 */
export function personWhere() {
  return {
    username: { not: BOT_USERNAME },
    NOT: { email: { endsWith: `@${APP_EMAIL_DOMAIN}` } },
  } satisfies Prisma.UserWhereInput;
}

function token() {
  return process.env.SUPPORT_NOTIFY_TOKEN || "";
}
function channelName() {
  return process.env.SUPPORT_NOTIFY_CHANNEL || "support-dev";
}
// Exporté : les groupes créés par un client antérieur (POST /channels/dm à
// plusieurs) ne doivent jamais rouvrir ce salon réservé aux admins.
export const supportChannelName = channelName;

export function notifyEnabled() {
  return Boolean(token());
}

// Constant-time comparison so the shared secret can't be guessed by timing.
export function tokenMatches(provided: string): boolean {
  const expected = token();
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// A dedicated, non-loginable author for pipeline messages. Exported: the
// Claude-expert bridge (routes/claude.ts) reuses the same bot identity.
export async function ensureBot() {
  let bot = await prisma.user.findUnique({ where: { username: BOT_USERNAME } });
  if (!bot) {
    bot = await prisma.user.create({
      data: {
        username: BOT_USERNAME,
        email: "claude-bot@murgatchat.local",
        displayName: "Claude",
        // Random, non-bcrypt hash → bcrypt.compare always fails, so the account
        // can never be logged into.
        passwordHash: randomBytes(24).toString("hex"),
        avatarColor: "#D97757",
      },
    });
  }
  return bot;
}

// The admin-only channel pipeline messages land in. Created on demand and kept
// PRIVATE so non-admins can't browse/join it (a public channel is listed by
// /channels/public and joinable via /channels/:id/join). Membership is
// reconciled to admins only on every notify: missing admins are added, and any
// non-admin is removed (rows from when this channel used to mirror every user;
// demotions are applied at once by leavePipelineChannel). So only admins ever
// see the support pipeline feed.
async function ensureChannel(io?: Server) {
  const name = channelName();
  let channel = await prisma.channel.findFirst({
    where: { name, isDirect: false },
  });
  if (!channel) {
    channel = await prisma.channel.create({
      data: {
        name,
        isPrivate: true,
        isDirect: false,
        description: "Notifications du pipeline de support (Claude). Réservé aux admins.",
      },
    });
  } else if (!channel.isPrivate) {
    // Existing channel from before this was admin-only: lock it down.
    channel = await prisma.channel.update({
      where: { id: channel.id },
      data: { isPrivate: true },
    });
  }

  const admins = await prisma.user.findMany({
    where: { isAdmin: true },
    select: { id: true },
  });
  const adminIds = new Set(admins.map((u) => u.id));
  const existing = await prisma.membership.findMany({
    where: { channelId: channel.id },
    select: { userId: true },
  });
  const have = new Set(existing.map((m) => m.userId));

  const toAdd = admins
    .filter((u) => !have.has(u.id))
    .map((u) => ({ userId: u.id, channelId: channel.id }));
  if (toAdd.length) {
    await prisma.membership.createMany({ data: toAdd, skipDuplicates: true });
  }

  // removeMember et non un simple deleteMany : leurs sockets doivent aussi
  // quitter la room, sinon elles recevraient le fil jusqu'à leur reconnexion.
  const toRemove = existing
    .filter((m) => !adminIds.has(m.userId))
    .map((m) => m.userId);
  for (const userId of toRemove) await removeMember(io, channel.id, userId);

  return channel;
}

// Un admin rétrogradé perd le salon du pipeline sur-le-champ, sans attendre la
// prochaine notification (seule à réconcilier les membres).
export async function leavePipelineChannel(io: Server | undefined, userId: string) {
  const channel = await prisma.channel.findFirst({
    where: { name: channelName(), isDirect: false },
  });
  if (channel && (await isMember(userId, channel.id))) {
    await removeMember(io, channel.id, userId);
  }
}

// Post `text` into an arbitrary channel as the bot, via the normal message path
// (encrypted body + searchable plaintext). Returns the serialized message +
// channel/author ids so the caller can broadcast it over Socket.IO.
export async function postBotMessage(channelId: string, text: string) {
  const bot = await ensureBot();
  const msg = await prisma.message.create({
    data: {
      channelId,
      authorId: bot.id,
      body: encryptBody(text),
      searchableBody: text,
      delivered: true,
    },
    include: {
      author: true,
      attachments: true,
      parent: { include: { author: true } },
    },
  });
  return { channelId, authorId: bot.id, serialized: serializeMessage(msg) };
}

// Post `text` into the team channel as the bot.
export async function postPipelineMessage(text: string, io?: Server) {
  const channel = await ensureChannel(io);
  return postBotMessage(channel.id, text);
}
