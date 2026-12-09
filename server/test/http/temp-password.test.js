import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "../../src/index.ts";
import { setTemporaryPassword, temporaryPassword } from "../../src/tempPassword.ts";
import { registerUser } from "../helpers/api.js";
import { prisma } from "../helpers/db.js";

// Plus de « Mot de passe oublié » (boîte mail commune) : sans recours Keycloak,
// l'écran de connexion envoie vers l'administrateur du chat, qui pose un mot de
// passe temporaire depuis le serveur (scripts/set-password.js) et le donne de
// vive voix.

let app, io;
beforeAll(() => {
  ({ app, io } = createServer());
});
afterAll(() => {
  io.close();
});

const serverRoot = fileURLToPath(new URL("../..", import.meta.url));
const login = (emailOrUsername, password) =>
  request(app).post("/auth/login").send({ emailOrUsername, password });

describe("temporary password (server admin)", () => {
  it("is easy to dictate and random", () => {
    const seen = new Set();
    for (let i = 0; i < 50; i++) {
      const pw = temporaryPassword();
      expect(pw).toMatch(/^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
      seen.add(pw);
    }
    expect(seen.size).toBe(50);
  });

  it("sets a password the person can log in with (by e-mail or username, any case); the old one stops working", async () => {
    await registerUser(app); // bootstrap admin
    const lea = await registerUser(app, { username: "lea", email: "Lea@Test.local", password: "oublie12" });

    const byName = await setTemporaryPassword("  LEA ");
    expect(byName.ok).toBe(true);
    expect(byName.user).toEqual({ username: "lea", email: "lea@test.local", displayName: lea.user.displayName });
    expect((await login("lea", byName.password)).status).toBe(200);
    expect((await login("lea", "oublie12")).status).toBe(401);

    const byMail = await setTemporaryPassword("lea@test.local");
    expect(byMail.ok).toBe(true);
    expect(byMail.password).not.toBe(byName.password);
    expect((await login("lea@test.local", byMail.password)).status).toBe(200);
    expect((await login("lea", byName.password)).status).toBe(401);
  });

  it("refuses an unknown or disabled account, without touching anything", async () => {
    await registerUser(app);
    const tom = await registerUser(app, { username: "tom", password: "secret12" });
    expect(await setTemporaryPassword("nobody")).toEqual({ ok: false, error: "not_found" });
    expect(await setTemporaryPassword("   ")).toEqual({ ok: false, error: "not_found" });

    await prisma.user.update({ where: { id: tom.user.id }, data: { status: "disabled" } });
    const before = (await prisma.user.findUnique({ where: { id: tom.user.id } })).passwordHash;
    expect(await setTemporaryPassword("tom")).toEqual({ ok: false, error: "disabled" });
    expect((await prisma.user.findUnique({ where: { id: tom.user.id } })).passwordHash).toBe(before);
  });

  it("the documented command prints the password, which then works", async () => {
    await registerUser(app);
    await registerUser(app, { username: "zoe", password: "secret12" });
    const run = (...args) =>
      spawnSync(process.execPath, ["scripts/set-password.js", ...args], {
        cwd: serverRoot,
        env: process.env,
        encoding: "utf8",
      });

    const ok = run("zoe");
    expect(ok.status).toBe(0);
    const password = ok.stdout.match(/^ {2}([a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4})$/m)?.[1];
    expect(password).toBeTruthy();
    expect(ok.stdout).toContain("de vive voix");
    expect((await login("zoe", password)).status).toBe(200);

    const unknown = run("personne");
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain("Aucun compte");
    expect(run().status).toBe(2);
  });
});
