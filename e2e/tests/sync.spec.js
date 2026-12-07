import { test, expect } from "@playwright/test";

// Synchronisation du fil de discussion (PWA, à confirmer sur desktop).
//
// Deux symptômes remontés :
//  1. un message reçu ne s'affichait pas toujours tout seul :
//     a. arrivé PENDANT le chargement d'une conversation, il était écrasé par la
//        réponse HTTP (lue en base avant lui) ;
//     b. après une coupure du socket (PWA en arrière-plan, veille, changement de
//        réseau), rien ne rattrapait les messages manqués — ni dans le fil, ni
//        dans les non-lus de la barre latérale — jusqu'à rouvrir la conversation ;
//  2. en changeant de conversation, le fil de la PRÉCÉDENTE restait affiché tant
//     que la nouvelle chargeait (indéfiniment si le chargement échouait), et une
//     page d'anciens messages encore en vol s'ajoutait à la nouvelle conversation.
//
// Chaque scénario provoque la course de façon déterministe : réponses HTTP
// retenues / en échec via page.route, socket coupé depuis la page.

const API_URL = process.env.E2E_API_URL || "http://localhost:4001";
// Requêtes côté Node : forcer IPv4 (Windows résout "localhost" en ::1, où le
// serveur lié en IPv4 refuse la connexion ; Linux/CI n'est pas concerné).
const API = API_URL.replace("localhost", "127.0.0.1");
const tag = () => `sync_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4)}`;

// DB vierge avant chaque tentative (POST /test/reset, gated par E2E_TEST_MODE ;
// un 404 — stack sans cette option — est toléré).
test.beforeEach(async ({ request }) => {
  const res = await request.post(`${API}/test/reset`);
  if (!res.ok() && res.status() !== 404) {
    throw new Error(`/test/reset failed: HTTP ${res.status()}`);
  }
});

async function call(request, token, method, path, data) {
  const res = await request.fetch(`${API}${path}`, {
    method,
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok()) throw new Error(`${method} ${path} → HTTP ${res.status()} ${await res.text()}`);
  return res.json();
}

// Deux comptes (admin bootstrap + invité) et un salon privé commun, créés par
// l'API : ce spec teste la synchro, pas l'inscription (couverte par journey).
async function setup(request) {
  const a = tag();
  const admin = await call(request, null, "POST", "/auth/register", {
    email: `${a}@e2e.local`,
    username: a,
    displayName: `Admin ${a}`,
    password: "test1234",
  });
  const b = tag();
  const { token: invitation } = await call(request, admin.token, "POST", "/auth/invitations", {
    email: `${b}@e2e.local`,
  });
  const peer = await call(request, null, "POST", "/auth/register", {
    email: `${b}@e2e.local`,
    username: b,
    displayName: `Pair ${b}`,
    password: "test1234",
    token: invitation,
  });
  const { channel: priv } = await call(request, admin.token, "POST", "/channels", {
    name: `prive-${a}`,
    isPrivate: true,
    memberIds: [peer.user.id],
  });
  const { channels } = await call(request, admin.token, "GET", "/channels");
  const general = channels.find((c) => c.name === "Général");
  return { admin, peer, priv, general };
}

// Ouvre l'app déjà connectée : jeton + adresse serveur posés avant le boot.
// `prepare` installe les interceptions qui doivent précéder le 1er socket.
async function openAs(browser, session, prepare) {
  const context = await browser.newContext();
  await context.addInitScript(
    ([token, base]) => {
      localStorage.setItem("chat_token", token);
      localStorage.setItem("chat_api_base", base);
    },
    [session.token, API_URL]
  );
  const page = await context.newPage();
  page.on("dialog", (d) => d.accept());
  if (prepare) await prepare(page);
  await page.goto("/");
  return page;
}

// La vue conversation (et non la barre latérale).
const chat = (page) =>
  page.locator("section").filter({ has: page.getByPlaceholder(/^Message (dans|à) /) });

async function openChannel(page, name) {
  await page.getByRole("button", { name: new RegExp(name) }).first().click();
  await expect(page.getByPlaceholder(`Message dans #${name}`)).toBeVisible();
}

async function send(page, name, text) {
  const composer = page.getByPlaceholder(`Message dans #${name}`);
  await composer.fill(text);
  await composer.press("Enter");
  await expect(chat(page).getByText(text)).toBeVisible();
}

// Exécute la requête interceptée vers le vrai serveur (côté Node : IPv4 forcé).
const fetchUpstream = (route) =>
  route.fetch({ url: route.request().url().replace("localhost", "127.0.0.1") });

// Retient la réponse d'un GET : la requête part tout de suite (le serveur lit la
// base MAINTENANT) mais la page ne la reçoit qu'à `release()`. Les preflights
// CORS (OPTIONS) passent sans être retenus.
async function holdResponses(page, url, transform) {
  let release;
  const gate = new Promise((r) => (release = r));
  let markSent;
  const sent = new Promise((r) => (markSent = r));
  await page.route(url, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await fetchUpstream(route);
    markSent();
    await gate;
    if (!transform) return route.fulfill({ response });
    return route.fulfill({ response, json: transform(await response.json(), route.request()) });
  });
  return { sent, release: () => release() };
}

