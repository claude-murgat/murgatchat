import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import crypto from "node:crypto";
import { createServer } from "../../src/index.ts";
import { ensureDefaultChannel } from "../../src/routes/channels.ts";
import { ensureBot, BOT_USERNAME } from "../../src/notify.ts";
import { resetSsoCaches } from "../../src/sso.ts";
import { startFakeOidc } from "../../../tools/fake-oidc/fake-oidc.mjs";
import { registerUser, authed } from "../helpers/api.js";
import { prisma } from "../helpers/db.js";

// Connexion Keycloak de bout en bout contre le faux Keycloak (tools/fake-oidc),
// démarré dans ce processus sur un port éphémère. Le « navigateur » est joué à
// la main : POST /auth/sso/start → page d'autorisation du faux (login_hint
// choisit le compte) → GET /auth/sso/callback rejoué sur l'app → échange.

const REALM = "charlesmurgat";
const CLIENT_ID = "murgatchat";
const CLIENT_SECRET = "test-client-secret";
// Jamais appelée pour de vrai : la redirection de Keycloak est rejouée via supertest.
const REDIRECT_URI = "http://127.0.0.1:4999/auth/sso/callback";
const WEB_RETURN = "http://localhost:5173/"; // origine d'APP_URL (vitest.config.js)

const SSO_ENV = [
  "KEYCLOAK_URL",
  "KEYCLOAK_INTERNAL_URL",
  "KEYCLOAK_REALM",
  "KEYCLOAK_CLIENT_ID",
  "KEYCLOAK_CLIENT_SECRET",
  "KEYCLOAK_REDIRECT_URI",
  "KEYCLOAK_ADMIN_ROLES",
  "KEYCLOAK_TRUST_UNVERIFIED_EMAIL",
  "SSO_RETURN_ORIGINS",
  "PASSWORD_LOGIN_FORCE",
];

const kcUser = (username, extra = {}) => ({
  sub: `kc-${username}`,
  username,
  email: `${username}@charlesmurgat.test`,
  emailVerified: true,
  enabled: true,
  firstName: username[0].toUpperCase() + username.slice(1),
  lastName: "Test",
  realmRoles: [],
  clientRoles: {},
  ...extra,
});

let app, io, idp;

function setSsoEnv(overrides = {}) {
  for (const k of SSO_ENV) delete process.env[k];
  Object.assign(process.env, {
    KEYCLOAK_URL: idp.url,
    KEYCLOAK_REALM: REALM,
    KEYCLOAK_CLIENT_ID: CLIENT_ID,
    KEYCLOAK_CLIENT_SECRET: CLIENT_SECRET,
    KEYCLOAK_REDIRECT_URI: REDIRECT_URI,
    ...overrides,
  });
  resetSsoCaches();
}

function clearSsoEnv() {
  for (const k of SSO_ENV) delete process.env[k];
  resetSsoCaches();
}

beforeAll(async () => {
  idp = await startFakeOidc({ realm: REALM, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  ({ app, io } = createServer());
});

afterAll(async () => {
  clearSsoEnv();
  io.close();
  await idp.close();
});

beforeEach(async () => {
  setSsoEnv();
  idp.setUsers([]);
  idp.setAdminForbidden(false);
  idp.setTamper(null);
  await ensureDefaultChannel();
});

async function start(body = { returnTo: WEB_RETURN, client: "web" }, token = null) {
  const req = request(app).post("/auth/sso/start");
  if (token) req.set("Authorization", `Bearer ${token}`);
  const res = await req.send(body);
  expect(res.status).toBe(200);
  return res.body;
}

// « Relier mon compte Keycloak » : depuis la session `token`.
const startLink = (token, body = { returnTo: WEB_RETURN, client: "web" }) =>
  start({ ...body, link: true }, token);

// Le navigateur sur la page Keycloak, puis de retour sur /auth/sso/callback.
async function browse(started, username, { cancel = false } = {}) {
  const u = new URL(started.url);
  if (cancel) u.searchParams.set("cancel", "1");
  else u.searchParams.set("login_hint", username);
  const kc = await fetch(u, { redirect: "manual" });
  expect(kc.status).toBe(302);
  const cb = new URL(kc.headers.get("location"));
  expect(`${cb.origin}${cb.pathname}`).toBe(REDIRECT_URI);
  return request(app).get(`/auth/sso/callback${cb.search}`);
}

// Paramètres ajoutés à returnTo par la redirection finale du serveur.
function landing(res) {
  expect(res.status).toBe(302);
  const loc = new URL(res.headers.location);
  return { loc, q: Object.fromEntries(loc.searchParams) };
}

const exchange = (body) => request(app).post("/auth/sso/exchange").send(body);

// App de bureau, Android : après Keycloak, page « Connecter l'application … ? »
// du serveur ; ses champs cachés, puis son formulaire tel que l'envoie le navigateur.
function confirmForm(res) {
  expect(res.status).toBe(200);
  const field = (name) => res.text.match(new RegExp(`name="${name}" value="([^"]*)"`))?.[1];
  return { login: field("login"), confirm: field("confirm") };
}
const confirm = (form, action = "connect") =>
  request(app).post("/auth/sso/confirm").type("form").send({ ...form, action });

async function ssoLogin(username, startBody, { linkToken = null } = {}) {
  const started = linkToken ? await startLink(linkToken, startBody) : await start(startBody);
  let res = await browse(started, username);
  if (res.status === 200) res = await confirm(confirmForm(res));
  const { loc, q } = landing(res);
  if (q.sso_error) return { started, loc, q, error: q.sso_error };
  const ex = await exchange({ loginId: q.sso_login, code: q.sso_code, secret: started.secret });
  return { started, loc, q, ex };
}

describe("GET /auth/sso/config", () => {
  it("is disabled (password login on) when Keycloak is not configured", async () => {
    clearSsoEnv();
    const res = await request(app).get("/auth/sso/config");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ enabled: false, passwordLogin: true });
  });

  it("needs all five variables", async () => {
    setSsoEnv({ KEYCLOAK_CLIENT_SECRET: "" });
    expect((await request(app).get("/auth/sso/config")).body.enabled).toBe(false);
    setSsoEnv();
    expect((await request(app).get("/auth/sso/config")).body).toEqual({
      enabled: true,
      passwordLogin: true,
    });
  });
});

