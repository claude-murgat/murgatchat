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
//      app de bureau et Android : seulement après confirmation sur une page
//      « Connecter l'application … en tant que … ? » (POST /confirm) ;
//   4. POST /exchange : seul le client qui a le `secret` peut échanger ce code
//      contre la session habituelle du chat (même réponse que /auth/login).
//      C'est là, et seulement là, qu'une connexion Keycloak est comptée
//      (lastLoginAt / lastLoginMethod) : une connexion annulée, abandonnée ou
//      jamais échangée n'apparaît pas comme une connexion.
//
// « Relier mon compte Keycloak » (bandeau, session ouverte) lance la même
// connexion avec `link: true` et le jeton de la session : elle ne peut alors
// mener qu'à CE compte du chat. Une adresse Keycloak qui ne correspond pas ne
// crée pas de second compte et ne fait pas basculer vers un autre : refus
// `email_mismatch` (ou `conflict` si ce compte Keycloak est déjà relié ailleurs).
//
// Pourquoi cette confirmation : le secret protège une connexion lancée par la
// personne elle-même, pas une connexion lancée par un tiers. Sur le TSE
// partagé, la boucle locale 127.0.0.1 est commune à toutes les sessions : un
// autre utilisateur peut lancer une connexion « desktop » vers SON port et
// envoyer l'adresse Keycloak à sa victime ; avec une session Keycloak déjà
// ouverte, celle-ci serait connectée en un clic, sans rien voir, et le code
// partirait chez l'autre. Même chose sur Android avec une app qui revendique
// le schéma com.charlesmurgat.chat. La page montre qui se connecte, à quelle
// app, et demande de confirmer. (Web : le code revient sur l'origine du web
// app, il n'est utilisable que par l'onglet qui a lancé la connexion.)
import express, { Router } from "express";
import type { Response } from "express";
import type { Server } from "socket.io";
import type { Prisma, User } from "@prisma/client";
import crypto from "node:crypto";
import { prisma } from "../db.ts";
import { authenticate, signToken, requireAuth } from "../auth.ts";
import { checkContract } from "../contractCheck.ts";
import { BOT_USERNAME, isTechnicalAccount, personWhere } from "../notify.ts";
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
// App de bureau : son résultat peut donc arriver ≈ 14 min après /start (10 min,
// 2 min sur la page de confirmation, 2 min pour un nouvel envoi du même code) ;
// elle l'attend 15 min (SSO_TIMEOUT_MS dans web/src/sso.ts, LISTEN_FOR dans
// web/src-tauri/src/sso_loopback.rs). À garder au-dessus de ces durées.
const LOGIN_TTL_MS = 10 * 60_000;
const RESULT_TTL_MS = 2 * 60_000;
const PURGE_AFTER_MS = 60 * 60_000;

// GET /auth/sso/config (public) : l'écran de connexion décide quoi afficher.
router.get("/config", async (_req, res) => {
  const body = { enabled: ssoConfig() !== null, passwordLogin: await passwordLoginEnabled() };
  checkContract(SsoConfigSchema, body, "GET /auth/sso/config");
  res.json(body);
});