// Socket de la page piloté : on coupe la connexion en cours et les reconnexions
// échouent comme sans réseau (connexion refusée) jusqu'au rétablissement — une
// PWA mise en arrière-plan ou un changement de réseau, vus du client.
async function controllableSocket(page) {
  await page.addInitScript(() => {
    const Native = window.WebSocket;
    const open = new Set();
    let blocked = false;
    window.WebSocket = class extends Native {
      constructor(url, protocols) {
        super(blocked ? "ws://127.0.0.1:59999/" : url, protocols);
        open.add(this);
        this.addEventListener("close", () => open.delete(this));
      }
    };
    window.__socketControl = {
      cut() {
        blocked = true;
        for (const ws of open) ws.close();
      },
      restore() {
        blocked = false;
      },
    };
  });
  return {
    cut: () => page.evaluate(() => window.__socketControl.cut()),
    restore: () => page.evaluate(() => window.__socketControl.restore()),
  };
}

test("changer de conversation n'affiche jamais le fil de la précédente", async ({
  browser,
  request,
}) => {
  const { admin, priv, general } = await setup(request);
  const page = await openAs(browser, admin);

  await openChannel(page, priv.name);
  await send(page, priv.name, "seulement-dans-le-prive");
  await openChannel(page, "Général");
  await send(page, "Général", "seulement-dans-general");

  // Réponse lente : pendant le chargement, l'ancien fil ne doit pas rester affiché.
  const slow = await holdResponses(page, `**/channels/${priv.id}/messages`);
  await openChannel(page, priv.name);
  await slow.sent;
  await expect(chat(page).getByText("seulement-dans-general")).toHaveCount(0);
  slow.release();
  await expect(chat(page).getByText("seulement-dans-le-prive")).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });

  // Chargement en échec : pas d'ancien fil non plus, mais une erreur + « Réessayer ».
  await page.route(`**/channels/${general.id}/messages`, (route) =>
    route.request().method() === "GET" ? route.abort() : route.continue()
  );
  await openChannel(page, "Général");
  await expect(chat(page).getByRole("button", { name: "Réessayer" })).toBeVisible();
  await expect(chat(page).getByText("seulement-dans-le-prive")).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  await chat(page).getByRole("button", { name: "Réessayer" }).click();
  await expect(chat(page).getByText("seulement-dans-general")).toBeVisible();
});

test("une page d'anciens messages en vol ne se greffe pas sur la conversation suivante", async ({
  browser,
  request,
}) => {
  const { admin, priv } = await setup(request);
  const page = await openAs(browser, admin);
  await openChannel(page, "Général");
  await send(page, "Général", "dans-general");
  await openChannel(page, priv.name);
  await send(page, priv.name, "dans-le-prive");

  // Le salon privé annonce de l'historique plus ancien (« Charger les messages
  // plus anciens ») ; la page demandée arrivera APRÈS le passage sur Général.
  await page.route(`**/channels/${priv.id}/messages`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await fetchUpstream(route);
    const body = await response.json();
    return route.fulfill({
      response,
      json: { ...body, hasMore: true, nextCursor: body.messages[0]?.id ?? null },
    });
  });
  await openChannel(page, "Général");
  await openChannel(page, priv.name);
  await expect(chat(page).getByText("dans-le-prive")).toBeVisible();

  const older = await holdResponses(page, `**/channels/${priv.id}/messages?before=*`, (body, req) => {
    const cursor = new URL(req.url()).searchParams.get("before");
    const template = body.messages[0] ?? { author: admin.user, attachments: [], reactions: [] };
    return {
      messages: [
        {
          ...template,
          id: `ancien-${cursor}`,
          channelId: priv.id,
          body: "ancien-message-du-prive",
          createdAt: "2020-01-01T00:00:00.000Z",
          parent: null,
          editedAt: null,
        },
      ],
      hasMore: false,
      nextCursor: null,
      firstUnreadId: null,
    };
  });
  await chat(page).getByRole("button", { name: "Charger les messages plus anciens" }).click();
  await older.sent;
  await openChannel(page, "Général");
  await expect(chat(page).getByText("dans-general")).toBeVisible();
  const delivered = page.waitForResponse((r) => r.url().includes("before="));
  older.release();
  await delivered;
  // Deux frames : React a commité ce que la réponse retenue a pu déclencher.
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  );
  await expect(chat(page).getByText("ancien-message-du-prive")).toHaveCount(0);
});

