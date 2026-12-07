// Connexion Keycloak (SSO), montée sur /auth/sso (src/index.ts). Configuration
// et échanges avec Keycloak : src/sso.ts.
//
// Déroulé (modèle « courtier », le serveur est le seul client Keycloak) :
//   1. POST /start : le client (web, app de bureau, Android) donne son adresse
//      de retour et reçoit l'URL de Keycloak, un `loginId` et un `secret` —
//      ce dernier par l'API seulement, jamais via le navigateur ;
//   2. le navigateur passe par Keycloak, qui revient sur GET /callback
//      (KEYCLOAK_REDIRECT_URI, la seule adresse enregistrée chez Keycloak) ;
//   3. le serveur échange le code, vérifie les jetons, retrouve / relie / crée
//      le compte du chat, puis renvoie le navigateur vers l'adresse de retour
//      avec un code de résultat à usage unique (`sso_login` + `sso_code`) ;
//   4. POST /exchange : seul le client qui a le `secret` peut échanger ce code
//      contre la session habituelle du chat (même réponse que /auth/login).
import { Router } from "express";
import type { Response } from "express";
import type { Server } from "socket.io";
import type { Prisma, User } from "@prisma/client";
import crypto from "node:crypto";
import { prisma } from "../db.ts";
import { signToken, requireAuth } from "../auth.ts";
import { checkContract } from "../contractCheck.ts";
import { BOT_USERNAME } from "../notify.ts";
import { accountUser, createAccount, requireAdmin, welcomeAccount } from "./auth.ts";
import {
  SsoFailure,
  exchangeCode,
  hasAdminRole,
  hashMatches,
  keycloakDirectory,
  normalizeReturnTo,
  passwordLoginEnabled,
  pkceChallenge,
  randomToken,
  setPasswordLogin,
  sha256Hex,
  ssoConfig,
  withQuery,
} from "../sso.ts";
import type { KeycloakConfig, KeycloakIdentity, KeycloakUser } from "../sso.ts";
import {
  AuthResponseSchema,
  SsoConfigSchema,
  SsoDirectorySchema,
  SsoExchangeRequestSchema,
  SsoSettingsRequestSchema,
  SsoSettingsSchema,
  SsoStartRequestSchema,
  SsoStartResponseSchema,
} from "../../../shared/contracts.ts";
import type { KeycloakStatus, SsoDirectory } from "../../../shared/contracts.ts";

const router = Router();

// Une connexion lancée doit revenir de Keycloak dans les 10 min ; son code de
// résultat doit être échangé dans les 2 min. Les lignes expirées depuis plus
// d'une heure sont purgées au fil des POST /start.
const LOGIN_TTL_MS = 10 * 60_000;
const RESULT_TTL_MS = 2 * 60_000;
const PURGE_AFTER_MS = 60 * 60_000;

// GET /auth/sso/config (public) : l'écran de connexion décide quoi afficher.
router.get("/config", async (_req, res) => {
  const body = { enabled: ssoConfig() !== null, passwordLogin: await passwordLoginEnabled() };
  checkContract(SsoConfigSchema, body, "GET /auth/sso/config");
  res.json(body);
});

// POST /auth/sso/start (public).
router.post("/start", async (req, res) => {
  const cfg = ssoConfig();
  if (!cfg) return res.status(404).json({ error: "sso_disabled" });
  const parsed = SsoStartRequestSchema.safeParse(req.body);
  const returnTo = parsed.success
    ? normalizeReturnTo(parsed.data.returnTo, parsed.data.client)
    : null;
  if (!parsed.success || !returnTo) return res.status(400).json({ error: "invalid_return_to" });

  // Purge au fil de l'eau (index sur expiresAt) : pas de tâche planifiée.
  await prisma.ssoLogin.deleteMany({
    where: { expiresAt: { lt: new Date(Date.now() - PURGE_AFTER_MS) } },
  });
  const id = randomToken();
  const nonce = randomToken();
  const pkceVerifier = randomToken();
  const secret = randomToken();
  await prisma.ssoLogin.create({
    data: {
      id,
      nonce,
      pkceVerifier,
      returnTo,
      client: parsed.data.client,
      // Seule l'empreinte du secret est gardée : une fuite de la base ne
      // permet pas d'échanger un code.
      secretHash: sha256Hex(secret),
      expiresAt: new Date(Date.now() + LOGIN_TTL_MS),
    },
  });

  const url = new URL(cfg.authorizeUrl);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    scope: "openid profile email",
    state: id,
    nonce,
    code_challenge: pkceChallenge(pkceVerifier),
    code_challenge_method: "S256",
  }).toString();
  const body = { url: url.href, loginId: id, secret };
  checkContract(SsoStartResponseSchema, body, "POST /auth/sso/start");
  res.json(body);
});

