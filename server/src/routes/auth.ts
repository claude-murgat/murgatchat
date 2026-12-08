import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import type { Invitation, Prisma, User } from "@prisma/client";
import type { Server } from "socket.io";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.ts";
import { signToken, requireAuth } from "../auth.ts";
import { broadcastMembers, ensureSelfDm, syncSalonAdminsOf } from "./channels.ts";
import { sendInvitationEmail, sendPasswordResetEmail, inviteLink } from "../mail.ts";
import { getVapidPublicKey } from "../webpush.ts";
import { verifyReadToken } from "../pushReadToken.ts";
import { revokeUserSessions } from "../socket.ts";
import { purgeUser } from "../userPurge.ts";
import { BOT_USERNAME, leavePipelineChannel } from "../notify.ts";
import { passwordLoginEnabled } from "../sso.ts";

const router = Router();

const palette = [
  "#4A154B", "#1264A3", "#2BAC76", "#E01E5A",
  "#ECB22E", "#36C5F0", "#8E44AD", "#16A085",
];

// Création d'un compte, commune à l'inscription (/auth/register) et à la
// première connexion Keycloak (routes/sso.ts). `db` peut être une transaction.
// `bootstrap` = premier compte de la base : admin ET propriétaire.
// `lastLoginMethod` null : pas encore de connexion (Keycloak la note à
// l'échange du code, quand une session est vraiment ouverte).
export function createAccount(
  db: Prisma.TransactionClient,
  data: {
    email: string;
    username: string;
    displayName: string;
    passwordHash: string | null;
    keycloakSub?: string;
    isAdmin?: boolean;
    lastLoginMethod: "password" | "keycloak" | null;
  },
  bootstrap: boolean
) {
  const { isAdmin, ...rest } = data;
  return db.user.create({
    data: {
      ...rest,
      avatarColor: palette[Math.floor(Math.random() * palette.length)],
      // Les comptes suivants (invitation, Keycloak) sont de simples membres,
      // sauf rôle d'admin donné par Keycloak.
      isAdmin: bootstrap || !!isAdmin,
      isOwner: bootstrap,
      lastLoginAt: rest.lastLoginMethod ? new Date() : null,
    },
  });
}

// Ce qui suit la création d'un compte, HORS transaction (diffusion temps réel) :
// « Général », puis « Mes notes » d'office.
export async function welcomeAccount(io: Server | null | undefined, userId: string) {
  const def = await prisma.channel.findFirst({ where: { isDefault: true } });
  if (def) {
    await prisma.membership
      .create({ data: { userId, channelId: def.id } })
      .catch(() => {});
    await broadcastMembers(io, def.id);
  }
  // « Mes notes » d'office, après « Général » qui reste sa première conversation.
  await ensureSelfDm(io, userId);
}

// Connexion par mot de passe coupée depuis le panneau d'admin (Keycloak seul,
// routes/sso.ts) : tout ce qui crée, vérifie ou réinitialise un mot de passe est
// refusé. Sans Keycloak configuré, toujours permise (voir passwordLoginEnabled).
async function requirePasswordLogin(_req: Request, res: Response, next: NextFunction) {
  if (!(await passwordLoginEnabled())) {
    return res.status(403).json({ error: "password_login_disabled" });
  }
  next();
}