test("un message reçu pendant le chargement de la conversation reste affiché", async ({
  browser,
  request,
}) => {
  const { admin, peer, priv, general } = await setup(request);
  // Trames reçues par le socket de l'admin : preuve que le message temps réel est
  // arrivé avant de libérer la réponse HTTP retenue.
  const frames = [];
  const page = await openAs(browser, admin, (p) =>
    p.on("websocket", (ws) => ws.on("framereceived", (f) => frames.push(String(f.payload))))
  );
  const other = await openAs(browser, peer);

  await openChannel(other, "Général");
  await send(other, "Général", "deja-la");
  await openChannel(page, priv.name);

  // L'admin ouvre Général : le serveur lit le fil AVANT que le pair ne poste, mais
  // la page ne reçoit cette réponse qu'APRÈS le message temps réel.
  const load = await holdResponses(page, `**/channels/${general.id}/messages`);
  await page.getByRole("button", { name: /Général/ }).first().click();
  await load.sent;
  await send(other, "Général", "arrive-pendant-le-chargement");
  await expect
    .poll(() => frames.some((p) => p.includes("arrive-pendant-le-chargement")))
    .toBe(true);
  load.release();

  await expect(chat(page).getByText("deja-la")).toBeVisible();
  await expect(chat(page).getByText("arrive-pendant-le-chargement")).toBeVisible();
});

test("après une coupure du socket, les messages manqués apparaissent (fil + non-lus)", async ({
  browser,
  request,
}) => {
  const { admin, peer, priv } = await setup(request);
  let socket;
  const page = await openAs(browser, admin, async (p) => {
    socket = await controllableSocket(p);
  });
  const other = await openAs(browser, peer);
  await openChannel(page, "Général");
  await openChannel(other, "Général");
  await send(other, "Général", "avant-la-coupure");
  await expect(chat(page).getByText("avant-la-coupure")).toBeVisible();

  await socket.cut();
  await send(other, "Général", "pendant-la-coupure");
  await openChannel(other, priv.name);
  await send(other, priv.name, "message-prive-manque");
  // Socket coupé : rien n'a pu arriver en temps réel.
  await expect(chat(page).getByText("pendant-la-coupure")).toHaveCount(0);

  await socket.restore();
  // La reconnexion (backoff socket.io ≤ 5 s) doit rattraper ce qui a été manqué.
  await expect(chat(page).getByText("pendant-la-coupure")).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("button", { name: new RegExp(priv.name) }).getByTitle("Non lu")
  ).toBeVisible();

  // Le temps réel refonctionne après la reconnexion.
  await openChannel(other, "Général");
  await send(other, "Général", "apres-la-reconnexion");
  await expect(chat(page).getByText("apres-la-reconnexion")).toBeVisible();
});

// #341 : reproduction littérale du signalement — une conversation est déjà
// ouverte, un simple clic sur une AUTRE dans la liste doit basculer la zone de
// messages (sans aucune réponse retenue ni en échec, contrairement au 1er test
// qui cible la course de chargement). Garde-fou contre toute régression où
// l'ancien fil resterait figé à l'écran sur le trajet nominal.
test("un simple clic sur une autre conversation bascule l'affichage (#341)", async ({
  browser,
  request,
}) => {
  const { admin, priv } = await setup(request);
  const page = await openAs(browser, admin);

  await openChannel(page, "Général");
  await send(page, "Général", "ligne-general");
  await openChannel(page, priv.name);
  await send(page, priv.name, "ligne-privee");

  // priv est la conversation affichée ; clic simple vers Général → la vue bascule.
  await page.getByRole("button", { name: /Général/ }).first().click();
  await expect(chat(page).getByText("ligne-general")).toBeVisible();
  await expect(chat(page).getByText("ligne-privee")).toHaveCount(0);

  // Et retour vers priv, toujours au clic simple.
  await page.getByRole("button", { name: new RegExp(priv.name) }).first().click();
  await expect(chat(page).getByText("ligne-privee")).toBeVisible();
  await expect(chat(page).getByText("ligne-general")).toHaveCount(0);
});

// ── Conversation bloquée sur « Chargement… » (app de bureau, réveil, TSE) ──
//
// Une connexion morte (réveil de veille, changement de réseau, session TSE
// reprise) laissait la requête du fil pendante pour toujours : ni délai, ni
// nouvel essai, et sur l'app de bureau rien ne relançait le chargement au
// retour de la fenêtre. Seul un changement de conversation ramenait le fil.