// GET /auth/sso/callback : retour du navigateur depuis Keycloak.
router.get("/callback", async (req, res) => {
  // Ni l'adresse (code Keycloak) ni la page ne doivent fuiter ou rester en cache.
  res.set("Referrer-Policy", "no-referrer");
  res.set("Cache-Control", "no-store");
  // La seule page HTML de l'API (helmet y laisse la CSP à nginx, côté web) :
  // rien d'autre que son style en ligne.
  res.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  );

  const cfg = ssoConfig();
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const login = cfg && state ? await prisma.ssoLogin.findUnique({ where: { id: state } }) : null;
  const now = new Date();
  if (!cfg || !login || !login.pkceVerifier || login.consumedAt || login.expiresAt <= now) {
    return expiredPage(res);
  }
  // Un `state` ne sert qu'une fois : le vérificateur PKCE est vidé
  // atomiquement (un double retour concurrent n'en passe qu'un).
  const verifier = login.pkceVerifier;
  const claimed = await prisma.ssoLogin.updateMany({
    where: { id: login.id, pkceVerifier: verifier, expiresAt: { gt: now } },
    data: { pkceVerifier: "", expiresAt: new Date(now.getTime() + RESULT_TTL_MS) },
  });
  if (claimed.count !== 1) return expiredPage(res);

  const back = (params: Record<string, string>) =>
    res.redirect(302, withQuery(login.returnTo, { sso_login: login.id, ...params }));
  const fail = async (reason: string) => {
    await prisma.ssoLogin
      .update({ where: { id: login.id }, data: { error: reason } })
      .catch(() => {});
    back({ sso_error: reason });
  };

  const kcError = typeof req.query.error === "string" ? req.query.error : null;
  const code = typeof req.query.code === "string" ? req.query.code : "";
  if (kcError === "access_denied") return fail("cancelled");
  if (kcError || !code) {
    // Valeur venue de l'adresse : assainie avant d'aller au journal.
    const shown = (kcError || "no code").replace(/[^\w .-]/g, "").slice(0, 64);
    console.warn(`[sso] callback: Keycloak error (${shown})`);
    return fail("server_error");
  }

  try {
    const identity = await exchangeCode(cfg, code, verifier, login.nonce);
    const user = await resolveUser(req.io, cfg, identity);
    const resultCode = randomToken();
    await prisma.ssoLogin.update({
      where: { id: login.id },
      data: {
        codeHash: sha256Hex(resultCode),
        userId: user.id,
        expiresAt: new Date(Date.now() + RESULT_TTL_MS),
      },
    });
    back({ sso_code: resultCode });
  } catch (e) {
    if (e instanceof SsoFailure) {
      console.warn(`[sso] login refused: ${e.reason}`);
      return fail(e.reason);
    }
    // Jamais de jeton, de code ni de secret dans ces messages (voir exchangeCode).
    console.error("[sso] callback failed:", e instanceof Error ? e.message : e);
    return fail("server_error");
  }
});

// POST /auth/sso/exchange (public) : code de résultat → session du chat.
router.post("/exchange", async (req, res) => {
  const invalid = () => res.status(400).json({ error: "invalid_code" });
  const parsed = SsoExchangeRequestSchema.safeParse(req.body);
  if (!parsed.success) return invalid();
  const { loginId, code, secret } = parsed.data;

  const row = await prisma.ssoLogin.findUnique({ where: { id: loginId } });
  // Les deux empreintes sont toujours comparées, en temps constant.
  const secretOk = hashMatches(secret, row?.secretHash);
  const codeOk = hashMatches(code, row?.codeHash);
  const now = new Date();
  if (!row || !secretOk || !codeOk || !row.userId || row.error || row.consumedAt) return invalid();
  if (row.expiresAt <= now) return invalid();
  // Usage unique, même sous des échanges concurrents.
  const consumed = await prisma.ssoLogin.updateMany({
    where: { id: row.id, consumedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now },
  });
  if (consumed.count !== 1) return invalid();

  // Désactivé entre-temps : pas de session.
  const user = await prisma.user.findUnique({ where: { id: row.userId } });
  if (!user || user.status === "disabled") return invalid();
  const body = { token: signToken(user), user: accountUser(user) };
  checkContract(AuthResponseSchema, body, "POST /auth/sso/exchange");
  res.json(body);
});