// User-facing messages are in French and specific: on a validation failure the
// client extracts them from the flatten() payload and shows them as-is, so a
// vague "Invalid" would just confuse the user (e.g. a space in the username).
const registerSchema = z.object({
  // Lowercased too: emails are de-facto case-insensitive; storing them normalized
  // lets the @unique constraint dedupe case-variants and login match exactly.
  email: z
    .string()
    .trim()
    .email({ message: "Adresse e-mail invalide." })
    .transform((s) => s.toLowerCase()),
  // Lowercased so the handle is case-insensitive everywhere: the @unique
  // constraint then enforces case-insensitive uniqueness, and login can match
  // on an exact (lowercased) value — no ILIKE/wildcard surprises.
  username: z
    .string()
    .trim()
    .min(2, { message: "Le nom d'utilisateur doit faire au moins 2 caractères." })
    .max(30, { message: "Le nom d'utilisateur ne peut pas dépasser 30 caractères." })
    .regex(/^[a-zA-Z0-9_.-]+$/, {
      message:
        "Le nom d'utilisateur ne peut contenir que des lettres, chiffres, points, tirets et underscores — sans espace ni accent.",
    })
    .transform((s) => s.toLowerCase()),
  displayName: z
    .string()
    .trim()
    .min(1, { message: "Le nom affiché est requis." })
    .max(60, { message: "Le nom affiché ne peut pas dépasser 60 caractères." }),
  password: z
    .string()
    .min(6, { message: "Le mot de passe doit faire au moins 6 caractères." })
    .max(200, { message: "Le mot de passe est trop long (200 caractères maximum)." }),
  token: z.string().optional(), // invitation token
});

router.post("/register", requirePasswordLogin, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { email, username, displayName, password, token: inviteToken } = parsed.data;

  // Bootstrap: the very first account (empty DB) is created without an invitation
  // and becomes admin. Everyone else needs a valid invitation.
  const isBootstrap = (await prisma.user.count()) === 0;

  let invitation = null;
  if (!isBootstrap) {
    if (!inviteToken) return res.status(403).json({ error: "invitation_required" });
    invitation = await prisma.invitation.findUnique({ where: { token: inviteToken } });
    if (!invitation || invitation.acceptedAt) {
      return res.status(403).json({ error: "invalid_invitation" });
    }
    if (invitation.expiresAt < new Date()) {
      return res.status(403).json({ error: "invitation_expired" });
    }
    if (invitation.email.toLowerCase() !== email.toLowerCase()) {
      return res.status(403).json({ error: "invitation_email_mismatch" });
    }
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { username }] },
  });
  if (existing) return res.status(409).json({ error: "email_or_username_taken" });

  const passwordHash = await bcrypt.hash(password, 10);
  // Bootstrap = first account on a fresh deploy = admin AND owner.
  // Subsequent accounts (registered via invitation) are plain members.
  const user = await createAccount(
    prisma,
    { email, username, displayName, passwordHash, lastLoginMethod: "password" },
    isBootstrap
  );

  if (invitation) {
    await prisma.invitation.update({
      where: { id: invitation.id },
      data: { acceptedAt: new Date() },
    });
  }

  await welcomeAccount(req.io, user.id);

  const authToken = signToken(user);
  res.json({ token: authToken, user: accountUser(user) });
});

const loginSchema = z.object({
  emailOrUsername: z.string().trim().min(1),
  password: z.string().min(1),
});

router.post("/login", requirePasswordLogin, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { emailOrUsername, password } = parsed.data;

  // Both email and username are stored lowercased → match case-insensitively.
  const id = emailOrUsername.toLowerCase();
  const user = await prisma.user.findFirst({
    where: { OR: [{ email: id }, { username: id }] },
  });
  // Compte sans mot de passe local (créé par Keycloak) : même erreur.
  if (!user || !user.passwordHash) return res.status(401).json({ error: "invalid_credentials" });

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: "invalid_credentials" });
  // Soft-deleted account: same error as a wrong password (no enumeration).
  if (user.status === "disabled") return res.status(401).json({ error: "invalid_credentials" });

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date(), lastLoginMethod: "password" },
  });
  const token = signToken(updated);
  res.json({ token, user: accountUser(updated) });
});

router.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId } });
  if (!user) return res.status(404).json({ error: "not_found" });
  res.json({ user: accountUser(user) });
});

// Profile update: change displayName and/or password. Password change requires
// the current password (defence-in-depth against a stolen session/token).
const profileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(60).optional(),
    currentPassword: z.string().min(1).optional(),
    newPassword: z.string().min(6).max(200).optional(),
  })
  .refine((d) => d.displayName !== undefined || d.newPassword !== undefined, {
    message: "no_changes",
  })
  .refine((d) => !d.newPassword || !!d.currentPassword, {
    path: ["currentPassword"],
    message: "current_password_required",
  });

