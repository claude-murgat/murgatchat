import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";

// Connexion Keycloak (SSO) de bout en bout, face au faux Keycloak de la stack
// e2e (service oidc-e2e, tools/fake-oidc/fake-oidc.mjs) : sa page de connexion
// propose un bouton par compte de test (data-testid fake-oidc-user-<username>)
// et « Annuler ».
//
// Déroulé (modèle « courtier », server/src/routes/sso.ts) : l'app demande au
// serveur une URL Keycloak (POST /auth/sso/start), le navigateur y passe puis
// revient sur le serveur, qui le renvoie vers l'app avec un code à usage unique ;
// l'app l'échange contre la session habituelle (POST /auth/sso/exchange).

const API_URL = process.env.E2E_API_URL || "http://localhost:4001";
// Requêtes côté Node : forcer IPv4 (voir session.spec.js).
const API = API_URL.replace("localhost", "127.0.0.1");
const IDP = (process.env.E2E_OIDC_URL || "http://localhost:9001").replace("localhost", "127.0.0.1");
const tag = () => `sso_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4)}`;

test.beforeEach(async ({ request }) => {
  const res = await request.post(`${API}/test/reset`);
  if (!res.ok() && res.status() !== 404) {
    throw new Error(`/test/reset failed: HTTP ${res.status()}`);
  }
  await setKeycloakUsers(request, []);
  await request.post(`${IDP}/__fake/admin-forbidden`, { data: { forbidden: false } });
});

// Comptes du faux Keycloak : { sub, username, email, emailVerified, enabled,
// firstName, lastName, realmRoles, clientRoles }.
async function setKeycloakUsers(request, users) {
  const res = await request.post(`${IDP}/__fake/users`, { data: users });
  expect(res.ok()).toBeTruthy();
}

async function call(request, token, method, path, data) {
  const res = await request.fetch(`${API}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    data,
  });
  expect(res.ok(), `${method} ${path} → HTTP ${res.status()}`).toBeTruthy();
  return res.json();
}

// Compte à mot de passe créé par l'API : le premier (bootstrap) est
// propriétaire, les suivants passent par une invitation du propriétaire.
async function passwordAccount(request, displayName, ownerToken) {
  const t = tag();
  const email = `${t}@e2e.local`;
  let token;
  if (ownerToken) {
    ({ token } = await call(request, ownerToken, "POST", "/auth/invitations", { email }));
  }
  return call(request, null, "POST", "/auth/register", {
    email,
    username: t,
    displayName,
    password: "test1234",
    token,
  }); // { token, user }
}

// Page déjà connectée : jeton et adresse du serveur posés avant le démarrage.
async function signedInPage(browser, token) {
  const context = await browser.newContext();
  await context.addInitScript(
    ([tok, base]) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("chat_token", tok);
      localStorage.setItem("chat_api_base", base);
    },
    [token, API_URL]
  );
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByPlaceholder("Message dans #Général")).toBeVisible();
  return page;
}

const keycloakButton = (page) => page.getByRole("button", { name: "Se connecter avec Keycloak" });

// Connexion web complète : bouton Keycloak, compte choisi sur la page du faux
// Keycloak, retour dans l'app.
async function loginWithKeycloak(page, username) {
  await keycloakButton(page).click();
  await page.getByTestId(`fake-oidc-user-${username}`).click();
}

async function me(page) {
  const token = await page.evaluate(() => localStorage.getItem("chat_token"));
  const res = await page.request.get(`${API}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).user;
}

