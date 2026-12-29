import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createServer } from "../../src/index.ts";
import { registerUser } from "../helpers/api.js";
import { seedMessage } from "../helpers/seed.js";
import { prisma } from "../helpers/db.js";

// Serveur MCP distant (issue #587) : connecteur Claude branché sur le chat.
let app, io;
beforeAll(() => {
  ({ app, io } = createServer());
});
afterAll(() => {
  io.close();
});

const JETON = "s3cret-mcp";

function mcp(method, params, { id = 1, token = JETON } = {}) {
  return request(app)
    .post("/mcp")
    .set("Authorization", `Bearer ${token}`)
    .send({ jsonrpc: "2.0", id, method, params });
}

// Appelle un outil et renvoie son texte (content[0].text).
async function appeler(name, args = {}) {
  const res = await mcp("tools/call", { name, arguments: args });
  expect(res.status).toBe(200);
  expect(res.body.error).toBeUndefined();
  return res.body.result;
}

// Crée une conversation directe entre `owner` et `autre`, avec `owner` à jour de
// lecture dans un passé lointain (pour que les messages de `autre` soient non lus).
async function dmEntre(ownerId, autreId) {
  return prisma.channel.create({
    data: {
      isDirect: true,
      memberships: {
        create: [
          { userId: ownerId, lastReadAt: new Date(Date.now() - 3_600_000) },
          { userId: autreId },
        ],
      },
    },
  });
}

async function activer(ownerEmail) {
  process.env.MCP_TOKEN = JETON;
  process.env.MCP_ACCOUNT_EMAIL = ownerEmail;
}

describe("Serveur MCP /mcp", () => {
  afterEach(() => {
    delete process.env.MCP_TOKEN;
    delete process.env.MCP_ACCOUNT_EMAIL;
  });

  it("503 sans configuration, 401 sur un mauvais jeton", async () => {
    const { user } = await registerUser(app);
    // Désactivé : aucun secret posé.
    expect((await mcp("initialize", {})).status).toBe(503);

    await activer(user.email);
    expect((await mcp("tools/list", {}, { token: "nope" })).status).toBe(401);
  });

  it("initialize annonce la capacité outils, tools/list expose les 4 outils", async () => {
    const { user } = await registerUser(app);
    await activer(user.email);

    const init = await mcp("initialize", {});
    expect(init.status).toBe(200);
    expect(init.body.result.capabilities.tools).toBeDefined();
    expect(init.body.result.protocolVersion).toBeTruthy();

    const list = await mcp("tools/list", {});
    const noms = list.body.result.tools.map((t) => t.name).sort();
    expect(noms).toEqual([
      "envoyer_message",
      "lire_conversation",
      "lister_non_lus",
      "marquer_comme_lu",
    ]);
  });

  it("lister_non_lus renvoie les conversations non lues, puis plus rien après marquage", async () => {
    const { user: owner } = await registerUser(app);
    const { user: autre } = await registerUser(app, { displayName: "Alice Martin" });
    await activer(owner.email);

    const dm = await dmEntre(owner.id, autre.id);
    await seedMessage({ channelId: dm.id, authorId: autre.id, body: "Tu peux rappeler le client ?" });

    const r1 = await appeler("lister_non_lus");
    expect(r1.isError).toBe(false);
    expect(r1.content[0].text).toContain("Alice Martin");
    expect(r1.content[0].text).toContain("rappeler le client");

    await appeler("marquer_comme_lu", { conversation: dm.id });
    const r2 = await appeler("lister_non_lus");
    expect(r2.content[0].text).toContain("Aucun message non lu");
  });

  it("lire_conversation signale clairement un message vocal (transcription indisponible)", async () => {
    const { user: owner } = await registerUser(app);
    const { user: autre } = await registerUser(app, { displayName: "Bob Durand" });
    await activer(owner.email);

    const dm = await dmEntre(owner.id, autre.id);
    const msg = await seedMessage({ channelId: dm.id, authorId: autre.id, body: "" });
    await prisma.attachment.create({
      data: {
        messageId: msg.id,
        uploadedBy: autre.id,
        filename: "vocal.ogg",
        mimeType: "audio/ogg",
        size: 2048,
        storagePath: `sp-${msg.id}`,
      },
    });

    const r = await appeler("lire_conversation", { conversation: "Bob Durand" });
    expect(r.content[0].text).toContain("message vocal");
    expect(r.content[0].text).toContain("transcription indisponible");
  });

  it("envoyer_message écrit le message et ne crée pas de doublon avec la même clé", async () => {
    const { user: owner } = await registerUser(app);
    const { user: autre } = await registerUser(app, { displayName: "Chloé Petit" });
    await activer(owner.email);
    const dm = await dmEntre(owner.id, autre.id);

    const r1 = await appeler("envoyer_message", {
      conversation: dm.id,
      texte: "Bien reçu, je m'en occupe.",
      cle_idempotence: "env-1",
    });
    expect(r1.isError).toBe(false);
    expect(r1.content[0].text).toContain("Message envoyé");

    // Relance avec la MÊME clé : aucun second message.
    const r2 = await appeler("envoyer_message", {
      conversation: dm.id,
      texte: "Bien reçu, je m'en occupe.",
      cle_idempotence: "env-1",
    });
    expect(r2.content[0].text).toContain("déjà envoyé");

    const envoyes = await prisma.message.count({
      where: { channelId: dm.id, authorId: owner.id },
    });
    expect(envoyes).toBe(1);
  });

  it("destinataire ambigu : renvoie les choix, n'envoie rien", async () => {
    const { user: owner } = await registerUser(app);
    await activer(owner.email);

    // Deux salons dont le nom contient « Projet ».
    for (const name of ["Projet Alpha", "Projet Beta"]) {
      await prisma.channel.create({
        data: { name, memberships: { create: [{ userId: owner.id }] } },
      });
    }

    const r = await appeler("envoyer_message", { conversation: "Projet", texte: "coucou" });
    expect(r.content[0].text).toContain("Plusieurs conversations");
    expect(r.content[0].text).toContain("Projet Alpha");
    expect(r.content[0].text).toContain("Projet Beta");

    // Rien n'a été écrit.
    const total = await prisma.message.count({ where: { authorId: owner.id } });
    expect(total).toBe(0);
  });

  it("GET /mcp renvoie 405 (pas de flux SSE)", async () => {
    const { user } = await registerUser(app);
    await activer(user.email);
    const res = await request(app).get("/mcp").set("Authorization", `Bearer ${JETON}`);
    expect(res.status).toBe(405);
  });
});
