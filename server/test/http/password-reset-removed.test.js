import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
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

const removed = { error: "password_reset_removed" };

describe("password reset removed", () => {
  it("the three old routes answer 410 password_reset_removed, and change nothing", async () => {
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

  it("has no PasswordReset model nor table any more", async () => {
    expect(prisma.passwordReset).toBeUndefined();
    const [row] = await prisma.$queryRaw`SELECT to_regclass('public."PasswordReset"')::text AS name`;
    expect(row.name).toBeNull();
  });
});
