// Conversation d'une petite app (routes/relais.ts) : le salarié la lit, n'y
// écrit pas. L'app ne lit rien de ce qu'on y mettrait — un « ok, validé » ou un
// 👍 ne validerait rien —, alors le serveur refuse message, réponse et réaction.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import request from "supertest";
import { startTestServer, connectSocket, waitInRoom } from "../helpers/server.js";
import { registerUser, authed } from "../helpers/api.js";
import { prisma } from "../helpers/db.js";

let srv;
beforeAll(async () => {
  srv = await startTestServer();
});
afterAll(async () => {
  await srv.close();
});

const open = [];
afterEach(() => {
  for (const s of open) s.disconnect();
  open.length = 0;
  delete process.env.RELAIS_TOKEN;
  delete process.env.RELAIS_APPS_DOMAIN;
});

const send = (socket, payload) =>
  new Promise((resolve) => socket.emit("message:send", payload, resolve));

// Un salarié qui a reçu un message de « factures », connecté au temps réel.
async function salarieAvecFacture() {
  process.env.RELAIS_TOKEN = "r3lais";
  process.env.RELAIS_APPS_DOMAIN = "apps.charlesmurgat.com";
  const salarie = await registerUser(srv.app);
  const res = await request(srv.app)
    .post("/relais/message")
    .set("Authorization", "Bearer r3lais")
    .send({
      app: "factures",
      email: salarie.user.email,
      texte: "Facture Dupont SARL, 1 240 €, à valider",
      lien: "https://factures.apps.charlesmurgat.com/factures/123",
    });
  expect(res.status).toBe(200);
  const conv = await prisma.channel.findFirst({
    where: { isDirect: true, memberships: { some: { userId: salarie.user.id } }, kind: "app" },
    include: { messages: true },
  });
  const compte = await prisma.user.findUnique({ where: { email: "factures@apps.murgatchat.local" } });
  const socket = open[open.push(await connectSocket(srv.url, salarie.token)) - 1];
  await waitInRoom(srv.io, conv.id, socket.id);
  return { salarie, conv, compte, socket, facture: conv.messages[0] };
}

describe("conversation d'une app : lecture seule pour le salarié", () => {
  it("la liste des conversations la donne comme conversation d'app, au nom de l'app", async () => {
    const { salarie, conv } = await salarieAvecFacture();
    const res = await authed(srv.app, salarie.token).get("/channels");
    const vue = res.body.channels.find((c) => c.id === conv.id);
    expect(vue).toMatchObject({ isDirect: true, kind: "app", displayName: "factures" });
  });

  it("refuse un message, une réponse et une réaction ; rien n'est écrit", async () => {
    const { salarie, conv, socket, facture } = await salarieAvecFacture();

    expect(await send(socket, { channelId: conv.id, body: "ok c'est validé" })).toEqual({
      error: "read_only",
    });
    expect(
      await send(socket, { channelId: conv.id, body: "validé", parentId: facture.id })
    ).toEqual({ error: "read_only" });
    // Un message planifié passerait plus tard par le même chemin : refusé d'emblée.
    expect(
      await send(socket, {
        channelId: conv.id,
        body: "plus tard",
        scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
      })
    ).toEqual({ error: "read_only" });

    const reaction = await authed(srv.app, salarie.token)
      .post(`/channels/messages/${facture.id}/reactions`)
      .send({ emoji: "👍" });
    expect(reaction.status).toBe(403);
    expect(reaction.body.error).toBe("read_only");

    expect(await prisma.message.count({ where: { channelId: conv.id } })).toBe(1);
    expect(await prisma.reaction.count({ where: { messageId: facture.id } })).toBe(0);
  });

  it("pas de conversation ordinaire avec le compte de l'app (on pourrait lui écrire)", async () => {
    const { salarie, compte } = await salarieAvecFacture();
    const res = await authed(srv.app, salarie.token).post("/channels/dm").send({ userId: compte.id });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_target");
    expect(
      await prisma.channel.count({
        where: { kind: "standard", memberships: { some: { userId: compte.id } } },
      })
    ).toBe(0);
  });

  it("le salarié peut toujours la masquer", async () => {
    const { salarie, conv } = await salarieAvecFacture();
    const masquer = await authed(srv.app, salarie.token).post(`/channels/${conv.id}/hide`);
    expect(masquer.status).toBe(200);
    const m = await prisma.membership.findUnique({
      where: { userId_channelId: { userId: salarie.user.id, channelId: conv.id } },
    });
    expect(m.hiddenAt).not.toBeNull();
  });
});