// Faux runtime Tauri (même modèle que notifications.spec.js) : la fenêtre
// native, et les évènements `tauri://focus` / `tauri://blur` qu'elle émet.
function fakeTauri() {
  const callbacks = new Map();
  const listeners = new Map();
  let next = 1;
  const win = { visible: true, focused: true, minimized: false };
  window.__win = win;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback(cb) {
      callbacks.set(next, cb);
      return next++;
    },
    unregisterCallback: (id) => callbacks.delete(id),
    convertFileSrc: (p) => p,
    async invoke(cmd, args) {
      switch (cmd) {
        case "plugin:window|is_visible":
          return win.visible;
        case "plugin:window|is_minimized":
          return win.minimized;
        case "plugin:window|is_focused":
          return win.focused;
        case "plugin:event|listen":
          listeners.set(args.event, [...(listeners.get(args.event) || []), args.handler]);
          return args.handler;
        case "plugin:notification|is_permission_granted":
          return true;
        case "plugin:image|new":
          return 7;
        default:
          return null;
      }
    },
  };
  window.__emit = (event, payload) => {
    for (const id of listeners.get(event) || []) callbacks.get(id)?.({ event, id: 0, payload });
  };
}

// La fenêtre passe dans le tray, puis en revient (le webview ne voit pas de
// `focus` : seul `tauri://focus` le dit).
const hideWindow = (page) =>
  page.evaluate(() => {
    Object.assign(window.__win, { visible: false, focused: false });
    window.__emit("tauri://blur");
  });
const restoreWindow = (page) =>
  page.evaluate(() => {
    Object.assign(window.__win, { visible: true, focused: true });
    window.__emit("tauri://focus");
  });

// Le fil d'une conversation ne répond pas (connexion morte) tant que `stalled()`
// est vrai ; ensuite les requêtes passent normalement.
async function stallMessages(page, channelId, stalled) {
  await page.route(`**/channels/${channelId}/messages`, (route) => {
    if (route.request().method() !== "GET") return route.continue();
    if (stalled()) return; // jamais de réponse
    return route.continue();
  });
}

test("un chargement sans réponse finit en erreur, puis la conversation se rétablit toute seule", async ({
  browser,
  request,
}) => {
  const { admin, priv, general } = await setup(request);
  const page = await openAs(browser, admin);
  await openChannel(page, "Général");
  await send(page, "Général", "deja-dans-general");
  await openChannel(page, priv.name);

  await page.clock.install();
  let stalled = true;
  await stallMessages(page, general.id, () => stalled);
  await openChannel(page, "Général");
  await expect(chat(page).getByText("Chargement…")).toBeVisible();

  // Au-delà du délai (25 s pour le fil) : une erreur, plus « Chargement… ».
  await page.clock.runFor(26_000);
  await expect(chat(page).getByText(/Impossible de charger les messages/)).toBeVisible();

  // Le réseau revient : le nouvel essai automatique (2 s) ramène le fil, sans clic.
  stalled = false;
  await page.clock.runFor(2_500);
  await expect(chat(page).getByText("deja-dans-general")).toBeVisible();
  await expect(chat(page).getByText(/Impossible de charger les messages/)).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("app de bureau : au retour de la fenêtre, une conversation restée en chargement s'affiche", async ({
  browser,
  request,
}) => {
  const { admin, priv } = await setup(request);
  const page = await openAs(browser, admin, (p) => p.addInitScript(fakeTauri));
  await openChannel(page, priv.name);
  await send(page, priv.name, "dans-le-prive");
  await openChannel(page, "Général");

  // La première requête du fil reste en plan (réveil de veille).
  let calls = 0;
  await stallMessages(page, priv.id, () => ++calls === 1);
  await openChannel(page, priv.name);
  await expect(chat(page).getByText("Chargement…")).toBeVisible();

  // Retour depuis le tray : le fil se charge, sans changer de conversation.
  await hideWindow(page);
  await restoreWindow(page);
  await expect(chat(page).getByText("dans-le-prive")).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("activer « Ne pas déranger » pendant une coupure ne vide pas le fil affiché", async ({
  browser,
  request,
}) => {
  const { admin, general } = await setup(request);
  let socket;
  const page = await openAs(browser, admin, async (p) => {
    socket = await controllableSocket(p);
  });
  await openChannel(page, "Général");
  await send(page, "Général", "fil-affiche");

  // Socket coupé (réveil), et plus aucune réponse du fil : un rechargement
  // déclenché maintenant laisserait la conversation sur « Chargement… ».
  await socket.cut();
  await stallMessages(page, general.id, () => true);

  // `setUser` (profil, ne pas déranger…) ne recrée plus le socket ni le fil.
  await page.getByRole("button", { name: /▾/ }).first().click();
  await page.getByRole("button", { name: "Activer Ne pas déranger" }).click();
  await page.getByRole("button", { name: "30 minutes" }).click();
  await expect(page.getByText(/Ne pas déranger · jusqu'à/)).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(chat(page).getByText("fil-affiche")).toBeVisible();
  await expect(chat(page).getByText("Chargement…")).toHaveCount(0);

  await socket.restore();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