test("première connexion Keycloak : le compte est créé et l'app s'ouvre", async ({
  page,
  request,
}) => {
  await passwordAccount(request, "Patronne E2E");
  await setKeycloakUsers(request, [
    {
      sub: "kc-alice",
      username: "Alice.Martin",
      email: "Alice.Martin@e2e.local",
      firstName: "Alice",
      lastName: "Martin",
    },
  ]);

  await page.goto("/");
  await expect(page.getByText("Compte Charles Murgat")).toBeVisible();
  // Le formulaire à mot de passe reste dessous pendant la transition.
  await expect(page.getByText("ou avec un mot de passe")).toBeVisible();
  await expect(page.getByPlaceholder("email ou nom d'utilisateur")).toBeVisible();

  await loginWithKeycloak(page, "Alice.Martin");
  await expect(page.getByPlaceholder("Message dans #Général")).toBeVisible();
  await expect(page.getByRole("button", { name: /Mes notes/ })).toBeVisible();
  // Le code à usage unique a quitté l'adresse et le secret le sessionStorage.
  expect(new URL(page.url()).search).toBe("");
  expect(await page.evaluate(() => sessionStorage.getItem("chat_sso_pending"))).toBeNull();
  // Compte relié, sans mot de passe : pas de bandeau de transition.
  await expect(page.getByText("Le chat passe à la connexion Keycloak.")).toHaveCount(0);

  const user = await me(page);
  expect(user).toMatchObject({
    username: "alice.martin",
    email: "alice.martin@e2e.local",
    displayName: "Alice Martin",
    isAdmin: false,
    ssoLinked: true,
    hasPassword: false,
    lastLoginMethod: "keycloak",
  });
});

test("un compte à mot de passe est relié par son e-mail : historique gardé, bandeau parti", async ({
  page,
  request,
}) => {
  const owner = await passwordAccount(request, "Patronne E2E");
  await setKeycloakUsers(request, [
    { sub: "kc-owner", username: "patronne", email: owner.user.email },
  ]);

  // Connexion par mot de passe, comme aujourd'hui.
  await page.goto("/");
  await page.getByPlaceholder("email ou nom d'utilisateur").fill(owner.user.username);
  await page.getByPlaceholder("Mot de passe").fill("test1234");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  const composer = page.getByPlaceholder("Message dans #Général");
  await expect(composer).toBeVisible();
  await composer.fill("historique-avant-keycloak");
  await composer.press("Enter");
  await expect(page.getByText("historique-avant-keycloak")).toBeVisible();

  // Le bandeau invite à relier le compte.
  const banner = page.getByText("Le chat passe à la connexion Keycloak.");
  await expect(banner).toBeVisible();
  await expect(page.getByText("Pas de compte Keycloak ? Demandez-le à l'informatique.")).toBeVisible();
  await page.getByRole("button", { name: "Relier mon compte Keycloak" }).click();
  await page.getByTestId("fake-oidc-user-patronne").click();

  // Même compte, relié : son historique est là, le bandeau a disparu.
  await expect(composer).toBeVisible();
  await expect(page.getByText("historique-avant-keycloak")).toBeVisible();
  await expect(banner).toHaveCount(0);
  const user = await me(page);
  expect(user).toMatchObject({
    id: owner.user.id,
    isOwner: true,
    ssoLinked: true,
    hasPassword: true,
    lastLoginMethod: "keycloak",
  });
});