router.patch("/me", requireAuth, async (req, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { displayName, currentPassword, newPassword } = parsed.data;

  const user = await prisma.user.findUnique({ where: { id: req.userId } });
  if (!user) return res.status(404).json({ error: "not_found" });

  const data: Prisma.UserUpdateInput = {};
  if (displayName !== undefined) data.displayName = displayName;
  if (newPassword) {
    // Le nom affiché reste modifiable quand la connexion par mot de passe est
    // coupée ; le mot de passe, non.
    if (!(await passwordLoginEnabled())) {
      return res.status(403).json({ error: "password_login_disabled" });
    }
    // Pas de mot de passe local (compte créé par Keycloak) : rien à comparer.
    // `currentPassword` est forcément renseigné ici : le refine du schéma impose
    // `!d.newPassword || !!d.currentPassword`. TypeScript ne peut pas relier les
    // deux champs, d'où l'assertion (aucun effet à l'exécution).
    const ok =
      !!user.passwordHash && (await bcrypt.compare(currentPassword as string, user.passwordHash));
    if (!ok) return res.status(403).json({ error: "invalid_current_password" });
    data.passwordHash = await bcrypt.hash(newPassword, 10);
  }
  const updated = await prisma.user.update({ where: { id: user.id }, data });
  res.json({ user: accountUser(updated) });
});

// --- Password reset ---------------------------------------------------------
// Anti-enumeration: forgot-password ALWAYS returns 200 regardless of whether
// the account exists. The reset row + email are only created/sent if it does.
const RESET_TTL_MS = 60 * 60 * 1000;
const forgotSchema = z.object({ emailOrUsername: z.string().min(1) });

router.post("/forgot-password", requirePasswordLogin, async (req, res) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const id = parsed.data.emailOrUsername.trim();

  const user = await prisma.user.findFirst({
    where: { OR: [{ email: id.toLowerCase() }, { email: id }, { username: id.toLowerCase() }] },
  });
  if (user) {
    // Invalidate any pending reset for this user, then mint a new one.
    await prisma.passwordReset.deleteMany({
      where: { userId: user.id, usedAt: null },
    });
    const token = crypto.randomBytes(24).toString("hex");
    await prisma.passwordReset.create({
      data: {
        userId: user.id,
        token,
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
      },
    });
    try {
      await sendPasswordResetEmail({
        to: user.email,
        token,
        displayName: user.displayName,
      });
    } catch (e) {
      console.error("[reset] email send failed:", e instanceof Error ? e.message : e);
    }
  }
  res.json({ ok: true });
});

// Validate a reset token (public) — reveals only the masked email so the UI
// can confirm to the user "you're resetting alice@…" without leaking accounts.
router.get("/password-reset/:token", async (req, res) => {
  const row = await prisma.passwordReset.findUnique({
    where: { token: req.params.token },
    include: { user: true },
  });
  if (!row) return res.status(404).json({ valid: false, error: "not_found" });
  const expired = row.expiresAt < new Date();
  const used = !!row.usedAt;
  res.json({
    valid: !expired && !used,
    expired,
    used,
    email: row.user ? maskEmail(row.user.email) : null,
  });
});

const resetSchema = z.object({
  token: z.string().min(8),
  password: z.string().min(6).max(200),
});

router.post("/reset-password", requirePasswordLogin, async (req, res) => {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { token, password } = parsed.data;

  const row = await prisma.passwordReset.findUnique({ where: { token } });
  if (!row || row.usedAt) return res.status(403).json({ error: "invalid_token" });
  if (row.expiresAt < new Date()) return res.status(403).json({ error: "expired_token" });

  const passwordHash = await bcrypt.hash(password, 10);
  const [, , user] = await prisma.$transaction([
    prisma.passwordReset.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    // Defence in depth: invalidate any OTHER pending reset for this user.
    prisma.passwordReset.deleteMany({
      where: { userId: row.userId, usedAt: null, NOT: { id: row.id } },
    }),
    prisma.user.update({
      where: { id: row.userId },
      data: { passwordHash, lastLoginAt: new Date(), lastLoginMethod: "password" },
    }),
  ]);
  // Auto-login after a successful reset so the user lands in the app.
  const authToken = signToken(user);
  res.json({ token: authToken, user: accountUser(user) });
});