// GET /auth/sso/directory (admin) : chaque compte du chat face à l'annuaire
// Keycloak, pour repérer qui n'a pas encore de compte Keycloak avant de couper
// la connexion par mot de passe.
router.get("/directory", requireAuth, requireAdmin, async (req, res) => {
  const refresh = req.query.refresh === "1" || req.query.refresh === "true";
  const [users, dir] = await Promise.all([
    prisma.user.findMany({
      where: { username: { not: BOT_USERNAME } },
      orderBy: [{ displayName: "asc" }],
    }),
    keycloakDirectory(refresh),
  ]);

  let statusOf: (u: User) => KeycloakStatus;
  if (!dir.available) {
    statusOf = (u) => (u.keycloakSub ? "linked" : "unknown");
  } else {
    const trust = !!ssoConfig()?.trustUnverifiedEmail;
    const byId = new Map(dir.users.map((k) => [k.id, k]));
    const byEmail = new Map<string, KeycloakUser>();
    for (const k of dir.users) if (k.email && !byEmail.has(k.email)) byEmail.set(k.email, k);
    statusOf = (u) => {
      const kc = (u.keycloakSub ? byId.get(u.keycloakSub) : undefined) ?? byEmail.get(u.email.toLowerCase());
      if (!kc) return "missing";
      if (!kc.enabled) return "disabled";
      if (kc.id === u.keycloakSub) return "linked";
      return kc.emailVerified || trust ? "found" : "unverified";
    };
  }

  const body: SsoDirectory = {
    available: dir.available,
    ...(dir.available ? {} : { reason: dir.reason }),
    users: users.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      email: u.email,
      status: u.status,
      isAdmin: u.isAdmin,
      keycloak: statusOf(u),
      lastLoginAt: u.lastLoginAt,
      lastLoginMethod: u.lastLoginMethod as SsoDirectory["users"][number]["lastLoginMethod"],
    })),
  };
  checkContract(SsoDirectorySchema, body, "GET /auth/sso/directory");
  res.json(body);
});

// PUT /auth/sso/settings (admin) : couper / rétablir la connexion par mot de
// passe, sans redéploiement. La réponse porte la valeur EFFECTIVE.
router.put("/settings", requireAuth, requireAdmin, async (req, res) => {
  const parsed = SsoSettingsRequestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { passwordLogin } = parsed.data;
  // Sans Keycloak, couper le mot de passe fermerait la porte à tout le monde.
  if (!passwordLogin && !ssoConfig()) return res.status(409).json({ error: "sso_disabled" });
  await setPasswordLogin(passwordLogin);
  console.log(`[sso] password login ${passwordLogin ? "enabled" : "disabled"} by ${req.user?.username}`);
  const body = { passwordLogin: await passwordLoginEnabled() };
  checkContract(SsoSettingsSchema, body, "PUT /auth/sso/settings");
  res.json(body);
});

// ── Compte du chat d'une identité Keycloak ─────────────────────────────────

// Deux premières connexions simultanées du même compte Keycloak : la seconde
// bute sur une contrainte d'unicité et recommence une fois (elle le retrouve).
async function resolveUser(
  io: Server,
  cfg: KeycloakConfig,
  identity: KeycloakIdentity
): Promise<User> {
  for (let attempt = 0; ; attempt++) {
    try {
      const { user, created, promoted } = await prisma.$transaction((tx) =>
        resolveIn(tx, cfg, identity)
      );
      // Trace d'audit : un droit d'admin donné hors du panneau d'admin.
      if (promoted) console.log(`[sso] admin granted to ${user.username} (Keycloak role)`);
      // Mêmes suites que /auth/register, après la transaction (temps réel).
      if (created) await welcomeAccount(io, user.id);
      return user;
    } catch (e) {
      if (attempt === 0 && (e as { code?: string })?.code === "P2002") continue;
      throw e;
    }
  }
}

