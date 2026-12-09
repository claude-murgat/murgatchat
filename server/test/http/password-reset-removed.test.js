import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { readFileSync } from "node:fs";
import { createServer } from "../../src/index.ts";
import { registerUser } from "../helpers/api.js";
import { prisma } from "../helpers/db.js";

// « Mot de passe oublié » supprimé : toutes les adresses @charlesmurgat.com
// arrivent dans une boîte mail commune, un lien de réinitialisation envoyé par
// e-mail permettait à n'importe quel collègue de prendre n'importe quel compte.
// Les trois routes restent en 410 pour les clients antérieurs (app de bureau
// 1.6.30, anciens APK, PWA en cache), qui affichent alors une erreur au lieu de
// « e-mail envoyé ». Connexion par mot de passe coupée : toujours 410
// (sso.test.js, « Password login switch »).

let app, io;
beforeAll(() => {
  ({ app, io } = createServer());
});
afterAll(() => {
  io.close();
});

// `error` est affiché tel quel par les anciens clients (web : en rouge sous le
// formulaire ; Android : alerte « Erreur ») : une phrase en français, pas un code.
const removed = {
  error:
    "« Mot de passe oublié » n'existe plus : connectez-vous avec Keycloak ou contactez l'administrateur du chat.",
  code: "password_reset_removed",
};

describe("password reset removed", () => {
  it("the three old routes answer 410 with a French message (code password_reset_removed), and change nothing", async () => {
    await registerUser(app); // bootstrap admin
    const user = await registerUser(app, { username: "lea", password: "secret12" });
    const before = await prisma.user.findUnique({ where: { id: user.user.id } });

    const forgot = await request(app)
      .post("/auth/forgot-password")
      .send({ emailOrUsername: user.user.email });
    expect(forgot.status).toBe(410);
    expect(forgot.body).toEqual(removed);
    // Compte inconnu, corps vide : même réponse.
    const unknown = await request(app).post("/auth/forgot-password").send({ emailOrUsername: "nobody" });
    expect(unknown.status).toBe(410);
    expect(unknown.body).toEqual(removed);
    expect((await request(app).post("/auth/forgot-password").send({})).body).toEqual(removed);

    const check = await request(app).get("/auth/password-reset/0123456789abcdef0123456789abcdef");
    expect(check.status).toBe(410);
    expect(check.body).toEqual(removed);

    const reset = await request(app)
      .post("/auth/reset-password")
      .send({ token: "0123456789abcdef0123456789abcdef", password: "hijack99" });
    expect(reset.status).toBe(410);
    expect(reset.body).toEqual(removed);
    expect(reset.body.token).toBeUndefined();

    // Mot de passe inchangé : l'ancien marche, celui « choisi » au reset non.
    const after = await prisma.user.findUnique({ where: { id: user.user.id } });
    expect(after.passwordHash).toBe(before.passwordHash);
    expect(await bcrypt.compare("secret12", after.passwordHash)).toBe(true);
    const login = await request(app).post("/auth/login").send({ emailOrUsername: "lea", password: "secret12" });
    expect(login.status).toBe(200);
    const hijack = await request(app).post("/auth/login").send({ emailOrUsername: "lea", password: "hijack99" });
    expect(hijack.status).toBe(401);
  });

  // Invitations en attente au moment de la mise à jour : envoyées par e-mail
  // (boîte commune) avant cette version, elles expirent dans la migration.
  // La base de test est créée sans historique de migrations : on rejoue ici les
  // UPDATE de la migration (son DROP TABLE a déjà eu lieu).
  it("the migration expires invitations still pending (e-mailed before the upgrade), and only those", async () => {
    const admin = await registerUser(app);
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const invite = (email, data) =>
      prisma.invitation.create({ data: { email, token: `tok-${email}`, invitedBy: admin.user.id, ...data } });
    const pending = await invite("pending@test.local", { expiresAt: new Date(now + 6 * day) });
    const accepted = await invite("accepted@test.local", {
      expiresAt: new Date(now + 6 * day),
      acceptedAt: new Date(now - day),
    });
    const expired = await invite("expired@test.local", { expiresAt: new Date(now - 2 * day) });

    const sql = readFileSync(
      new URL("../../prisma/migrations/20261209100000_drop_password_reset/migration.sql", import.meta.url),
      "utf8"
    ).replace(/--.*$/gm, "");
    const updates = sql
      .split(";")
      .map((stmt) => stmt.trim())
      .filter((stmt) => /^UPDATE\b/i.test(stmt));
    expect(updates).toHaveLength(1);
    for (const stmt of updates) await prisma.$executeRawUnsafe(stmt);

    // L'ancien lien ne mène plus à rien : « Expirée », inscription refusée.
    const check = await request(app).get(`/auth/invitations/${pending.token}`);
    expect(check.body).toMatchObject({ email: "pending@test.local", valid: false, expired: true });
    const reg = await request(app).post("/auth/register").send({
      token: pending.token,
      email: "pending@test.local",
      username: "imposteur",
      displayName: "Imposteur",
      password: "hijack99",
    });
    expect(reg.status).toBe(403);
    expect(reg.body).toEqual({ error: "invitation_expired" });
    const list = await request(app)
      .get("/auth/invitations")
      .set("Authorization", `Bearer ${admin.token}`);
    expect(list.body.invitations.find((i) => i.id === pending.id).pending).toBe(false);

    const row = (inv) => prisma.invitation.findUnique({ where: { id: inv.id } });
    expect((await row(pending)).expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
    // Acceptée ou déjà expirée : inchangée.
    expect((await row(accepted)).expiresAt).toEqual(accepted.expiresAt);
    expect((await row(expired)).expiresAt).toEqual(expired.expiresAt);
    expect(await prisma.user.findUnique({ where: { username: "imposteur" } })).toBeNull();

    // L'admin refait l'invitation : le nouveau code, remis en main propre, marche.
    const again = await request(app)
      .post("/auth/invitations")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ email: "pending@test.local" });
    expect(again.status).toBe(200);
    expect((await request(app).get(`/auth/invitations/${again.body.token}`)).body.valid).toBe(true);
  });

  it("has no PasswordReset model nor table any more", async () => {
    expect(prisma.passwordReset).toBeUndefined();
    const [row] = await prisma.$queryRaw`SELECT to_regclass('public."PasswordReset"')::text AS name`;
    expect(row.name).toBeNull();
  });
});