describe("POST /auth/sso/start", () => {
  it("404 sso_disabled when Keycloak is not configured", async () => {
    clearSsoEnv();
    const res = await request(app)
      .post("/auth/sso/start")
      .send({ returnTo: WEB_RETURN, client: "web" });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "sso_disabled" });
  });

  it("builds the authorize URL (PKCE S256, state = loginId) and stores only hashes", async () => {
    const res = await request(app)
      .post("/auth/sso/start")
      .send({ returnTo: "http://localhost:5173/app/?x=1#frag", client: "web" });
    expect(res.status).toBe(200);
    const { url, loginId, secret } = res.body;
    const u = new URL(url);
    expect(`${u.origin}${u.pathname}`).toBe(
      `${idp.url}/realms/${REALM}/protocol/openid-connect/auth`
    );
    const p = Object.fromEntries(u.searchParams);
    expect(p).toMatchObject({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      scope: "openid profile email",
      state: loginId,
      code_challenge_method: "S256",
    });

    const row = await prisma.ssoLogin.findUnique({ where: { id: loginId } });
    expect(row.client).toBe("web");
    // Requête et fragment retirés de l'adresse de retour.
    expect(row.returnTo).toBe("http://localhost:5173/app/");
    expect(row.nonce).toBe(p.nonce);
    expect(p.code_challenge).toBe(
      crypto.createHash("sha256").update(row.pkceVerifier).digest("base64url")
    );
    expect(row.secretHash).toBe(crypto.createHash("sha256").update(secret).digest("hex"));
    expect(JSON.stringify(row)).not.toContain(secret);
    expect(row.codeHash).toBeNull();
    const ttl = row.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(9 * 60_000);
    expect(ttl).toBeLessThanOrEqual(10 * 60_000);
  });

  it("accepts exactly the allowed return addresses", async () => {
    setSsoEnv({ SSO_RETURN_ORIGINS: "https://chat.example.test, http://10.0.0.5:8080" });
    const ok = [
      ["web", "http://localhost:5173/"],
      ["web", "http://localhost:5173"],
      ["web", "https://chat.example.test/deep/path"],
      ["web", "http://10.0.0.5:8080/"],
      ["desktop", "http://127.0.0.1:1024/sso"],
      ["desktop", "http://127.0.0.1:53817/sso"],
      ["desktop", "http://127.0.0.1:65535/sso"],
      ["android", "com.charlesmurgat.chat://sso"],
    ];
    for (const [client, returnTo] of ok) {
      const res = await request(app).post("/auth/sso/start").send({ returnTo, client });
      expect(res.status, `${client} ${returnTo}`).toBe(200);
    }
  });

  it("rejects tricky return addresses and client/kind mismatches", async () => {
    const bad = [
      ["desktop", "http://127.0.0.1.evil.com:1234/sso"],
      ["desktop", "http://127.0.0.1:80/sso"],
      ["desktop", "http://127.0.0.1:1023/sso"],
      ["desktop", "http://127.0.0.1:65536/sso"],
      ["desktop", "http://user@127.0.0.1:5000/sso"],
      ["desktop", "http://localhost:5000/sso"],
      ["desktop", "http://127.0.0.1:5000/sso?x=1"],
      ["desktop", "http://127.0.0.1:5000/sso?"],
      ["desktop", "http://127.0.0.1:5000/sso#x"],
      ["desktop", "http://127.0.0.1:5000/sso/"],
      ["desktop", "http://127.0.0.1:5000/other"],
      ["desktop", "https://127.0.0.1:5000/sso"],
      ["desktop", "http://127.1:5000/sso"],
      ["desktop", "http://0.0.0.0:5000/sso"],
      ["web", "javascript:alert(1)"],
      ["web", "data:text/html,<script>alert(1)</script>"],
      ["web", "http://evil.test/"],
      ["web", "http://localhost:5174/"],
      ["web", "https://localhost:5173/"],
      ["web", "http://localhost:5173.evil.test/"],
      ["web", "http://user:pw@localhost:5173/"],
      ["web", "//localhost:5173/"],
      ["web", "/relative"],
      ["web", "http://127.0.0.1:5000/sso"],
      ["web", "com.charlesmurgat.chat://sso"],
      ["desktop", "http://localhost:5173/"],
      ["desktop", "com.charlesmurgat.chat://sso"],
      ["android", "com.charlesmurgat.chat://sso/"],
      ["android", "com.charlesmurgat.chat://sso?x=1"],
      ["android", "com.charlesmurgat.chat://evil"],
      ["android", "http://127.0.0.1:5000/sso"],
      ["android", "http://localhost:5173/"],
      ["ios", "http://localhost:5173/"],
    ];
    for (const [client, returnTo] of bad) {
      const res = await request(app).post("/auth/sso/start").send({ returnTo, client });
      expect(res.status, `${client} ${returnTo}`).toBe(400);
      expect(res.body).toEqual({ error: "invalid_return_to" });
    }
    const missing = await request(app).post("/auth/sso/start").send({ client: "web" });
    expect(missing.status).toBe(400);
    expect(await prisma.ssoLogin.count()).toBe(0);
  });

  it("purges logins expired for more than an hour", async () => {
    const base = { nonce: "n", pkceVerifier: "v", returnTo: WEB_RETURN, client: "web", secretHash: "h" };
    await prisma.ssoLogin.create({
      data: { ...base, id: "old", expiresAt: new Date(Date.now() - 2 * 3600_000) },
    });
    await prisma.ssoLogin.create({
      data: { ...base, id: "recent", expiresAt: new Date(Date.now() - 10 * 60_000) },
    });
    await start();
    const ids = (await prisma.ssoLogin.findMany({ select: { id: true } })).map((r) => r.id);
    expect(ids).not.toContain("old");
    expect(ids).toContain("recent");
    expect(ids).toHaveLength(2);
  });
});