// POST /auth/sso/start (public ; `link: true` exige le jeton de la session).
router.post("/start", async (req, res) => {
  const cfg = ssoConfig();
  if (!cfg) return res.status(404).json({ error: "sso_disabled" });
  const parsed = SsoStartRequestSchema.safeParse(req.body);
  const returnTo = parsed.success
    ? normalizeReturnTo(parsed.data.returnTo, parsed.data.client)
    : null;
  if (!parsed.success || !returnTo) return res.status(400).json({ error: "invalid_return_to" });
  // « Relier mon compte Keycloak » : le compte à relier est celui de la
  // session. Sans session valide, refus (jamais de repli sur une connexion
  // ordinaire, qui pourrait créer un second compte).
  let linkUserId: string | null = null;
  if (parsed.data.link) {
    const header = req.headers.authorization || "";
    const me = header.startsWith("Bearer ") ? await authenticate(header.slice(7)) : null;
    if (!me) return res.status(401).json({ error: "unauthorized" });
    linkUserId = me.id;
  }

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
      linkUserId,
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
  htmlHeaders(res);
  const cfg = ssoConfig();
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const login = cfg && state ? await prisma.ssoLogin.findUnique({ where: { id: state } }) : null;
  const now = new Date();
  if (!cfg || !login) return expiredPage(res);
  // Connexion déjà revenue, terminée ou expirée. Web/PWA : retour arrière
  // depuis le chat vers la page Keycloak (sa session renvoie aussitôt ici avec
  // l'ancien `state`), ou plus de 10 min chez Keycloak : retour au chat avec
  // sso_error=expired plutôt qu'une page d'erreur de l'API sans issue. La
  // ligne n'est pas modifiée ; l'adresse de retour a été validée au départ et
  // n'emporte aucun secret. App de bureau, Android : la page « expirée ».
  const gone = () =>
    login.client === "web" ? redirectBack(res, login, { sso_error: "expired" }) : expiredPage(res);
  if (!login.pkceVerifier || login.consumedAt || login.expiresAt <= now) return gone();
  // Un `state` ne sert qu'une fois : le vérificateur PKCE est vidé
  // atomiquement (un double retour concurrent n'en passe qu'un).
  const verifier = login.pkceVerifier;
  const claimed = await prisma.ssoLogin.updateMany({
    where: { id: login.id, pkceVerifier: verifier, expiresAt: { gt: now } },
    data: { pkceVerifier: "", expiresAt: new Date(now.getTime() + RESULT_TTL_MS) },
  });
  if (claimed.count !== 1) return gone();

  const fail = async (reason: string) => {
    await prisma.ssoLogin
      .update({ where: { id: login.id }, data: { error: reason } })
      .catch(() => {});
    redirectBack(res, login, { sso_error: reason });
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
    const user = await resolveUser(req.io, cfg, identity, login.linkUserId);
    if (login.client !== "web") {
      // App de bureau, Android : pas de code avant la confirmation (POST /confirm).
      const confirmToken = randomToken();
      await prisma.ssoLogin.update({
        where: { id: login.id },
        data: {
          userId: user.id,
          confirmHash: sha256Hex(confirmToken),
          expiresAt: new Date(Date.now() + RESULT_TTL_MS),
        },
      });
      return confirmPage(res, login, user, confirmToken);
    }
    const resultCode = randomToken();
    await prisma.ssoLogin.update({
      where: { id: login.id },
      data: {
        codeHash: sha256Hex(resultCode),
        userId: user.id,
        expiresAt: new Date(Date.now() + RESULT_TTL_MS),
      },
    });
    redirectBack(res, login, { sso_code: resultCode });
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

// POST /auth/sso/confirm : réponse de la page « Connecter l'application … ? »
// (formulaire ; app de bureau et Android). « Connecter » émet le code de
// résultat et renvoie le navigateur vers l'app ; « Annuler » y renvoie
// sso_error=cancelled. Le jeton de la page (son empreinte est sur la ligne)
// n'est connu que du navigateur qui a fait la connexion Keycloak.
router.post(
  "/confirm",
  express.urlencoded({ extended: false, limit: "4kb" }),
  async (req, res) => {
    htmlHeaders(res);
    const form = (req.body || {}) as Record<string, unknown>;
    const id = typeof form.login === "string" ? form.login : "";
    const token = typeof form.confirm === "string" ? form.confirm : "";
    const row = ssoConfig() && id ? await prisma.ssoLogin.findUnique({ where: { id } }) : null;
    const now = new Date();
    if (
      !row ||
      !row.userId ||
      row.error ||
      row.consumedAt ||
      row.expiresAt <= now ||
      !hashMatches(token, row.confirmHash)
    ) {
      return expiredPage(res);
    }
    if (form.action === "cancel") {
      await prisma.ssoLogin.update({ where: { id: row.id }, data: { error: "cancelled" } });
      return redirectBack(res, row, { sso_error: "cancelled" });
    }
    // Un double envoi du formulaire (double clic) renvoie le même code.
    const code = confirmedCode(token);
    const codeHash = sha256Hex(code);
    if (row.codeHash !== codeHash) {
      const done = await prisma.ssoLogin.updateMany({
        where: { id: row.id, codeHash: null, error: null, consumedAt: null },
        data: { codeHash, expiresAt: new Date(now.getTime() + RESULT_TTL_MS) },
      });
      if (done.count !== 1) return expiredPage(res);
    }
    redirectBack(res, row, { sso_code: code });
  }
);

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
  const found = await prisma.user.findUnique({ where: { id: row.userId } });
  if (!found || found.status === "disabled") return invalid();
  // La connexion n'est comptée qu'ici, où une session est vraiment ouverte.
  const user = await prisma.user.update({
    where: { id: found.id },
    data: { lastLoginAt: now, lastLoginMethod: "keycloak" },
  });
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
      where: personWhere(),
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
      // Compte déjà relié : seul SON compte Keycloak compte. Supprimé (même
      // recréé avec la même adresse), la connexion Keycloak serait refusée
      // (« conflict ») : « missing », jamais « found » par l'adresse.
      const kc = u.keycloakSub ? byId.get(u.keycloakSub) : byEmail.get(u.email.toLowerCase());
      if (!kc) return "missing";
      if (!kc.enabled) return "disabled";
      if (u.keycloakSub) return "linked";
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
  identity: KeycloakIdentity,
  linkUserId: string | null
): Promise<User> {
  for (let attempt = 0; ; attempt++) {
    try {
      const { user, created, promoted } = await prisma.$transaction((tx) =>
        resolveIn(tx, cfg, identity, linkUserId)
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
// `linkUserId` (« Relier mon compte Keycloak ») : seul CE compte peut sortir
// d'ici ; tout autre résultat (autre compte, création) est refusé sans rien
// écrire. La dernière connexion n'est pas notée ici mais à l'échange du code
// (POST /exchange) : rien ne garantit encore qu'une session sera ouverte.
async function resolveIn(
  tx: Prisma.TransactionClient,
  cfg: KeycloakConfig,
  idn: KeycloakIdentity,
  linkUserId: string | null
): Promise<{ user: User; created: boolean; promoted: boolean }> {
  const emailTrusted = idn.emailVerified || cfg.trustUnverifiedEmail;
  const roleAdmin = hasAdminRole(idn, cfg.adminRoles);
  const grantAdmin = roleAdmin ? { isAdmin: true } : {};

  const linked = await tx.user.findUnique({ where: { keycloakSub: idn.sub } });
  if (linked) {
    // Ce compte Keycloak est déjà relié à un AUTRE compte du chat.
    if (linkUserId && linked.id !== linkUserId) throw new SsoFailure("conflict");
    if (linked.status === "disabled") throw new SsoFailure("disabled");
    const data: Prisma.UserUpdateInput = { ...grantAdmin };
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
    // Jamais un compte technique (experts Claude et pipeline, petites apps).
    if (isTechnicalAccount(sameEmail)) throw new SsoFailure("conflict");
    // L'adresse Keycloak est celle d'un AUTRE compte du chat que celui à relier.
    if (linkUserId && sameEmail.id !== linkUserId) throw new SsoFailure("email_mismatch");
    if (!emailTrusted) throw new SsoFailure("email_unverified");
    if (sameEmail.keycloakSub) throw new SsoFailure("conflict");
    if (sameEmail.status === "disabled") throw new SsoFailure("disabled");
    const user = await tx.user.update({
      where: { id: sameEmail.id },
      data: { ...grantAdmin, keycloakSub: idn.sub },
    });
    return { user, created: false, promoted: roleAdmin && !sameEmail.isAdmin };
  }

  if (!idn.email) throw new SsoFailure("email_missing");
  // « Relier » d'un compte dont l'adresse diffère de celle de Keycloak : jamais
  // de second compte (vide, visible de tous dans « Général »).
  if (linkUserId) throw new SsoFailure("email_mismatch");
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
      // Notée à l'échange du code (POST /exchange), pas avant.
      lastLoginMethod: null,
      ...grantAdmin,
    },
    (await tx.user.count()) === 0
  );
  // Une invitation en attente pour cette adresse est honorée par Keycloak :
  // « Inscrit » dans la liste des invitations, plus « En attente ».
  await tx.invitation.updateMany({
    where: { email: idn.email, acceptedAt: null },
    data: { acceptedAt: new Date() },
  });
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
// Le nom du compte technique (BOT_USERNAME) est toujours pris, même tant que ce
// compte n'existe pas encore (ensureBot le crée à son premier usage et le
// retrouve par ce nom).
async function uniqueUsername(tx: Prisma.TransactionClient, base: string): Promise<string> {
  for (let n = 1; n <= 200; n++) {
    const suffix = n === 1 ? "" : `-${n}`;
    const candidate = `${base.slice(0, 30 - suffix.length)}${suffix}`;
    if (candidate === BOT_USERNAME) continue;
    const taken = await tx.user.findUnique({ where: { username: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  return `${base.slice(0, 21)}-${crypto.randomBytes(4).toString("hex")}`;
}

// ── Pages HTML du retour de Keycloak ───────────────────────────────────────

/** Renvoie le navigateur vers le client de la connexion (adresse déjà validée). */
function redirectBack(
  res: Response,
  login: { id: string; returnTo: string },
  params: Record<string, string>
) {
  res.redirect(302, withQuery(login.returnTo, { sso_login: login.id, ...params }));
}

// En-têtes de /callback et /confirm. Ni l'adresse (code Keycloak) ni la page ne
// doivent fuiter ou rester en cache. Les seules pages HTML de l'API (helmet y
// laisse la CSP à nginx, côté web) : rien d'autre que leur style en ligne, et
// leur formulaire (page de confirmation) vers l'API et l'adresse de retour.
function htmlHeaders(res: Response, formAction = "'none'") {
  res.set("Referrer-Policy", "no-referrer");
  res.set("Cache-Control", "no-store");
  res.set(
    "Content-Security-Policy",
    `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action ${formAction}; frame-ancestors 'none'`
  );
}

// Code de résultat d'une connexion confirmée : dérivé du jeton de la page de
// confirmation (secret, 32 octets), pour qu'un second envoi du formulaire
// renvoie le même code au lieu d'en invalider un déjà en route vers l'app.
const confirmedCode = (confirmToken: string) =>
  crypto.createHash("sha256").update(`sso-result:${confirmToken}`).digest("base64url");

const APP_LABELS: Record<string, string> = {
  desktop: "l'application Chat de bureau",
  android: "l'application Chat Android",
};

// Heure de Paris, ex. « 14:02 » ; vide si l'environnement ne sait pas la donner.
function parisTime(d: Date): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      timeZone: "Europe/Paris",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return "";
  }
}

// Source CSP de l'adresse de retour (validée) : l'origine http de la boucle
// locale, ou le schéma de l'app Android. La redirection qui suit l'envoi du
// formulaire est soumise à form-action.
function returnToSource(returnTo: string): string {
  const u = new URL(returnTo);
  return u.protocol === "http:" || u.protocol === "https:" ? u.origin : u.protocol;
}

// Page « Connecter l'application … en tant que … ? » (app de bureau, Android).
function confirmPage(
  res: Response,
  login: { id: string; client: string; returnTo: string; createdAt: Date },
  user: Pick<User, "displayName" | "username" | "email">,
  confirmToken: string
) {
  const app = APP_LABELS[login.client] || "l'application Chat";
  const at = parisTime(login.createdAt);
  htmlHeaders(res, `'self' ${returnToSource(login.returnTo)}`);
  res
    .status(200)
    .type("html")
    .send(
      htmlShell(
        "Connecter l'application Chat ?",
        `<h1>Connecter ${escapeHtml(app)} en tant que ${escapeHtml(user.displayName)} ?</h1>
<p>Compte du chat : <strong>${escapeHtml(user.username)}</strong> (${escapeHtml(user.email)}).${
          at ? ` Connexion demandée à ${escapeHtml(at)}.` : ""
        }</p>
<p class="warn">Vous n'avez pas lancé cette connexion vous-même, à l'instant, depuis l'application ?
Cliquez sur « Annuler » : quelqu'un essaie peut-être d'ouvrir une session à votre place.</p>
<form method="post" action="confirm">
<input type="hidden" name="login" value="${escapeHtml(login.id)}">
<input type="hidden" name="confirm" value="${escapeHtml(confirmToken)}">
<button type="submit" name="action" value="connect" class="primary">Connecter</button>
<button type="submit" name="action" value="cancel">Annuler</button>
</form>`
      )
    );
}

// Pour du texte et des attributs entre guillemets doubles (seuls usages ici).
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// Petite page autonome (aucune ressource externe), sans redirection.
export function htmlPage(title: string, message: string) {
  return htmlShell(title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>`);
}

// Gabarit commun ; `bodyHtml` est du HTML déjà échappé.
function htmlShell(title: string, bodyHtml: string) {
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
  p + p { margin-top: 12px; }
  .warn { font-size: 0.9rem; color: #8a5a00; }
  form { margin-top: 20px; display: flex; gap: 8px; flex-wrap: wrap; }
  button { font: inherit; padding: 8px 16px; border-radius: 6px; border: 1px solid #c8c8cc;
    background: transparent; color: inherit; cursor: pointer; }
  button.primary { background: #3f0e40; border-color: #3f0e40; color: #fff; font-weight: 600; }
  @media (prefers-color-scheme: dark) {
    body { background: #1a1d21; color: #e8e8e8; }
    main { background: #222529; }
    .warn { color: #e0b050; }
    button { border-color: #4a4d52; }
    button.primary { background: #6b3a6b; border-color: #6b3a6b; }
  }
</style>
</head>
<body><main>${bodyHtml}</main></body>
</html>`;
}

function expiredPage(res: Response) {
  res
    .status(400)
    .type("html")
    .send(
      htmlPage(
        "Connexion expirée",
        "Ce lien de connexion a expiré. Recommencez depuis l'application."
      )
    );
}

export default router;