test("Keycloak : le rôle admin-apps ouvre l'administration, où l'onglet Keycloak liste les comptes", async ({
  page,
  request,
}) => {
  const owner = await passwordAccount(request, "Patronne E2E");
  const carol = await passwordAccount(request, "Carol Trouvée", owner.token);
  const dave = await passwordAccount(request, "Dave Nonvérifié", owner.token);
  const erin = await passwordAccount(request, "Erin Désactivée", owner.token);
  const frank = await passwordAccount(request, "Frank Absent", owner.token);
  await setKeycloakUsers(request, [
    {
      sub: "kc-chef",
      username: "chef",
      email: "chef@e2e.local",
      firstName: "Cheffe",
      lastName: "Informatique",
      realmRoles: ["admin-apps"],
    },
    { sub: "kc-carol", username: "carol", email: carol.user.email },
    { sub: "kc-dave", username: "dave", email: dave.user.email, emailVerified: false },
    { sub: "kc-erin", username: "erin", email: erin.user.email, enabled: false },
  ]);

  await page.goto("/");
  await loginWithKeycloak(page, "chef");
  await expect(page.getByPlaceholder("Message dans #Général")).toBeVisible();
  expect((await me(page)).isAdmin).toBe(true);

  // L'annuaire est gardé 5 min en mémoire côté serveur : rechargé pour ce test.
  await call(request, owner.token, "GET", "/auth/sso/directory?refresh=1");

  await page.getByRole("button", { name: /Cheffe Informatique/ }).first().click();
  await page.getByRole("button", { name: "Administration" }).click();
  // Onglet « Utilisateurs » : le compte relié porte le badge Keycloak.
  const chefRow = page.locator("li").filter({ hasText: "@chef" });
  await expect(chefRow.getByText("Keycloak", { exact: true })).toBeVisible();
  await expect(
    page.locator("li").filter({ hasText: `@${frank.user.username}` }).getByText("Keycloak", { exact: true })
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Keycloak", exact: true }).click();
  await expect(page.getByText("Connexion par mot de passe : activée")).toBeVisible();
  const statusOf = (username) =>
    page.locator("tr").filter({ hasText: `@${username}` }).locator("td").nth(2);
  await expect(statusOf("chef")).toHaveText("Relié");
  await expect(statusOf(carol.user.username)).toHaveText("Dans Keycloak, pas encore relié");
  await expect(statusOf(dave.user.username)).toHaveText("E-mail non vérifié");
  await expect(statusOf(erin.user.username)).toHaveText("Désactivé dans Keycloak");
  await expect(statusOf(frank.user.username)).toHaveText("Absent de Keycloak");
  await expect(statusOf(owner.user.username)).toHaveText("Absent de Keycloak");
  const counts = page.getByRole("list", { name: "Comptes par statut" });
  await expect(counts).toContainText("Absent de Keycloak : 2");
  await expect(counts).toContainText("Relié : 1");
  // Dernière connexion et sa méthode.
  await expect(page.locator("tr").filter({ hasText: "@chef" })).toContainText("Keycloak");

  // « À traiter » : tout sauf les comptes reliés.
  await page.getByRole("button", { name: /^À traiter/ }).click();
  await expect(page.locator("tr").filter({ hasText: "@chef" })).toHaveCount(0);
  await expect(page.locator("tr").filter({ hasText: `@${frank.user.username}` })).toHaveCount(1);

  // Export CSV des absents, pour l'informatique.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Exporter les absents (CSV)" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^chat-absents-keycloak-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile(await download.path(), "utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const lines = csv.slice(1).trim().split("\r\n");
  expect(lines[0]).toBe("nom;e-mail;identifiant;statut;dernière connexion;méthode");
  expect(lines).toHaveLength(3);
  // Inscrits par mot de passe : date et méthode de la dernière connexion renseignées.
  const frankLine = lines.find((l) => l.includes(frank.user.email));
  expect(frankLine).toMatch(
    new RegExp(
      `^Frank Absent;${frank.user.email};${frank.user.username};Absent de Keycloak;` +
        "\\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2};mot de passe$"
    )
  );
  expect(lines.find((l) => l.includes(owner.user.email))).toMatch(/;mot de passe$/);
  expect(csv).not.toContain(carol.user.email);

  // Annuaire refusé (compte de service sans view-users) : la raison est affichée.
  await request.post(`${IDP}/__fake/admin-forbidden`, { data: { forbidden: true } });
  await page.getByRole("button", { name: "Actualiser" }).click();
  await expect(page.getByText("Annuaire Keycloak indisponible")).toBeVisible();
  await expect(page.getByText(/view-users/)).toBeVisible();
  await page.getByRole("button", { name: /^Tous/ }).click();
  await expect(statusOf(frank.user.username)).toHaveText("Inconnu");
  await expect(statusOf("chef")).toHaveText("Relié");
});

test("annuler sur la page Keycloak : « Connexion annulée. »", async ({ page, request }) => {
  await passwordAccount(request, "Patronne E2E");
  await setKeycloakUsers(request, [{ sub: "kc-alice", username: "alice", email: "alice@e2e.local" }]);

  await page.goto("/");
  await keycloakButton(page).click();
  await page.getByTestId("fake-oidc-cancel").click();
  await expect(page.getByText("Connexion annulée.")).toBeVisible();
  await expect(keycloakButton(page)).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  expect(await page.evaluate(() => localStorage.getItem("chat_token"))).toBeNull();
});

test("connexion par mot de passe coupée : seul le bouton Keycloak reste", async ({
  browser,
  request,
}) => {
  const owner = await passwordAccount(request, "Patronne E2E");
  const admin = await signedInPage(browser, owner.token);

  await admin.getByRole("button", { name: /Patronne E2E/ }).first().click();
  await admin.getByRole("button", { name: "Administration" }).click();
  await admin.getByRole("button", { name: "Keycloak", exact: true }).click();
  await admin.getByRole("switch", { name: "Connexion par mot de passe" }).click();
  // Confirmation : les anciennes apps (TSE, APK) ne pourront plus se connecter.
  const dialog = admin.getByRole("dialog", { name: "Désactiver la connexion par mot de passe" });
  await expect(dialog).toContainText("TSE");
  await expect(dialog).toContainText("APK");
  await dialog.getByRole("button", { name: "Désactiver" }).click();
  await expect(admin.getByText("Connexion par mot de passe : désactivée")).toBeVisible();

  // Profil : plus de changement de mot de passe.
  await admin.getByRole("button", { name: "Fermer" }).click();
  await admin.getByRole("button", { name: /Patronne E2E/ }).first().click();
  await admin.getByRole("button", { name: "Mon profil" }).click();
  await expect(admin.getByText("Nom affiché")).toBeVisible();
  await expect(admin.getByText("Changer de mot de passe")).toHaveCount(0);

  // Écran de connexion : le bouton Keycloak seul.
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await expect(keycloakButton(page)).toBeVisible();
  await expect(page.getByPlaceholder("email ou nom d'utilisateur")).toHaveCount(0);
  await expect(page.getByText("ou avec un mot de passe")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mot de passe oublié ?" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /j'ai une invitation/i })).toHaveCount(0);

  // Et l'API refuse le mot de passe.
  const login = await request.post(`${API}/auth/login`, {
    data: { emailOrUsername: owner.user.username, password: "test1234" },
  });
  expect(login.status()).toBe(403);
  expect((await login.json()).error).toBe("password_login_disabled");
  const config = await call(request, null, "GET", "/auth/sso/config");
  expect(config).toEqual({ enabled: true, passwordLogin: false });
});

// Retour arrière depuis la page Keycloak (elle n'a pas de bouton « Annuler ») :
// le navigateur peut restaurer la page de connexion depuis son cache arrière/avant
// (bfcache), état React compris, et signale alors `pageshow` avec `persisted`.
// Playwright coupe ce cache dans tous ses navigateurs : on rejoue ce qu'il
// produit. La navigation vers Keycloak est annulée (réponse 204 : la page reste
// en place, figée « en cours » comme le cache l'aurait gardée), puis l'évènement.
test("retour arrière depuis Keycloak (page restaurée du cache) : l'écran de connexion est de nouveau utilisable", async ({
  page,
  request,
}) => {
  await passwordAccount(request, "Patronne E2E");
  await setKeycloakUsers(request, [{ sub: "kc-bob", username: "bob", email: "bob@e2e.local" }]);
  const isAuthorize = (url) => url.pathname.endsWith("/protocol/openid-connect/auth");
  await page.route(isAuthorize, (route) => route.fulfill({ status: 204 }));
  await page.goto("/");
  const passwordSubmit = page.getByRole("button", { name: "Se connecter", exact: true });
  await expect(passwordSubmit).toBeEnabled();

  const leaving = page.waitForRequest((r) => isAuthorize(new URL(r.url())));
  await keycloakButton(page).click();
  await leaving;
  // L'état où la page revient du cache : tout est désactivé.
  await expect(passwordSubmit).toBeDisabled();
  await expect(keycloakButton(page)).toHaveCount(0); // « … »

  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))
  );
  await expect(keycloakButton(page)).toBeEnabled();
  await expect(passwordSubmit).toBeEnabled();
  // Et la connexion repart.
  await page.unroute(isAuthorize);
  await loginWithKeycloak(page, "bob");
  await expect(page.getByPlaceholder("Message dans #Général")).toBeVisible();
});