describe("SSO login: account creation", () => {
  it("creates the account at first login, like /auth/register", async () => {
    const admin = await registerUser(app);
    idp.setUsers([
      kcUser("jdupont", {
        username: "Jérôme Dupont!",
        email: "Jerome.Dupont@CharlesMurgat.test",
        firstName: "Jérôme",
        lastName: "Dupont",
      }),
    ]);
    const { started, loc, q, ex } = await ssoLogin("Jérôme Dupont!");
    expect(`${loc.origin}${loc.pathname}`).toBe(WEB_RETURN);
    expect(q.sso_login).toBe(started.loginId);
    expect(ex.status).toBe(200);
    const { token, user } = ex.body;
    expect(user).toMatchObject({
      username: "jerome-dupont-",
      displayName: "Jérôme Dupont",
      email: "jerome.dupont@charlesmurgat.test",
      isAdmin: false,
      isOwner: false,
      ssoLinked: true,
      hasPassword: false,
      lastLoginMethod: "keycloak",
    });
    expect(user.lastLoginAt).toBeTruthy();
    expect(user.keycloakSub).toBeUndefined();
    expect(user.passwordHash).toBeUndefined();

    // La session est le JWT habituel du chat.
    const me = await authed(app, token).get("/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(user.id);

    const row = await prisma.user.findUnique({ where: { id: user.id } });
    expect(row.keycloakSub).toBe("kc-jdupont");
    expect(row.passwordHash).toBeNull();
    // Mêmes suites que l'inscription : « Général » et « Mes notes ».
    const def = await prisma.channel.findFirst({ where: { isDefault: true } });
    expect(
      await prisma.membership.findUnique({
        where: { userId_channelId: { userId: user.id, channelId: def.id } },
      })
    ).not.toBeNull();
    const selfDm = await prisma.channel.findFirst({
      where: {
        isDirect: true,
        memberships: { some: { userId: user.id }, every: { userId: user.id } },
      },
    });
    expect(selfDm).not.toBeNull();
    expect(admin.user.isAdmin).toBe(true);
  });

  it("derives a unique username and a display name", async () => {
    await registerUser(app, { username: "alice.martin" });
    idp.setUsers([
      kcUser("a1", { username: "Alice.Martin@charlesmurgat.test", firstName: null, lastName: null }),
      kcUser("a2", {
        username: "x",
        email: "Bob.Leponge@charlesmurgat.test",
        firstName: "Bob",
        lastName: null,
      }),
      kcUser("a3", { username: "a".repeat(40) }),
      kcUser("a4", { username: "a".repeat(40), email: "a4bis@charlesmurgat.test" }),
    ]);
    const a1 = await ssoLogin("Alice.Martin@charlesmurgat.test");
    // Partie locale de l'adresse, déjà prise → suffixe ; sans nom → l'identifiant.
    expect(a1.ex.body.user.username).toBe("alice.martin-2");
    expect(a1.ex.body.user.displayName).toBe("alice.martin-2");
    const a2 = await ssoLogin("x");
    // Trop court : retombe sur la partie locale de l'adresse ; prénom seul.
    expect(a2.ex.body.user.username).toBe("bob.leponge");
    expect(a2.ex.body.user.displayName).toBe("Bob");
    const a3 = await ssoLogin("a".repeat(40));
    expect(a3.ex.body.user.username).toBe("a".repeat(30));
    // Même identifiant Keycloak tronqué (le faux choisit le premier compte de ce nom).
    idp.setUsers([kcUser("a4", { username: "a".repeat(40), email: "a4bis@charlesmurgat.test" })]);
    const a4 = await ssoLogin("a".repeat(40));
    expect(a4.ex.body.user.username).toBe(`${"a".repeat(28)}-2`);
  });

  it("never gives the bot's username to a person, even before the bot exists", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("claude")]);
    const { ex } = await ssoLogin("claude");
    expect(ex.status).toBe(200);
    expect(ex.body.user.username).toBe("claude-2");
    // Le compte technique, créé ensuite à son premier usage, reste à part.
    const bot = await ensureBot();
    expect(bot.username).toBe(BOT_USERNAME);
    expect(bot.id).not.toBe(ex.body.user.id);
  });

  it("makes the very first account owner and admin", async () => {
    idp.setUsers([kcUser("first")]);
    const { ex } = await ssoLogin("first");
    expect(ex.status).toBe(200);
    expect(ex.body.user).toMatchObject({ isAdmin: true, isOwner: true });
  });

  it("refuses an identity without email or with an unverified one", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("nomail", { email: null }), kcUser("unver", { emailVerified: false })]);
    expect((await ssoLogin("nomail")).error).toBe("email_missing");
    expect((await ssoLogin("unver")).error).toBe("email_unverified");
    expect(await prisma.user.count()).toBe(1);

    setSsoEnv({ KEYCLOAK_TRUST_UNVERIFIED_EMAIL: "1" });
    const trusted = await ssoLogin("unver");
    expect(trusted.ex.status).toBe(200);
    expect(trusted.ex.body.user.email).toBe("unver@charlesmurgat.test");
  });

  it("updates the email of a linked account when Keycloak's verified one changes", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("moving")]);
    const first = await ssoLogin("moving");
    idp.setUsers([kcUser("moving", { email: "Moved@charlesmurgat.test" })]);
    const second = await ssoLogin("moving");
    expect(second.ex.body.user.id).toBe(first.ex.body.user.id);
    expect(second.ex.body.user.email).toBe("moved@charlesmurgat.test");
    // Adresse déjà prise par un autre compte : inchangée.
    await registerUser(app, { email: "taken@charlesmurgat.test" });
    idp.setUsers([kcUser("moving", { email: "taken@charlesmurgat.test" })]);
    const third = await ssoLogin("moving");
    expect(third.ex.body.user.email).toBe("moved@charlesmurgat.test");
  });
});

describe("SSO login: existing accounts", () => {
  it("links the password account with the same verified email and keeps its history", async () => {
    const admin = await registerUser(app);
    const bob = await registerUser(app, { email: "Bob@CharlesMurgat.test", username: "bob" });
    const def = await prisma.channel.findFirst({ where: { isDefault: true } });
    const sent = await prisma.message.create({
      data: { channelId: def.id, authorId: bob.user.id, body: "x" },
    });
    idp.setUsers([kcUser("bob.kc", { email: "bob@charlesmurgat.test" })]);
    const { ex } = await ssoLogin("bob.kc");
    expect(ex.status).toBe(200);
    expect(ex.body.user).toMatchObject({
      id: bob.user.id,
      username: "bob",
      ssoLinked: true,
      hasPassword: true,
      lastLoginMethod: "keycloak",
    });
    const row = await prisma.user.findUnique({ where: { id: bob.user.id } });
    expect(row.keycloakSub).toBe("kc-bob.kc");
    expect(await prisma.message.findUnique({ where: { id: sent.id } })).not.toBeNull();
    expect(await prisma.user.count()).toBe(2);

    // Ensuite, retrouvé par son identifiant Keycloak.
    const again = await ssoLogin("bob.kc");
    expect(again.ex.body.user.id).toBe(bob.user.id);
    expect(admin.user.id).not.toBe(bob.user.id);
  });

  it("never links on an unverified email unless trusted", async () => {
    await registerUser(app);
    const carol = await registerUser(app, { email: "carol@charlesmurgat.test" });
    idp.setUsers([kcUser("carol", { emailVerified: false })]);
    expect((await ssoLogin("carol")).error).toBe("email_unverified");
    expect((await prisma.user.findUnique({ where: { id: carol.user.id } })).keycloakSub).toBeNull();

    setSsoEnv({ KEYCLOAK_TRUST_UNVERIFIED_EMAIL: "true" });
    const { ex } = await ssoLogin("carol");
    expect(ex.body.user.id).toBe(carol.user.id);
  });

  it("refuses an account already linked to another Keycloak identity (conflict)", async () => {
    await registerUser(app);
    const dan = await registerUser(app, { email: "dan@charlesmurgat.test" });
    await prisma.user.update({ where: { id: dan.user.id }, data: { keycloakSub: "kc-other" } });
    idp.setUsers([kcUser("dan")]);
    expect((await ssoLogin("dan")).error).toBe("conflict");
    expect((await prisma.user.findUnique({ where: { id: dan.user.id } })).keycloakSub).toBe(
      "kc-other"
    );
  });

  it("never re-enables a disabled account (linked or matched by email)", async () => {
    await registerUser(app);
    const eve = await registerUser(app, { email: "eve@charlesmurgat.test" });
    await prisma.user.update({ where: { id: eve.user.id }, data: { status: "disabled" } });
    idp.setUsers([kcUser("eve")]);
    expect((await ssoLogin("eve")).error).toBe("disabled");
    let row = await prisma.user.findUnique({ where: { id: eve.user.id } });
    expect(row).toMatchObject({ status: "disabled", keycloakSub: null });

    await prisma.user.update({ where: { id: eve.user.id }, data: { keycloakSub: "kc-eve" } });
    expect((await ssoLogin("eve")).error).toBe("disabled");
    row = await prisma.user.findUnique({ where: { id: eve.user.id } });
    expect(row.status).toBe("disabled");
    expect(row.lastLoginMethod).toBe("password");
  });

  it("never matches the bot account", async () => {
    await registerUser(app);
    const bot = await ensureBot();
    idp.setUsers([kcUser("bot", { email: bot.email })]);
    expect((await ssoLogin("bot")).error).toBe("conflict");
    expect((await prisma.user.findUnique({ where: { id: bot.id } })).keycloakSub).toBeNull();
  });
});

