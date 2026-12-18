import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createServer } from "../../src/index.ts";
import { decryptBody } from "../../src/crypto.ts";
import { ensureBot } from "../../src/notify.ts";
import { sansMarkdown } from "../../src/routes/relais.ts";
import { registerUser, authed } from "../helpers/api.js";
import { prisma } from "../helpers/db.js";

let app, io;
beforeAll(() => {
  ({ app, io } = createServer());
});
afterAll(() => {
  io.close();
});

const LIEN = "https://factures.apps.charlesmurgat.com/factures/12?vue=1";

function relais(corps, jeton = "r3lais") {
  return request(app).post("/relais/message").set("Authorization", `Bearer ${jeton}`).send(corps);
}

// Conversations directes entre le compte de l'app et `userId`, avec leurs messages.
async function conversationsDe(userId, appName = "factures") {
  return prisma.channel.findMany({
    where: {
      isDirect: true,
      AND: [
        { memberships: { some: { userId } } },
        { memberships: { some: { user: { email: `${appName}@apps.murgatchat.local` } } } },
      ],
    },
    include: {
      memberships: true,
      messages: { orderBy: { createdAt: "asc" }, include: { author: true } },
    },
  });
}

describe("POST /relais/message", () => {
  afterEach(() => {
    delete process.env.RELAIS_TOKEN;
    delete process.env.RELAIS_APPS_DOMAIN;
  });

  function activer() {
    process.env.RELAIS_TOKEN = "r3lais";
    process.env.RELAIS_APPS_DOMAIN = "apps.charlesmurgat.com";
  }

  it("503 sans secret configuré, 401 sur un mauvais secret ou celui du pipeline", async () => {
    const { user } = await registerUser(app);
    const corps = { app: "factures", email: user.email, texte: "Facture à valider" };
    expect((await relais(corps)).status).toBe(503);

    activer();
    process.env.SUPPORT_NOTIFY_TOKEN = "s3cret";
    try {
      expect((await relais(corps, "nope")).status).toBe(401);
      expect((await relais(corps, "s3cret")).status).toBe(401);
      expect((await request(app).post("/relais/message").send(corps)).status).toBe(401);
    } finally {
      delete process.env.SUPPORT_NOTIFY_TOKEN;
    }
  });

  it("400 sur un message que le relais aurait dû refuser", async () => {
    activer();
    const { user } = await registerUser(app);
    const bon = { app: "factures", email: user.email, texte: "Facture Dupont, 1 240 €, à valider", lien: LIEN };
    for (const mauvais of [
      { ...bon, app: "Factures" },
      { ...bon, app: "-factures" },
      { ...bon, piece_jointe: "JVBERi0" },
      { ...bon, email: "pas-une-adresse" },
      { ...bon, texte: "   " },
      { ...bon, texte: "x".repeat(501) },
      { ...bon, texte: "Facture ‮fdp.exe" },
      { ...bon, texte: "Facture\u0007" },
      { ...bon, texte: "reconnectez-vous sur https://exemple.fr" },
      { ...bon, texte: "voir WWW.exemple.fr" },
      { ...bon, lien: "http://factures.apps.charlesmurgat.com/factures/12" },
      { ...bon, lien: "https://gmao.apps.charlesmurgat.com/" },
      { ...bon, lien: "https://factures.apps.charlesmurgat.com.exemple.fr/" },
      { ...bon, lien: "https://factures.apps.charlesmurgat.com@exemple.fr/" },
      { ...bon, lien: "https://factures.apps.charlesmurgat.com:8443/" },
      { ...bon, lien: "https://factures.apps.charlesmurgat.com\\@exemple.fr/" },
      { ...bon, lien: "https://factures.apps.charlesmurgat.com/a b" },
      { ...bon, lien: 'https://factures.apps.charlesmurgat.com/"onmouseover="x' },
      { ...bon, lien: "https://factures.apps.charlesmurgat.com/oauth2/sign_out" },
      { ...bon, lien: "https://factures.apps.charlesmurgat.com/%6Fauth2/start" },
      { ...bon, lien: "https://factures.apps.charlesmurgat.com/%E0%A4%A" },
      { ...bon, lien: "javascript:alert(1)" },
      { ...bon, lien: 12 },
    ]) {
      const res = await relais(mauvais);
      expect(res.status, JSON.stringify(mauvais)).toBe(400);
    }

    // Sans domaine des apps, aucun lien n'est accepté (le texte seul passe).
    delete process.env.RELAIS_APPS_DOMAIN;
    expect((await relais(bon)).status).toBe(400);
    const { lien: _lien, ...sansLien } = bon;
    expect((await relais(sansLien)).status).toBe(200);
  });

  it("404 pour une adresse sans compte, un compte désactivé ou un compte technique", async () => {
    activer();
    const { user } = await registerUser(app);
    const { user: parti } = await registerUser(app);
    await prisma.user.update({ where: { id: parti.id }, data: { status: "disabled" } });
    const bot = await ensureBot();
    expect((await relais({ app: "factures", email: user.email, texte: "Bonjour" })).status).toBe(200);

    for (const email of ["inconnu@charlesmurgat.com", parti.email, bot.email, "factures@apps.murgatchat.local"]) {
      const res = await relais({ app: "factures", email, texte: "Facture à valider" });
      expect(res.status, email).toBe(404);
      expect(res.body.error).toBe("unknown_recipient");
    }
  });

  it("écrit en conversation directe, sous le compte de l'app, le texte tel quel et le lien", async () => {
    activer();
    const { user } = await registerUser(app, { email: "jean.dupont@gmail.com" });

    let res = await relais({
      app: "factures",
      email: "  Jean.Dupont@GMail.com ",
      texte: "Facture **Dupont** & Fils, 1 240 €\n# à valider",
      lien: LIEN,
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    res = await relais({ app: "factures", email: user.email, texte: "Relance : facture en attente" });
    expect(res.status).toBe(200);

    const [conv, ...autres] = await conversationsDe(user.id);
    expect(autres).toHaveLength(0);
    expect(conv.memberships).toHaveLength(2);
    const compte = conv.messages[0].author;
    expect(compte).toMatchObject({
      username: "app-factures",
      displayName: "factures",
      email: "factures@apps.murgatchat.local",
      keycloakSub: null,
      isAdmin: false,
    });
    expect(conv.messages.map((m) => decryptBody(m.body))).toEqual([
      "Facture \\*\\*Dupont\\*\\* & Fils, 1 240 €\n\\# à valider\n" + LIEN,
      "Relance : facture en attente",
    ]);
    expect(conv.messages[0].searchableBody).toBe(
      "Facture **Dupont** & Fils, 1 240 €\n# à valider\n" + LIEN
    );

    // Chaque app a son compte et sa conversation.
    res = await relais({
      app: "gmao",
      email: user.email,
      texte: "Bon de travail à signer",
      lien: "https://gmao.apps.charlesmurgat.com/bt/4",
    });
    expect(res.status).toBe(200);
    const [convGmao] = await conversationsDe(user.id, "gmao");
    expect(convGmao.id).not.toBe(conv.id);
    expect(convGmao.messages[0].author.username).toBe("app-gmao");
  });

  it("envois simultanés vers une même personne : une seule conversation, un seul compte", async () => {
    activer();
    const { user } = await registerUser(app);
    const reponses = await Promise.all(
      [1, 2, 3, 4].map((n) => relais({ app: "factures", email: user.email, texte: `Facture ${n}` }))
    );
    expect(reponses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const convs = await conversationsDe(user.id);
    expect(convs).toHaveLength(1);
    expect(convs[0].messages).toHaveLength(4);
    expect(await prisma.user.count({ where: { email: "factures@apps.murgatchat.local" } })).toBe(1);
  });

  it("rouvre une conversation masquée par la personne", async () => {
    activer();
    const { user } = await registerUser(app);
    await relais({ app: "factures", email: user.email, texte: "Facture 1" });
    const [conv] = await conversationsDe(user.id);
    await prisma.membership.update({
      where: { userId_channelId: { userId: user.id, channelId: conv.id } },
      data: { hiddenAt: new Date() },
    });
    await relais({ app: "factures", email: user.email, texte: "Facture 2" });
    const m = await prisma.membership.findUnique({
      where: { userId_channelId: { userId: user.id, channelId: conv.id } },
    });
    expect(m.hiddenAt).toBeNull();
  });

  it("le compte d'une app n'apparaît dans aucune liste de personnes et ne se supprime pas", async () => {
    activer();
    const { token: adminToken } = await registerUser(app); // premier compte : admin
    const { user } = await registerUser(app);
    await relais({ app: "factures", email: user.email, texte: "Facture à valider" });
    const compte = await prisma.user.findUnique({ where: { email: "factures@apps.murgatchat.local" } });

    const annuaire = await authed(app, adminToken).get("/users?q=factures");
    expect(annuaire.body.users.map((u) => u.id)).not.toContain(compte.id);
    const panneau = await authed(app, adminToken).get("/auth/users?q=factures");
    expect(panneau.body.users.map((u) => u.id)).not.toContain(compte.id);

    await prisma.user.update({ where: { id: compte.id }, data: { status: "disabled" } });
    const suppression = await authed(app, adminToken).delete(`/auth/users/${compte.id}`);
    expect(suppression.status).toBe(403);
    expect(suppression.body.error).toBe("bot_protected");
  });
});

describe("sansMarkdown", () => {
  it("échappe ce que les clients mettraient en forme, et seulement cela", () => {
    expect(sansMarkdown("Facture n°12 : 1 240,50 € (Dupont & Fils), échéance 12/01. Merci !")).toBe(
      "Facture n°12 : 1 240,50 € (Dupont & Fils), échéance 12/01. Merci !"
    );
    expect(sansMarkdown("[ici](javascript:x) ![img](y) `code` ~~barré~~ a|b <b> &lt;")).toBe(
      "\\[ici\\](javascript:x) !\\[img\\](y) \\`code\\` \\~\\~barré\\~\\~ a\\|b \\<b\\> \\&lt;"
    );
    expect(sansMarkdown("- puce\n+ puce\n1. un\n2) deux\n===\n    code\n> citation")).toBe(
      "\\- puce\n\\+ puce\n1\\. un\n2\\) deux\n\\===\ncode\n\\> citation"
    );
    expect(sansMarkdown("snake_case et *gras* et \\")).toBe("snake\\_case et \\*gras\\* et \\\\");
  });
});