// ── App de bureau : faux runtime Tauri (même modèle que sync.spec.js) ──────
//
// Les commandes Rust sso_loopback_start / sso_loopback_expect /
// sso_loopback_cancel et l'évènement `sso:callback` sont simulés ; une autre
// page joue le navigateur du système : Keycloak, page de confirmation du
// serveur, puis l'adresse 127.0.0.1 de l'app, interceptée.
function fakeTauri() {
  const callbacks = new Map();
  const listeners = new Map();
  let next = 1;
  const win = { visible: true, focused: true, minimized: false };
  window.__calls = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback(cb) {
      callbacks.set(next, cb);
      return next++;
    },
    unregisterCallback: (id) => callbacks.delete(id),
    convertFileSrc: (p) => p,
    async invoke(cmd, args) {
      window.__calls.push({ cmd, args });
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
        case "sso_loopback_start":
          return 54321;
        default:
          return null;
      }
    },
  };
  window.__emit = (event, payload) => {
    for (const id of listeners.get(event) || []) callbacks.get(id)?.({ event, id: 0, payload });
  };
}

const callsTo = (page, cmd) =>
  page.evaluate((c) => window.__calls.filter((x) => x.cmd === c).map((x) => x.args), cmd);

// Le navigateur du système : page Keycloak (compte choisi par login_hint), retour
// sur le serveur, qui demande de confirmer la connexion de l'app, puis renvoie
// vers l'adresse locale de l'app (personne n'y écoute ici : rend l'adresse
// demandée par le navigateur).
async function systemBrowser(browser, authorizeUrl, username, expectedName) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const reached = page.waitForRequest((r) => r.url().startsWith("http://127.0.0.1:54321/"));
    const url = new URL(authorizeUrl);
    url.searchParams.set("login_hint", username);
    await page.goto(url.href);
    // Qui se connecte, à quelle app : à confirmer.
    await expect(
      page.getByRole("heading", {
        name: `Connecter l'application Chat de bureau en tant que ${expectedName} ?`,
      })
    ).toBeVisible();
    await expect(page.getByText("Vous n'avez pas lancé cette connexion vous-même")).toBeVisible();
    await page.getByRole("button", { name: "Connecter" }).click();
    return new URL((await reached).url());
  } finally {
    await context.close();
  }
}