describe("SSO login: « Relier mon compte Keycloak » (link intent)", () => {
  const def = () => prisma.channel.findFirst({ where: { isDefault: true } });

  it("links the session's account when the addresses match (web and desktop)", async () => {
    await registerUser(app);
    const bob = await registerUser(app, { email: "bob@charlesmurgat.test", username: "bob" });
    idp.setUsers([kcUser("bob")]);
    const started = await startLink(bob.token);
    const row = await prisma.ssoLogin.findUnique({ where: { id: started.loginId } });
    expect(row.linkUserId).toBe(bob.user.id);
    const { ex } = await ssoLogin("bob", undefined, { linkToken: bob.token });
    expect(ex.status).toBe(200);
    expect(ex.body.user).toMatchObject({ id: bob.user.id, ssoLinked: true, lastLoginMethod: "keycloak" });

    // Déjà relié : la même connexion depuis l'app de bureau (page de confirmation).
    const desk = await ssoLogin(
      "bob",
      { returnTo: "http://127.0.0.1:51236/sso", client: "desktop" },
      { linkToken: bob.token }
    );
    expect(desk.ex.body.user.id).toBe(bob.user.id);
  });

  it("never creates a second account when the Keycloak address differs: email_mismatch, nothing written", async () => {
    await registerUser(app);
    // Invitée avec son adresse personnelle ; son compte Keycloak a l'adresse de l'entreprise.
    const alice = await registerUser(app, { email: "alice.dupont@gmail.test", username: "alice" });
    idp.setUsers([kcUser("a.dupont")]);
    const before = await prisma.user.findUnique({ where: { id: alice.user.id } });
    const members = await prisma.membership.count({ where: { channelId: (await def()).id } });

    const web = await ssoLogin("a.dupont", undefined, { linkToken: alice.token });
    expect(web.error).toBe("email_mismatch");
    expect(`${web.loc.origin}${web.loc.pathname}`).toBe(WEB_RETURN);
    expect(await prisma.user.count()).toBe(2);
    expect(await prisma.user.findUnique({ where: { id: alice.user.id } })).toEqual(before);
    expect(await prisma.membership.count({ where: { channelId: (await def()).id } })).toBe(members);
    const ex = await exchange({ loginId: web.q.sso_login, code: "x", secret: web.started.secret });
    expect(ex.body).toEqual({ error: "invalid_code" });

    // App de bureau : refus direct, sans page de confirmation.
    const desk = await startLink(alice.token, {
      returnTo: "http://127.0.0.1:51237/sso",
      client: "desktop",
    });
    const { loc, q } = landing(await browse(desk, "a.dupont"));
    expect(`${loc.origin}${loc.pathname}`).toBe("http://127.0.0.1:51237/sso");
    expect(q).toEqual({ sso_login: desk.loginId, sso_error: "email_mismatch" });
    expect(await prisma.user.count()).toBe(2);

    // Sans « Relier » (écran de connexion), la même personne entre avec un
    // nouveau compte, comme tout compte du royaume.
    const plain = await ssoLogin("a.dupont");
    expect(plain.ex.status).toBe(200);
    expect(plain.ex.body.user.id).not.toBe(alice.user.id);
  });

  it("never switches to another chat account: its address (email_mismatch) or its Keycloak link (conflict)", async () => {
    await registerUser(app);
    const ann = await registerUser(app, { email: "ann.perso@gmail.test", username: "ann" });
    const carl = await registerUser(app, { email: "carl@charlesmurgat.test", username: "carl" });
    idp.setUsers([kcUser("carl"), kcUser("dora")]);
    // L'adresse Keycloak est celle d'un AUTRE compte du chat, pas encore relié.
    expect((await ssoLogin("carl", undefined, { linkToken: ann.token })).error).toBe(
      "email_mismatch"
    );
    expect((await prisma.user.findUnique({ where: { id: carl.user.id } })).keycloakSub).toBeNull();

    // Ce compte Keycloak est déjà relié à un autre compte du chat.
    const dora = await ssoLogin("dora");
    expect(dora.ex.status).toBe(200);
    expect((await ssoLogin("dora", undefined, { linkToken: ann.token })).error).toBe("conflict");
    expect((await prisma.user.findUnique({ where: { id: ann.user.id } })).keycloakSub).toBeNull();
  });

  it("needs a valid session for link: true; a token without link: true changes nothing", async () => {
    const admin = await registerUser(app);
    const body = { returnTo: WEB_RETURN, client: "web", link: true };
    const none = await request(app).post("/auth/sso/start").send(body);
    expect(none.status).toBe(401);
    expect(none.body).toEqual({ error: "unauthorized" });
    const bad = await request(app)
      .post("/auth/sso/start")
      .set("Authorization", "Bearer forged")
      .send(body);
    expect(bad.status).toBe(401);
    await prisma.user.update({ where: { id: admin.user.id }, data: { status: "disabled" } });
    expect((await authed(app, admin.token).post("/auth/sso/start").send(body)).status).toBe(401);
    expect(await prisma.ssoLogin.count()).toBe(0);

    const plain = await start({ returnTo: WEB_RETURN, client: "web" }, admin.token);
    expect((await prisma.ssoLogin.findUnique({ where: { id: plain.loginId } })).linkUserId).toBeNull();
  });
});

describe("SSO login: admin role", () => {
  it("grants isAdmin from the realm role admin-apps", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("realmadmin", { realmRoles: ["offline_access", "admin-apps"] })]);
    const { ex } = await ssoLogin("realmadmin");
    expect(ex.body.user).toMatchObject({ isAdmin: true, isOwner: false });
  });

  it("grants isAdmin from the client role <clientId>:admin, and links with it", async () => {
    await registerUser(app);
    const fred = await registerUser(app, { email: "fred@charlesmurgat.test" });
    expect(fred.user.isAdmin).toBe(false);
    idp.setUsers([kcUser("fred", { clientRoles: { [CLIENT_ID]: ["admin"] } })]);
    const { ex } = await ssoLogin("fred");
    expect(ex.body.user).toMatchObject({ id: fred.user.id, isAdmin: true });
  });

  it("ignores the same role name on another client, honours KEYCLOAK_ADMIN_ROLES", async () => {
    await registerUser(app);
    idp.setUsers([
      kcUser("gina", { clientRoles: { "other-app": ["admin"] } }),
      kcUser("hugo", { realmRoles: ["chat-admins"] }),
    ]);
    expect((await ssoLogin("gina")).ex.body.user.isAdmin).toBe(false);
    setSsoEnv({ KEYCLOAK_ADMIN_ROLES: "chat-admins, other-app:boss" });
    expect((await ssoLogin("hugo")).ex.body.user.isAdmin).toBe(true);
  });

  it("never demotes an admin who has no Keycloak admin role", async () => {
    await registerUser(app);
    const ida = await registerUser(app, { email: "ida@charlesmurgat.test" });
    await prisma.user.update({ where: { id: ida.user.id }, data: { isAdmin: true } });
    idp.setUsers([kcUser("ida")]);
    expect((await ssoLogin("ida")).ex.body.user.isAdmin).toBe(true);
    expect((await ssoLogin("ida")).ex.body.user.isAdmin).toBe(true);
  });
});