// a) déjà relié (keycloakSub) ; b) sinon, le compte de même adresse e-mail —
// vérifiée par Keycloak, sauf KEYCLOAK_TRUST_UNVERIFIED_EMAIL — est relié ;
// c) sinon un compte est créé. Un compte désactivé n'est jamais réactivé ; le
// rôle d'admin Keycloak donne isAdmin, jamais ne le retire.
async function resolveIn(
  tx: Prisma.TransactionClient,
  cfg: KeycloakConfig,
  idn: KeycloakIdentity
): Promise<{ user: User; created: boolean; promoted: boolean }> {
  const emailTrusted = idn.emailVerified || cfg.trustUnverifiedEmail;
  const roleAdmin = hasAdminRole(idn, cfg.adminRoles);
  const grantAdmin = roleAdmin ? { isAdmin: true } : {};
  const loggedIn = { lastLoginAt: new Date(), lastLoginMethod: "keycloak" };

  const linked = await tx.user.findUnique({ where: { keycloakSub: idn.sub } });
  if (linked) {
    if (linked.status === "disabled") throw new SsoFailure("disabled");
    const data: Prisma.UserUpdateInput = { ...loggedIn, ...grantAdmin };
    // Adresse changée dans Keycloak (et vérifiée) : suivie, si elle est libre.
    if (idn.email && idn.emailVerified && idn.email !== linked.email) {
      const taken = await tx.user.findUnique({ where: { email: idn.email }, select: { id: true } });
      if (!taken) data.email = idn.email;
    }
    const user = await tx.user.update({ where: { id: linked.id }, data });
    return { user, created: false, promoted: roleAdmin && !linked.isAdmin };
  }

  const sameEmail = idn.email ? await tx.user.findUnique({ where: { email: idn.email } }) : null;
  if (sameEmail) {
    // Jamais le compte technique des experts Claude et du pipeline.
    if (sameEmail.username === BOT_USERNAME) throw new SsoFailure("conflict");
    if (!emailTrusted) throw new SsoFailure("email_unverified");
    if (sameEmail.keycloakSub) throw new SsoFailure("conflict");
    if (sameEmail.status === "disabled") throw new SsoFailure("disabled");
    const user = await tx.user.update({
      where: { id: sameEmail.id },
      data: { ...loggedIn, ...grantAdmin, keycloakSub: idn.sub },
    });
    return { user, created: false, promoted: roleAdmin && !sameEmail.isAdmin };
  }

  if (!idn.email) throw new SsoFailure("email_missing");
  if (!emailTrusted) throw new SsoFailure("email_unverified");
  const username = await uniqueUsername(tx, baseUsername(idn));
  const fullName = [idn.givenName, idn.familyName].filter(Boolean).join(" ").trim();
  const user = await createAccount(
    tx,
    {
      email: idn.email,
      username,
      displayName: (idn.name || fullName || username).slice(0, 60),
      passwordHash: null,
      keycloakSub: idn.sub,
      lastLoginMethod: "keycloak",
      ...grantAdmin,
    },
    (await tx.user.count()) === 0
  );
  return { user, created: true, promoted: roleAdmin };
}

// Identifiant tiré de preferred_username (sa partie locale si c'est une
// adresse), à défaut de l'adresse e-mail : minuscules, accents retirés, tout
// caractère hors [a-z0-9_.-] remplacé par « - », 30 caractères au plus,
// 2 au moins.
export function baseUsername(idn: Pick<KeycloakIdentity, "preferredUsername" | "email">): string {
  for (const raw of [idn.preferredUsername, idn.email]) {
    if (!raw) continue;
    const local = /^[^@\s]+@[^@\s]+$/.test(raw) ? raw.slice(0, raw.indexOf("@")) : raw;
    const name = local
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, "-")
      .slice(0, 30);
    if (name.length >= 2) return name;
  }
  return "utilisateur";
}

// Rendu unique par suffixe : jean, jean-2, jean-3… (toujours 30 caractères au plus).
async function uniqueUsername(tx: Prisma.TransactionClient, base: string): Promise<string> {
  for (let n = 1; n <= 200; n++) {
    const suffix = n === 1 ? "" : `-${n}`;
    const candidate = `${base.slice(0, 30 - suffix.length)}${suffix}`;
    const taken = await tx.user.findUnique({ where: { username: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  return `${base.slice(0, 21)}-${crypto.randomBytes(4).toString("hex")}`;
}

// ── Page d'erreur du retour de Keycloak ────────────────────────────────────

// Pour du texte et des attributs entre guillemets doubles (seuls usages ici).
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// Petite page autonome (aucune ressource externe), sans redirection.
export function htmlPage(title: string, message: string) {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    padding: 16px; box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    background: #f4f4f5; color: #1d1c1d; }
  main { max-width: 420px; background: #fff; border-radius: 12px; padding: 24px 28px;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08); }
  h1 { font-size: 1.15rem; margin: 0 0 8px; }
  p { margin: 0; line-height: 1.5; }
  @media (prefers-color-scheme: dark) {
    body { background: #1a1d21; color: #e8e8e8; }
    main { background: #222529; }
  }
</style>
</head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main></body>
</html>`;
}

function expiredPage(res: Response) {
  res
    .status(400)
    .type("html")
    .send(
      htmlPage(
        "Connexion expirée",
        "Ce lien de connexion a expiré. Recommence depuis l'application."
      )
    );
}

export default router;