function maskEmail(email: string) {
  const [local, domain] = String(email).split("@");
  if (!domain) return email;
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}${local.length > 2 ? "***" : ""}@${domain}`;
}

router.post("/dnd", requireAuth, async (req, res) => {
  const { minutes } = req.body || {};
  let dndUntil = null;
  if (typeof minutes === "number" && minutes > 0) {
    dndUntil = new Date(Date.now() + minutes * 60_000);
  }
  const user = await prisma.user.update({
    where: { id: req.userId },
    data: { dndUntil },
  });
  res.json({ user: accountUser(user) });
});

router.post("/dnd-schedule", requireAuth, async (req, res) => {
  const { enabled, start, end } = req.body || {};
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (enabled && (!timeRe.test(start || "") || !timeRe.test(end || ""))) {
    return res.status(400).json({ error: "invalid_time" });
  }
  const user = await prisma.user.update({
    where: { id: req.userId },
    data: {
      dndScheduleEnabled: !!enabled,
      dndStart: enabled ? start : null,
      dndEnd: enabled ? end : null,
    },
  });
  res.json({ user: accountUser(user) });
});

router.post("/push-token", requireAuth, async (req, res) => {
  const { token, platform } = req.body || {};
  if (typeof token !== "string" || !token.trim()) {
    return res.status(400).json({ error: "invalid_token" });
  }
  await prisma.pushToken.upsert({
    where: { token },
    update: { userId: req.userId, platform: platform || "android" },
    create: { token, userId: req.userId, platform: platform || "android" },
  });
  res.json({ ok: true });
});

router.delete("/push-token", requireAuth, async (req, res) => {
  const { token } = req.body || {};
  if (token) {
    await prisma.pushToken.deleteMany({ where: { token, userId: req.userId } });
  }
  res.json({ ok: true });
});

// ── Web Push (browser PWA, including iOS Safari) ──────────────────────────
// Same lifecycle as native push tokens: clients subscribe at login (or when
// permission is granted), unsubscribe at logout. Sends are gated identically
// in notifyMembers (DnD, niveau de notification du salon).
//
// Public endpoint — the VAPID public key is required by the client to call
// pushManager.subscribe(). It's safe to expose (the private key stays server-side).
router.get("/web-push/vapid-public-key", (_req, res) => {
  res.json({ publicKey: getVapidPublicKey() });
});

router.post("/web-push/subscribe", requireAuth, async (req, res) => {
  const { endpoint, keys, userAgent, oldEndpoint } = req.body || {};
  if (
    typeof endpoint !== "string" ||
    !endpoint.startsWith("https://") ||
    typeof keys?.p256dh !== "string" ||
    typeof keys?.auth !== "string"
  ) {
    return res.status(400).json({ error: "invalid_subscription" });
  }
  // If the browser rotated the endpoint (pushsubscriptionchange), tidy up the
  // old row first so we don't leak.
  if (typeof oldEndpoint === "string" && oldEndpoint && oldEndpoint !== endpoint) {
    await prisma.webPushSubscription
      .deleteMany({ where: { endpoint: oldEndpoint } })
      .catch(() => {});
  }
  await prisma.webPushSubscription.upsert({
    where: { endpoint },
    update: {
      userId: req.userId,
      p256dh: keys.p256dh,
      auth: keys.auth,
      userAgent: typeof userAgent === "string" ? userAgent.slice(0, 500) : null,
    },
    create: {
      userId: req.userId,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      userAgent: typeof userAgent === "string" ? userAgent.slice(0, 500) : null,
    },
  });
  res.json({ ok: true });
});

router.delete("/web-push/subscribe", requireAuth, async (req, res) => {
  const { endpoint } = req.body || {};
  if (typeof endpoint === "string" && endpoint) {
    await prisma.webPushSubscription.deleteMany({
      where: { endpoint, userId: req.userId },
    });
  }
  res.json({ ok: true });
});

// Les messages désignés par ces jetons de push ont-ils été lus depuis ? Appelé
// par le service worker quand un push arrive — parfois des heures après son
// envoi — pour ne pas afficher un message déjà lu sur un autre appareil, et
// effacer les notifications devenues caduques. Public : le service worker n'a
// pas le JWT ; chaque jeton, signé, ne vaut que pour son message et son
// destinataire (cf. pushReadToken.ts). Réponse alignée sur `tokens` :
// true = lu, false = non lu, null = jeton invalide (le client affiche alors).
const READ_STATE_MAX_TOKENS = 50;
// Au-delà du TTL des pushs (24 h, webpush.ts), la valeur ne peut être qu'erronée.
const PUSH_DELAY_LOG_MAX_MS = 2 * 86_400_000;
router.post("/web-push/read-state", async (req, res) => {
  const tokens: unknown[] = Array.isArray(req.body?.tokens)
    ? req.body.tokens.slice(0, READ_STATE_MAX_TOKENS)
    : [];
  const claims = tokens.map(verifyReadToken);
  const valid = claims.filter((c) => c !== null);
  // Délai réel entre l'envoi du message et son arrivée sur l'appareil, seule
  // mesure possible de ce qui se passe après le service push (FCM, Doze). Jamais
  // journalisé sans jeton valide : la route est ouverte, le journal ne doit pas
  // pouvoir être rempli de l'extérieur.
  const delay = req.body?.pushDelayMs;
  if (valid.length && typeof delay === "number" && delay >= 0 && delay < PUSH_DELAY_LOG_MAX_MS) {
    console.log(`[push] delivered after ${Math.round(delay)} ms`);
  }
  const memberships = valid.length
    ? await prisma.membership.findMany({
        where: { OR: valid.map(({ userId, channelId }) => ({ userId, channelId })) },
        select: { userId: true, channelId: true, lastReadAt: true },
      })
    : [];
  const lastReadAt = new Map(
    memberships.map((m) => [`${m.userId}:${m.channelId}`, m.lastReadAt.getTime()])
  );
  const read = claims.map((c) => {
    if (!c) return null;
    const at = lastReadAt.get(`${c.userId}:${c.channelId}`);
    // Plus membre du salon (quitté, retiré, compte supprimé) : rien à montrer.
    if (at === undefined) return true;
    return at >= c.createdAt;
  });
  res.json({ read });
});

// `requireAdmin` pose `req.adminUser`, propriété absente de l'augmentation
// globale d'Express (src/types/express.d.ts) : on l'exprime localement, en
// intersection avec le `Request` du point d'appel. Elle est déclarée non
// optionnelle pour la même raison que `userId` là-bas — toutes les routes qui la
// lisent passent par `requireAdmin`.
type AdminExtras = { adminUser: User };

// Exporté : les routes d'admin de la connexion Keycloak (routes/sso.ts).
export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.isAdmin) return res.status(403).json({ error: "admin_required" });
  // Back-compat with older code that read req.adminUser.
  (req as typeof req & AdminExtras).adminUser = req.user;
  next();
}

function requireOwner(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.isOwner) return res.status(403).json({ error: "owner_required" });
  next();
}

const inviteSchema = z.object({ email: z.string().email() });
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Admin-only: create an invitation for an email and send it (link + code).
// Connexion par mot de passe coupée (Keycloak seul) : refusé, l'invitation ne
// mènerait qu'à une inscription par mot de passe elle-même refusée ; les
// comptes viennent alors de Keycloak (première connexion).
router.post("/invitations", requireAuth, requireAdmin, requirePasswordLogin, async (req, res) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const email = parsed.data.email.toLowerCase();

  if (await prisma.user.findUnique({ where: { email } })) {
    return res.status(409).json({ error: "already_registered" });
  }
  // Replace any prior pending invitation for the same email.
  await prisma.invitation.deleteMany({ where: { email, acceptedAt: null } });

  const token = crypto.randomBytes(16).toString("hex");
  const inv = await prisma.invitation.create({
    data: {
      email,
      token,
      invitedBy: req.userId,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    },
  });

  let emailSent = false;
  try {
    ({ sent: emailSent } = await sendInvitationEmail({
      to: email,
      token,
      inviterName: (req as typeof req & AdminExtras).adminUser.displayName,
    }));
  } catch (e) {
    console.error("[invitations] email send failed:", e instanceof Error ? e.message : e);
  }
  res.json({ invitation: serializeInvitation(inv), token, link: inviteLink(token), emailSent });
});

// Admin-only: list invitations.
router.get("/invitations", requireAuth, requireAdmin, async (_req, res) => {
  const invitations = await prisma.invitation.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  res.json({ invitations: invitations.map(serializeInvitation) });
});

// Public: validate a token + reveal the invited email so the register form can prefill.
router.get("/invitations/:token", async (req, res) => {
  const inv = await prisma.invitation.findUnique({ where: { token: req.params.token } });
  if (!inv) return res.status(404).json({ error: "not_found" });
  const expired = inv.expiresAt < new Date();
  const accepted = !!inv.acceptedAt;
  res.json({ email: inv.email, valid: !expired && !accepted, expired, accepted });
});

// --- Admin panel: list users + manage roles + soft delete + transfer ownership

// Admin-only: list all users (with role + status) for the admin panel.
// Admin-only: paginated user list with optional case-insensitive search
// (matches displayName / username / email; OR-combined). `pageSize` is
// clamped to [1, 100] so a misbehaving client can't ask for everything.
router.get("/users", requireAuth, requireAdmin, async (req, res) => {
  // Express type `req.query.*` très largement (string | tableau | objet imbriqué) ;
  // l'assertion se contente de refléter le cas nominal, `parseInt` renvoyant NaN
  // — donc la valeur par défaut — pour tout le reste, exactement comme avant.
  const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string, 10) || 50));
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

  // Le bot (compte technique, jamais connecté) n'a rien à faire ici : le
  // désactiver, le promouvoir ou lui céder la propriété n'aurait aucun sens.
  const where: Prisma.UserWhereInput = {
    username: { not: BOT_USERNAME },
    ...(q
      ? {
          OR: [
            { displayName: { contains: q, mode: "insensitive" } },
            { username: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ isOwner: "desc" }, { isAdmin: "desc" }, { displayName: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  res.json({
    users: users.map(accountUser),
    total,
    page,
    pageSize,
    hasMore: page * pageSize < total,
  });
});

const userPatchSchema = z
  .object({
    isAdmin: z.boolean().optional(),
    status: z.enum(["active", "disabled"]).optional(),
  })
  .refine((d) => d.isAdmin !== undefined || d.status !== undefined, {
    message: "no_changes",
  });

// Admin-only: change a user's role/status with field-level permission checks.
//   - isAdmin: owner only (and never targets the owner herself; promote/revoke)
//   - status:  admin can disable a plain member; owner is required to disable
//              another admin; owner cannot be disabled or revoked at all
//              (must transfer ownership first).
router.patch("/users/:id", requireAuth, requireAdmin, async (req, res) => {
  const parsed = userPatchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { isAdmin, status } = parsed.data;

  // Les middlewares de cette route sont typés avec le `Request` par défaut, ce qui
  // fait retomber `req.params` sur l'index signature `ParamsDictionary`
  // (`string | string[]`) au lieu du `{ id: string }` déduit du chemin. Un segment
  // `:id` ne produit jamais de tableau côté Express, d'où l'assertion.
  const target = await prisma.user.findUnique({ where: { id: req.params.id as string } });
  if (!target) return res.status(404).json({ error: "not_found" });

  // `requireAuth` + `requireAdmin` garantissent `req.user` sur cette route.
  const me = req.user!;
  if (target.isOwner) {
    return res.status(403).json({ error: "owner_protected" });
  }

  const data: Prisma.UserUpdateInput = {};

  if (isAdmin !== undefined) {
    if (!me.isOwner) return res.status(403).json({ error: "owner_required" });
    if (target.id === me.id) return res.status(403).json({ error: "self_demote_forbidden" });
    data.isAdmin = isAdmin;
    // Demoting an admin to member: also clears their admin if they have it.
  }

  if (status !== undefined) {
    if (status === "disabled") {
      // Can't disable an admin unless you're the owner.
      if (target.isAdmin && !me.isOwner) {
        return res.status(403).json({ error: "owner_required_for_admin" });
      }
      if (target.id === me.id) return res.status(403).json({ error: "self_disable_forbidden" });
    }
    data.status = status;
  }

  const updated = await prisma.user.update({ where: { id: target.id }, data });
  // Ses requêtes HTTP et ses reconnexions sont refusées dès maintenant
  // (authenticate relit le statut) ; restent les sockets déjà ouvertes, que rien
  // ne revérifie — sans cette coupure, le compte continuerait à recevoir et envoyer.
  if (status === "disabled") revokeUserSessions(req.io, updated.id, "disabled");
  // Un compte désactivé n'est plus admin de ses salons, un compte réactivé le
  // redevient : là où il n'en reste aucun actif, le plus ancien membre actif l'est.
  if (status !== undefined && status !== target.status) {
    await syncSalonAdminsOf(req.io, updated.id);
  }
  // Rétrogradé : le salon du pipeline (réservé aux admins) lui est retiré tout de suite.
  if (isAdmin === false) await leavePipelineChannel(req.io, updated.id);
  res.json({ user: accountUser(updated) });
});

// Admin-only: PERMANENT deletion — same permissions as disabling, of which it is
// the second step: only an already-disabled account can be deleted, so an
// irreversible purge always takes two distinct actions. What goes away (and what
// survives) is detailed in userPurge.ts.
router.delete("/users/:id", requireAuth, requireAdmin, async (req, res) => {
  // Même assertion que pour PATCH /users/:id (voir plus haut).
  const target = await prisma.user.findUnique({ where: { id: req.params.id as string } });
  if (!target) return res.status(404).json({ error: "not_found" });

  // `requireAuth` + `requireAdmin` garantissent `req.user` sur cette route.
  const me = req.user!;
  if (target.isOwner) return res.status(403).json({ error: "owner_protected" });
  if (target.id === me.id) return res.status(403).json({ error: "self_delete_forbidden" });
  // Auteur des réponses des experts Claude et du fil du pipeline : le supprimer
  // effacerait toutes ces conversations.
  if (target.username === BOT_USERNAME) return res.status(403).json({ error: "bot_protected" });
  if (target.isAdmin && !me.isOwner) {
    return res.status(403).json({ error: "owner_required_for_admin" });
  }
  if (target.status !== "disabled") return res.status(409).json({ error: "must_disable_first" });

  await purgeUser(req.io, target.id, me.id);
  res.json({ ok: true });
});

const transferSchema = z.object({ targetUserId: z.string().min(1) });

// Owner-only: hand ownership to another user. The previous owner stays admin
// (per the product decision; never silently demoted to a plain member). The
// new owner is also forced to admin so they can use admin tools immediately.
router.post("/transfer-ownership", requireAuth, requireOwner, async (req, res) => {
  const parsed = transferSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { targetUserId } = parsed.data;
  // `requireAuth` + `requireOwner` garantissent `req.user` sur cette route.
  const me = req.user!;

  if (targetUserId === me.id) return res.status(400).json({ error: "already_owner" });
  const target = await prisma.user.findUnique({ where: { id: targetUserId } });
  if (!target) return res.status(404).json({ error: "not_found" });
  if (target.status === "disabled") return res.status(400).json({ error: "target_disabled" });

  // Atomic swap so the database is never momentarily without an owner.
  const [, newOwner] = await prisma.$transaction([
    prisma.user.update({
      where: { id: me.id },
      data: { isOwner: false, isAdmin: true },
    }),
    prisma.user.update({
      where: { id: target.id },
      data: { isOwner: true, isAdmin: true },
    }),
  ]);
  res.json({ newOwner: accountUser(newOwner) });
});

// Self-heal an existing deployment where someone is admin but nobody is owner.
// Promotes the oldest admin (createdAt asc) to owner. No-op on a healthy DB.
// Called at startup so an alpha that pre-dates User.isOwner gets fixed silently.
export async function ensureOwner() {
  const owner = await prisma.user.findFirst({ where: { isOwner: true } });
  if (owner) return owner;
  const firstAdmin = await prisma.user.findFirst({
    where: { isAdmin: true },
    orderBy: { createdAt: "asc" },
  });
  if (!firstAdmin) return null;
  return prisma.user.update({
    where: { id: firstAdmin.id },
    data: { isOwner: true },
  });
}

// Self-heal: lowercase legacy mixed-case usernames AND emails so case-insensitive
// login works for accounts created before this rollout. Each field is
// collision-safe — if two accounts differ only by case on that field, neither is
// touched (an admin resolves it). A no-op once everything is already lowercase, so
// it's cheap to run each boot.
export async function ensureLowercaseIdentifiers() {
  const users = await prisma.user.findMany({
    select: { id: true, username: true, email: true },
  });
  const counts = { username: new Map<string, number>(), email: new Map<string, number>() };
  for (const u of users) {
    for (const field of ["username", "email"] as const) {
      const lc = u[field].toLowerCase();
      counts[field].set(lc, (counts[field].get(lc) || 0) + 1);
    }
  }
  let fixed = 0;
  for (const u of users) {
    const data: Prisma.UserUpdateInput = {};
    for (const field of ["username", "email"] as const) {
      const lc = u[field].toLowerCase();
      if (u[field] === lc) continue; // already normalized
      // La clé a forcément été comptée par la boucle précédente (mêmes `users`,
      // même `lc`), donc `get` ne peut pas renvoyer `undefined` ici.
      if ((counts[field].get(lc) as number) > 1) {
        console.warn(`[auth-ci] ${field} "${u[field]}" collides in lowercase — left as-is`);
        continue;
      }
      data[field] = lc;
    }
    if (Object.keys(data).length === 0) continue;
    try {
      await prisma.user.update({ where: { id: u.id }, data });
      fixed += 1;
    } catch (e) {
      console.warn(
        `[auth-ci] could not normalize user ${u.id}: ${e instanceof Error ? e.message : e}`
      );
    }
  }
  if (fixed) console.log(`[auth-ci] normalized ${fixed} user identifier(s) to lowercase`);
}

function serializeInvitation(inv: Invitation) {
  return {
    id: inv.id,
    email: inv.email,
    createdAt: inv.createdAt,
    expiresAt: inv.expiresAt,
    acceptedAt: inv.acceptedAt ?? null,
    pending: !inv.acceptedAt && new Date(inv.expiresAt) > new Date(),
    link: inviteLink(inv.token),
  };
}

// Ce que les AUTRES voient d'un compte : membres d'un salon, auteurs des
// messages, annuaire des sélecteurs de personnes (routes/channels.ts, users.ts).
export function publicUser(u: User) {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    displayName: u.displayName,
    avatarColor: u.avatarColor,
    status: u.status,
    isAdmin: u.isAdmin,
    isOwner: u.isOwner,
    dndUntil: u.dndUntil,
    dndScheduleEnabled: u.dndScheduleEnabled,
    dndStart: u.dndStart,
    dndEnd: u.dndEnd,
  };
}

// Ce que le titulaire du compte (et les admins) en voient — toutes les réponses
// de /auth/* : publicUser + l'état de connexion (bascule vers Keycloak). Jamais
// `keycloakSub` ni une empreinte ; et rien de tout ça chez les autres membres,
// pour qui « qui a encore un mot de passe » n'a pas à circuler.
export function accountUser(u: User) {
  return {
    ...publicUser(u),
    ssoLinked: u.keycloakSub !== null,
    hasPassword: u.passwordHash !== null,
    lastLoginAt: u.lastLoginAt,
    lastLoginMethod: u.lastLoginMethod,
  };
}

export default router;