describe("GET /auth/sso/callback", () => {
  it("400 page for an unknown state; a replayed or expired one goes back to the web app (sso_error=expired), not to a native app", async () => {
    const unknown = await request(app).get("/auth/sso/callback?code=abc&state=nope");
    expect(unknown.status).toBe(400);
    expect(unknown.headers["content-type"]).toMatch(/text\/html/);
    expect(unknown.headers["referrer-policy"]).toBe("no-referrer");
    expect(unknown.headers["cache-control"]).toBe("no-store");
    expect(unknown.headers.location).toBeUndefined();
    expect(unknown.text).toContain("Ce lien de connexion a expiré. Recommencez depuis l'application.");

    await registerUser(app);
    idp.setUsers([kcUser("jo")]);
    const started = await start();
    const u = new URL(started.url);
    u.searchParams.set("login_hint", "jo");
    const kc = await fetch(u, { redirect: "manual" });
    const search = new URL(kc.headers.get("location")).search;
    const first = await request(app).get(`/auth/sso/callback${search}`);
    expect(first.status).toBe(302);
    expect(first.headers["referrer-policy"]).toBe("no-referrer");
    expect(first.headers["cache-control"]).toBe("no-store");
    const issued = await prisma.ssoLogin.findUnique({ where: { id: started.loginId } });
    // Retour arrière depuis le chat vers la page Keycloak, dont la session
    // renvoie aussitôt ici avec l'ancien `state` : de retour dans le chat (pas
    // une page d'erreur de l'API), sans code, et la ligne n'est pas touchée.
    const replay = await request(app).get(`/auth/sso/callback${search}`);
    expect(landing(replay).q).toEqual({ sso_login: started.loginId, sso_error: "expired" });
    expect(`${landing(replay).loc.origin}${landing(replay).loc.pathname}`).toBe(WEB_RETURN);
    expect(await prisma.ssoLogin.findUnique({ where: { id: started.loginId } })).toEqual(issued);
    // Le code émis au premier retour reste échangeable.
    const ex = await exchange({
      loginId: started.loginId,
      code: landing(first).q.sso_code,
      secret: started.secret,
    });
    expect(ex.status).toBe(200);
    // Et après l'échange aussi.
    expect(landing(await request(app).get(`/auth/sso/callback${search}`)).q.sso_error).toBe(
      "expired"
    );

    // Plus de 10 min chez Keycloak.
    const late = await start();
    await prisma.ssoLogin.update({
      where: { id: late.loginId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(landing(await browse(late, "jo")).q).toEqual({
      sso_login: late.loginId,
      sso_error: "expired",
    });

    // App de bureau, Android : la page « expirée », jamais de redirection.
    for (const body of [
      { returnTo: "http://127.0.0.1:40124/sso", client: "desktop" },
      { returnTo: "com.charlesmurgat.chat://sso", client: "android" },
    ]) {
      const native = await start(body);
      const nu = new URL(native.url);
      nu.searchParams.set("login_hint", "jo");
      const nkc = await fetch(nu, { redirect: "manual" });
      const nsearch = new URL(nkc.headers.get("location")).search;
      expect((await request(app).get(`/auth/sso/callback${nsearch}`)).status).toBe(200);
      const again = await request(app).get(`/auth/sso/callback${nsearch}`);
      expect(again.status).toBe(400);
      expect(again.headers.location).toBeUndefined();
      expect(again.text).toContain("Ce lien de connexion a expiré.");
    }
  });

  it("cancel on Keycloak → sso_error=cancelled; other errors → server_error", async () => {
    const started = await start({ returnTo: "http://127.0.0.1:40123/sso", client: "desktop" });
    const { loc, q } = landing(await browse(started, null, { cancel: true }));
    expect(`${loc.origin}${loc.pathname}`).toBe("http://127.0.0.1:40123/sso");
    expect(q).toEqual({ sso_login: started.loginId, sso_error: "cancelled" });
    // Plus d'échange possible pour cette connexion.
    const ex = await exchange({ loginId: started.loginId, code: "x", secret: started.secret });
    expect(ex.status).toBe(400);
    expect(ex.body).toEqual({ error: "invalid_code" });

    const other = await start({ returnTo: "com.charlesmurgat.chat://sso", client: "android" });
    const res = await request(app).get(
      `/auth/sso/callback?error=temporarily_unavailable&state=${other.loginId}`
    );
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(
      `com.charlesmurgat.chat://sso?sso_login=${other.loginId}&sso_error=server_error`
    );
  });

  it("redirects to the desktop loopback and the Android scheme with a result code", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("kim")]);
    const desk = await ssoLogin("kim", { returnTo: "http://127.0.0.1:51234/sso", client: "desktop" });
    expect(`${desk.loc.origin}${desk.loc.pathname}`).toBe("http://127.0.0.1:51234/sso");
    expect(desk.ex.status).toBe(200);
    const droid = await ssoLogin("kim", { returnTo: "com.charlesmurgat.chat://sso", client: "android" });
    expect(droid.loc.href.startsWith("com.charlesmurgat.chat://sso?sso_login=")).toBe(true);
    expect(droid.ex.status).toBe(200);
  });

  it("desktop/Android: no code before the person confirms on the server's page", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("kim", { firstName: "<b>Kim</b>" })]);
    // Connexion lancée par un tiers (sur le TSE : un autre utilisateur, vers SON
    // port local) qui garde le secret et envoie l'adresse Keycloak à « kim ».
    const started = await start({ returnTo: "http://127.0.0.1:51234/sso", client: "desktop" });
    const page = await browse(started, "kim");
    expect(page.status).toBe(200);
    expect(page.headers.location).toBeUndefined();
    expect(page.headers["content-type"]).toMatch(/text\/html/);
    expect(page.headers["cache-control"]).toBe("no-store");
    expect(page.headers["referrer-policy"]).toBe("no-referrer");
    expect(page.headers["content-security-policy"]).toContain(
      "form-action 'self' http://127.0.0.1:51234;"
    );
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    // Qui se connecte, à quelle app (texte échappé), et l'invitation à annuler.
    expect(page.text).toContain(
      "Connecter l'application Chat de bureau en tant que &#60;b&#62;Kim&#60;/b&#62; Test ?"
    );
    expect(page.text).not.toContain("<b>Kim");
    expect(page.text).toContain("kim@charlesmurgat.test");
    expect(page.text).toMatch(/Connexion demandée à \d\d:\d\d\./);
    expect(page.text).toContain("Vous n'avez pas lancé cette connexion vous-même");
    const form = confirmForm(page);
    expect(form.login).toBe(started.loginId);
    expect(form.confirm).toBeTruthy();

    // Le tiers a le secret, mais aucun code n'existe encore.
    const row = await prisma.ssoLogin.findUnique({ where: { id: started.loginId } });
    expect(row.codeHash).toBeNull();
    expect(row.confirmHash).toBe(crypto.createHash("sha256").update(form.confirm).digest("hex"));
    for (const code of ["x", form.confirm]) {
      const ex = await exchange({ loginId: started.loginId, code, secret: started.secret });
      expect(ex.body).toEqual({ error: "invalid_code" });
    }
    // Ni sans le jeton de la page, ni avec un faux.
    for (const bad of [{ login: form.login }, { ...form, confirm: "devine" }, { ...form, login: "x" }]) {
      const res = await confirm(bad);
      expect(res.status).toBe(400);
      expect(res.headers.location).toBeUndefined();
      expect(res.text).toContain("Ce lien de connexion a expiré.");
    }

    // « Connecter » : renvoi vers l'app avec le code ; un double envoi du
    // formulaire (double clic) renvoie le même code.
    const { loc, q } = landing(await confirm(form));
    expect(`${loc.origin}${loc.pathname}`).toBe("http://127.0.0.1:51234/sso");
    expect(q.sso_login).toBe(started.loginId);
    expect(q.sso_code).toBeTruthy();
    expect(landing(await confirm(form)).q.sso_code).toBe(q.sso_code);
    const ok = await exchange({ loginId: q.sso_login, code: q.sso_code, secret: started.secret });
    expect(ok.status).toBe(200);
    expect(ok.body.user.username).toBe("kim");
    // Après l'échange, la page ne sert plus.
    expect((await confirm(form)).status).toBe(400);
  });

  it("desktop/Android: « Annuler » on the confirmation page cancels the login", async () => {
    await registerUser(app);
    const noe = await registerUser(app, {
      email: "noe@charlesmurgat.test",
      username: "noe",
      displayName: "Noe Test",
    });
    const before = await prisma.user.findUnique({ where: { id: noe.user.id } });
    idp.setUsers([kcUser("noe")]);
    const started = await start({ returnTo: "com.charlesmurgat.chat://sso", client: "android" });
    const page = await browse(started, "noe");
    expect(page.text).toContain("Connecter l'application Chat Android en tant que Noe Test ?");
    expect(page.headers["content-security-policy"]).toContain(
      "form-action 'self' com.charlesmurgat.chat:;"
    );
    const form = confirmForm(page);
    const res = await confirm(form, "cancel");
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(
      `com.charlesmurgat.chat://sso?sso_login=${started.loginId}&sso_error=cancelled`
    );
    expect((await confirm(form)).status).toBe(400);
    // Aucune connexion Keycloak comptée : dernière connexion inchangée (le
    // compte, lui, est relié par son adresse vérifiée, comme il le serait à sa
    // prochaine vraie connexion).
    const after = await prisma.user.findUnique({ where: { id: noe.user.id } });
    expect(after).toMatchObject({
      lastLoginAt: before.lastLoginAt,
      lastLoginMethod: "password",
      keycloakSub: "kc-noe",
    });

    // Page laissée ouverte au-delà de 2 min : expirée.
    const late = await start({ returnTo: "http://127.0.0.1:51235/sso", client: "desktop" });
    const lateForm = confirmForm(await browse(late, "noe"));
    await prisma.ssoLogin.update({
      where: { id: late.loginId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await confirm(lateForm)).status).toBe(400);
  });

  it("rejects a bad nonce, a wrong issuer, a bad signature or a foreign azp", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("mal")]);
    const cases = [
      { idToken: { nonce: "forged" } },
      { idToken: { iss: "http://evil.test/realms/charlesmurgat" } },
      { idToken: { aud: "another-client" } },
      { idToken: { exp: Math.floor(Date.now() / 1000) - 3600 } },
      { badSignature: true },
      { accessToken: { azp: "another-client" } },
      { accessToken: { iss: "http://evil.test/realms/charlesmurgat" } },
    ];
    for (const tamper of cases) {
      idp.setTamper(tamper);
      const r = await ssoLogin("mal");
      expect(r.error, JSON.stringify(tamper)).toBe("server_error");
    }
    expect(await prisma.user.count()).toBe(1);
    idp.setTamper(null);
    expect((await ssoLogin("mal")).ex.status).toBe(200);
  });
});