test("app de bureau : connexion dans le navigateur du système, retour par 127.0.0.1", async ({
  browser,
  request,
}) => {
  await passwordAccount(request, "Patronne E2E");
  await setKeycloakUsers(request, [
    { sub: "kc-alice", username: "alice", email: "alice@e2e.local", firstName: "Alice" },
  ]);
  const context = await browser.newContext();
  await context.addInitScript(fakeTauri);
  const page = await context.newPage();
  await page.goto("/");

  // « Annuler » pendant l'attente arrête l'écoute locale.
  await keycloakButton(page).click();
  await expect(page.getByText("Connexion en cours dans votre navigateur…")).toBeVisible();
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(keycloakButton(page)).toBeVisible();
  await expect.poll(async () => (await callsTo(page, "sso_loopback_cancel")).length).toBe(1);

  // Retour d'une autre connexion (autre session du TSE sur le même port) : refusé.
  await keycloakButton(page).click();
  await expect(page.getByText("Connexion en cours dans votre navigateur…")).toBeVisible();
  await page.evaluate(() =>
    window.__emit("sso:callback", { login: "pas-la-mienne", code: "x", error: null })
  );
  await expect(page.getByText("La connexion Keycloak a échoué. Réessayez.")).toBeVisible();

  // La vraie connexion.
  await keycloakButton(page).click();
  await expect(page.getByText("Connexion en cours dans votre navigateur…")).toBeVisible();
  const opened = await callsTo(page, "plugin:opener|open_url");
  expect(opened).toHaveLength(3);
  const authorizeUrl = opened[2].url;
  expect(new URL(authorizeUrl).searchParams.get("redirect_uri")).toBe(
    `${API_URL}/auth/sso/callback`
  );

  const back = await systemBrowser(browser, authorizeUrl, "alice", "Alice");
  expect(`${back.origin}${back.pathname}`).toBe("http://127.0.0.1:54321/sso");
  const login = back.searchParams.get("sso_login");
  const code = back.searchParams.get("sso_code");
  expect(login).toBeTruthy();
  expect(code).toBeTruthy();
  // Le mini serveur local a su, avant l'ouverture du navigateur, quelle
  // connexion attendre.
  expect((await callsTo(page, "sso_loopback_expect")).at(-1)).toEqual({ login });
  // Sans le secret gardé par l'app, le code ne vaut rien.
  const stolen = await request.post(`${API}/auth/sso/exchange`, {
    data: { loginId: login, code, secret: "devine" },
  });
  expect(stolen.status()).toBe(400);

  await page.evaluate(([l, c]) => window.__emit("sso:callback", { login: l, code: c, error: null }), [
    login,
    code,
  ]);
  await expect(page.getByPlaceholder("Message dans #Général")).toBeVisible();
  expect((await me(page)).username).toBe("alice");
  expect(await callsTo(page, "sso_loopback_start")).toHaveLength(3);
});