describe("POST /auth/sso/exchange", () => {
  it("is single use, needs the right secret and code, and expires", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("lea")]);
    const started = await start();
    const { q } = landing(await browse(started, "lea"));
    const good = { loginId: q.sso_login, code: q.sso_code, secret: started.secret };

    expect((await exchange({ ...good, secret: "wrong" })).body).toEqual({ error: "invalid_code" });
    expect((await exchange({ ...good, code: "wrong" })).status).toBe(400);
    expect((await exchange({ ...good, loginId: "unknown" })).status).toBe(400);
    expect((await exchange({ loginId: good.loginId })).status).toBe(400);
    // Les tentatives ratées ne consomment pas le code.
    const ok = await exchange(good);
    expect(ok.status).toBe(200);
    expect(ok.body.user.username).toBe("lea");
    const again = await exchange(good);
    expect(again.status).toBe(400);
    expect(again.body).toEqual({ error: "invalid_code" });

    const s2 = await start();
    const r2 = landing(await browse(s2, "lea")).q;
    const row = await prisma.ssoLogin.findUnique({ where: { id: r2.sso_login } });
    // Code de résultat : 2 min, seule son empreinte est gardée.
    expect(row.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(2 * 60_000);
    expect(row.codeHash).toBe(crypto.createHash("sha256").update(r2.sso_code).digest("hex"));
    expect(row.pkceVerifier).toBe("");
    await prisma.ssoLogin.update({
      where: { id: r2.sso_login },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await exchange({ loginId: r2.sso_login, code: r2.sso_code, secret: s2.secret });
    expect(expired.status).toBe(400);
  });

  it("refuses an account disabled between the callback and the exchange", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("max")]);
    const started = await start();
    const { q } = landing(await browse(started, "max"));
    await prisma.user.update({ where: { keycloakSub: "kc-max" }, data: { status: "disabled" } });
    const res = await exchange({ loginId: q.sso_login, code: q.sso_code, secret: started.secret });
    expect(res.status).toBe(400);
  });
});

describe("GET /auth/sso/directory", () => {
  async function setupDirectory() {
    const admin = await registerUser(app, { email: "admin@charlesmurgat.test", username: "admin" });
    idp.setUsers([kcUser("admin"), kcUser("linked")]);
    await ssoLogin("admin");
    await ssoLogin("linked");
    await registerUser(app, { email: "found@charlesmurgat.test", username: "found" });
    await registerUser(app, { email: "unver@charlesmurgat.test", username: "unver" });
    await registerUser(app, { email: "off@charlesmurgat.test", username: "off" });
    await registerUser(app, { email: "nobody@charlesmurgat.test", username: "nobody" });
    await ensureBot();
    idp.setUsers([
      kcUser("admin"),
      kcUser("linked"),
      kcUser("found", { email: "FOUND@charlesmurgat.test" }),
      kcUser("unver", { emailVerified: false }),
      kcUser("off", { enabled: false }),
    ]);
    return admin;
  }
  const statuses = (body) => Object.fromEntries(body.users.map((u) => [u.username, u.keycloak]));

  it("reports each chat account's Keycloak status (bot excluded)", async () => {
    const admin = await setupDirectory();
    const res = await authed(app, admin.token).get("/auth/sso/directory");
    expect(res.status).toBe(200);
    expect(res.body.available).toBe(true);
    expect(res.body.reason).toBeUndefined();
    expect(statuses(res.body)).toEqual({
      admin: "linked",
      linked: "linked",
      found: "found",
      unver: "unverified",
      off: "disabled",
      nobody: "missing",
    });
    expect(res.body.users.map((u) => u.username)).not.toContain(BOT_USERNAME);
    const linked = res.body.users.find((u) => u.username === "linked");
    expect(Object.keys(linked).sort()).toEqual(
      [
        "displayName",
        "email",
        "id",
        "isAdmin",
        "keycloak",
        "lastLoginAt",
        "lastLoginMethod",
        "status",
        "username",
      ].sort()
    );
    expect(linked.lastLoginMethod).toBe("keycloak");

    setSsoEnv({ KEYCLOAK_TRUST_UNVERIFIED_EMAIL: "1" });
    const trusted = await authed(app, admin.token).get("/auth/sso/directory?refresh=1");
    expect(statuses(trusted.body).unver).toBe("found");
  });

  it("a linked account whose Keycloak account was deleted is missing, even if recreated with its email", async () => {
    const admin = await registerUser(app, { email: "admin@charlesmurgat.test", username: "admin" });
    idp.setUsers([kcUser("admin"), kcUser("rita")]);
    await ssoLogin("rita");
    // L'informatique supprime le compte Keycloak relié et recrée la personne.
    idp.setUsers([kcUser("admin"), kcUser("rita", { sub: "kc-rita-recreated" })]);
    const res = await authed(app, admin.token).get("/auth/sso/directory?refresh=1");
    expect(statuses(res.body).rita).toBe("missing");
    // C'est bien ce qui l'attend : sa connexion Keycloak est refusée.
    expect((await ssoLogin("rita")).error).toBe("conflict");
  });

  it("caches the list 5 min (refresh=1 bypasses) and refetches the service token on 401", async () => {
    const admin = await setupDirectory();
    const before = idp.stats.adminRequests;
    await authed(app, admin.token).get("/auth/sso/directory");
    await authed(app, admin.token).get("/auth/sso/directory");
    expect(idp.stats.adminRequests - before).toBe(1);
    await authed(app, admin.token).get("/auth/sso/directory?refresh=1");
    expect(idp.stats.adminRequests - before).toBe(2);

    const tokens = idp.stats.clientCredentials;
    idp.revokeServiceTokens();
    const res = await authed(app, admin.token).get("/auth/sso/directory?refresh=1");
    expect(res.body.available).toBe(true);
    expect(idp.stats.clientCredentials - tokens).toBe(1);
  });

  it("is unavailable (with a reason) when the service account lacks view-users", async () => {
    const admin = await setupDirectory();
    idp.setAdminForbidden(true);
    const res = await authed(app, admin.token).get("/auth/sso/directory?refresh=1");
    expect(res.status).toBe(200);
    expect(res.body.available).toBe(false);
    expect(res.body.reason).toMatch(/view-users/);
    expect(statuses(res.body)).toEqual({
      admin: "linked",
      linked: "linked",
      found: "unknown",
      unver: "unknown",
      off: "unknown",
      nobody: "unknown",
    });
  });

  it("is unavailable when Keycloak is unreachable or not configured", async () => {
    const admin = await setupDirectory();
    setSsoEnv({ KEYCLOAK_INTERNAL_URL: "http://127.0.0.1:9" });
    const down = await authed(app, admin.token).get("/auth/sso/directory?refresh=1");
    expect(down.body.available).toBe(false);
    expect(down.body.reason).toBeTruthy();
    clearSsoEnv();
    const off = await authed(app, admin.token).get("/auth/sso/directory");
    expect(off.body.available).toBe(false);
    expect(off.body.users.length).toBe(6);
  });

  it("is admin only", async () => {
    await registerUser(app);
    const member = await registerUser(app);
    expect((await authed(app, member.token).get("/auth/sso/directory")).status).toBe(403);
    expect((await request(app).get("/auth/sso/directory")).status).toBe(401);
  });
});

describe("Password login switch", () => {
  it("PUT /auth/sso/settings turns password login off for every password route", async () => {
    const admin = await registerUser(app);
    const member = await registerUser(app, { email: "pw@charlesmurgat.test", password: "secret12" });
    const off = await authed(app, admin.token).put("/auth/sso/settings").send({ passwordLogin: false });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ passwordLogin: false });
    expect((await request(app).get("/auth/sso/config")).body).toEqual({
      enabled: true,
      passwordLogin: false,
    });

    const refused = { error: "password_login_disabled" };
    const login = await request(app)
      .post("/auth/login")
      .send({ emailOrUsername: "pw@charlesmurgat.test", password: "secret12" });
    expect(login.status).toBe(403);
    expect(login.body).toEqual(refused);
    const register = await request(app)
      .post("/auth/register")
      .send({ email: "n@t.test", username: "nnn", displayName: "N", password: "secret12" });
    expect(register.status).toBe(403);
    expect(register.body).toEqual(refused);
    const forgot = await request(app)
      .post("/auth/forgot-password")
      .send({ emailOrUsername: "pw@charlesmurgat.test" });
    expect(forgot.status).toBe(403);
    expect(forgot.body).toEqual(refused);
    const reset = await request(app)
      .post("/auth/reset-password")
      .send({ token: "whatever-token", password: "secret34" });
    expect(reset.status).toBe(403);
    expect(reset.body).toEqual(refused);
    const pw = await authed(app, member.token)
      .patch("/auth/me")
      .send({ currentPassword: "secret12", newPassword: "secret34" });
    expect(pw.status).toBe(403);
    expect(pw.body).toEqual(refused);
    // Le nom affiché reste modifiable, la session déjà ouverte aussi.
    const name = await authed(app, member.token).patch("/auth/me").send({ displayName: "Nouveau" });
    expect(name.status).toBe(200);
    expect(name.body.user.displayName).toBe("Nouveau");

    // Keycloak marche toujours.
    idp.setUsers([kcUser("pw")]);
    expect((await ssoLogin("pw")).ex.status).toBe(200);

    const on = await authed(app, admin.token).put("/auth/sso/settings").send({ passwordLogin: true });
    expect(on.body).toEqual({ passwordLogin: true });
    const back = await request(app)
      .post("/auth/login")
      .send({ emailOrUsername: "pw@charlesmurgat.test", password: "secret12" });
    expect(back.status).toBe(200);
  });

  it("PASSWORD_LOGIN_FORCE=1 keeps password login whatever the setting", async () => {
    const admin = await registerUser(app, { username: "forced", password: "secret12" });
    await authed(app, admin.token).put("/auth/sso/settings").send({ passwordLogin: false });
    setSsoEnv({ PASSWORD_LOGIN_FORCE: "1" });
    expect((await request(app).get("/auth/sso/config")).body.passwordLogin).toBe(true);
    const login = await request(app)
      .post("/auth/login")
      .send({ emailOrUsername: "forced", password: "secret12" });
    expect(login.status).toBe(200);
    const put = await authed(app, admin.token).put("/auth/sso/settings").send({ passwordLogin: false });
    expect(put.body).toEqual({ passwordLogin: true });
  });

  it("changes nothing when SSO is off (409 on the switch, stored setting ignored)", async () => {
    const admin = await registerUser(app, { username: "boss", password: "secret12" });
    await authed(app, admin.token).put("/auth/sso/settings").send({ passwordLogin: false });
    clearSsoEnv();
    const put = await authed(app, admin.token).put("/auth/sso/settings").send({ passwordLogin: false });
    expect(put.status).toBe(409);
    expect(put.body).toEqual({ error: "sso_disabled" });
    expect((await request(app).get("/auth/sso/config")).body).toEqual({
      enabled: false,
      passwordLogin: true,
    });
    const login = await request(app)
      .post("/auth/login")
      .send({ emailOrUsername: "boss", password: "secret12" });
    expect(login.status).toBe(200);
    expect((await authed(app, admin.token).put("/auth/sso/settings").send({ passwordLogin: true })).body).toEqual({ passwordLogin: true });
  });

  it("is admin only and validates its body", async () => {
    const admin = await registerUser(app);
    const member = await registerUser(app);
    const res = await authed(app, member.token).put("/auth/sso/settings").send({ passwordLogin: false });
    expect(res.status).toBe(403);
    expect((await authed(app, admin.token).put("/auth/sso/settings").send({})).status).toBe(400);
    expect((await request(app).get("/auth/sso/config")).body.passwordLogin).toBe(true);
  });

  it("invitations: refused once password login is off; a pending one is honoured by a Keycloak first login", async () => {
    const admin = await registerUser(app);
    const inv = await authed(app, admin.token)
      .post("/auth/invitations")
      .send({ email: "Xavier@CharlesMurgat.test" });
    expect(inv.status).toBe(200);
    idp.setUsers([kcUser("xavier")]);
    expect((await ssoLogin("xavier")).ex.status).toBe(200);
    const list = await authed(app, admin.token).get("/auth/invitations");
    const xavier = list.body.invitations.find((i) => i.email === "xavier@charlesmurgat.test");
    expect(xavier.acceptedAt).toBeTruthy();
    expect(xavier.pending).toBe(false);

    await authed(app, admin.token).put("/auth/sso/settings").send({ passwordLogin: false });
    const refused = await authed(app, admin.token)
      .post("/auth/invitations")
      .send({ email: "yves@charlesmurgat.test" });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ error: "password_login_disabled" });
    expect(await prisma.invitation.count({ where: { email: "yves@charlesmurgat.test" } })).toBe(0);
    // La liste reste lisible.
    expect((await authed(app, admin.token).get("/auth/invitations")).status).toBe(200);
  });

  it("bootstrap registration is refused too once password login is off", async () => {
    await prisma.appSetting.create({ data: { key: "passwordLogin", value: false } });
    const res = await request(app)
      .post("/auth/register")
      .send({ email: "first@t.test", username: "first", displayName: "F", password: "secret12" });
    expect(res.status).toBe(403);
    clearSsoEnv();
    const ok = await request(app)
      .post("/auth/register")
      .send({ email: "first@t.test", username: "first", displayName: "F", password: "secret12" });
    expect(ok.status).toBe(200);
  });
});

describe("Login tracking and account fields", () => {
  it("records the last login method and exposes the account fields to the account only", async () => {
    const reg = await registerUser(app, { email: "tom@charlesmurgat.test", username: "tom", password: "secret12" });
    expect(reg.user).toMatchObject({
      ssoLinked: false,
      hasPassword: true,
      lastLoginMethod: "password",
    });
    expect(reg.user.lastLoginAt).toBeTruthy();

    await prisma.user.update({ where: { id: reg.user.id }, data: { lastLoginAt: null, lastLoginMethod: null } });
    const login = await request(app)
      .post("/auth/login")
      .send({ emailOrUsername: "tom", password: "secret12" });
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ lastLoginMethod: "password", ssoLinked: false, hasPassword: true });
    expect(login.body.user.lastLoginAt).toBeTruthy();
    expect(login.body.user.keycloakSub).toBeUndefined();
    expect(login.body.user.passwordHash).toBeUndefined();

    idp.setUsers([kcUser("tom")]);
    const sso = await ssoLogin("tom");
    expect(sso.ex.body.user).toMatchObject({ lastLoginMethod: "keycloak", ssoLinked: true });
    const me = await authed(app, login.body.token).get("/auth/me");
    expect(me.body.user).toMatchObject({ lastLoginMethod: "keycloak", ssoLinked: true, hasPassword: true });

    // Réinitialisation du mot de passe = connexion par mot de passe.
    await request(app).post("/auth/forgot-password").send({ emailOrUsername: "tom" });
    const pr = await prisma.passwordReset.findFirst({ where: { userId: reg.user.id } });
    const reset = await request(app)
      .post("/auth/reset-password")
      .send({ token: pr.token, password: "secret56" });
    expect(reset.status).toBe(200);
    expect(reset.body.user.lastLoginMethod).toBe("password");

    // Liste d'admin : mêmes champs ; jamais keycloakSub ni empreinte.
    const users = await authed(app, reg.token).get("/auth/users");
    const tom = users.body.users.find((u) => u.id === reg.user.id);
    expect(tom).toMatchObject({ ssoLinked: true, hasPassword: true, lastLoginMethod: "password" });
    expect(tom.keycloakSub).toBeUndefined();
    expect(tom.passwordHash).toBeUndefined();

    // Les autres membres ne voient pas l'état de connexion.
    const other = await registerUser(app);
    const dir = await authed(app, other.token).get("/users");
    const seen = dir.body.users.find((u) => u.id === reg.user.id);
    expect(seen).toBeTruthy();
    expect(seen.lastLoginAt).toBeUndefined();
    expect(seen.hasPassword).toBeUndefined();
  });

  it("counts a Keycloak login only at the exchange, where a session is issued", async () => {
    await registerUser(app);
    const una = await registerUser(app, { email: "una@charlesmurgat.test", username: "una" });
    const before = await prisma.user.findUnique({ where: { id: una.user.id } });
    idp.setUsers([kcUser("una"), kcUser("vic")]);

    // Web : retour de Keycloak, code jamais échangé.
    const started = await start();
    const { q } = landing(await browse(started, "una"));
    let row = await prisma.user.findUnique({ where: { id: una.user.id } });
    expect(row).toMatchObject({ keycloakSub: "kc-una", lastLoginMethod: "password" });
    expect(row.lastLoginAt).toEqual(before.lastLoginAt);
    const ex = await exchange({ loginId: q.sso_login, code: q.sso_code, secret: started.secret });
    expect(ex.body.user.lastLoginMethod).toBe("keycloak");
    row = await prisma.user.findUnique({ where: { id: una.user.id } });
    expect(row.lastLoginMethod).toBe("keycloak");
    expect(row.lastLoginAt.getTime()).toBeGreaterThan(before.lastLoginAt.getTime());

    // Compte créé par Keycloak : pas de dernière connexion avant l'échange.
    const vic = await start({ returnTo: "http://127.0.0.1:51238/sso", client: "desktop" });
    confirmForm(await browse(vic, "vic"));
    const created = await prisma.user.findUnique({ where: { keycloakSub: "kc-vic" } });
    expect(created).toMatchObject({ lastLoginAt: null, lastLoginMethod: null });
  });

  it("an account created by Keycloak has no password: password login and change are refused", async () => {
    await registerUser(app);
    idp.setUsers([kcUser("nopw")]);
    const { ex } = await ssoLogin("nopw");
    const login = await request(app)
      .post("/auth/login")
      .send({ emailOrUsername: "nopw", password: "anything" });
    expect(login.status).toBe(401);
    expect(login.body).toEqual({ error: "invalid_credentials" });
    const change = await authed(app, ex.body.token)
      .patch("/auth/me")
      .send({ currentPassword: "anything", newPassword: "secret34" });
    expect(change.status).toBe(403);
    expect(change.body).toEqual({ error: "invalid_current_password" });
  });

  it("deleting an account removes its pending SSO logins", async () => {
    const admin = await registerUser(app);
    idp.setUsers([kcUser("gone")]);
    const { ex } = await ssoLogin("gone");
    const id = ex.body.user.id;
    expect(await prisma.ssoLogin.count({ where: { userId: id } })).toBe(1);
    await authed(app, admin.token).patch(`/auth/users/${id}`).send({ status: "disabled" });
    const del = await authed(app, admin.token).delete(`/auth/users/${id}`);
    expect(del.status).toBe(200);
    expect(await prisma.ssoLogin.count({ where: { userId: id } })).toBe(0);
  });
});
