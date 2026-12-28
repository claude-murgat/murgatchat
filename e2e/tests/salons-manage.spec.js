import { test, expect } from "@playwright/test";

// Salons gérés par leurs membres (1.6.0) — les parcours demandés :
//   - créer un salon par le « + » de la section, en trois étapes (nom,
//     visibilité, personnes), comme dans Slack ;
//   - « Nouveau message » à plusieurs = un salon privé, et le salon déjà formé
//     avec ces personnes est proposé plutôt qu'un double ;
//   - tout membre renomme et retire quelqu'un (qui en est prévenu) ; seuls les
//     admins suppriment ;
//   - l'onglet « Membres » montre d'un coup d'œil qui est dans le groupe et qui
//     ne l'est pas, avec une recherche : on y ajoute et retire en un clic ;
//   - admins du salon : son créateur l'est (pastille « Admin »), il en nomme
//     d'autres ; eux seuls (avec les admins du chat) changent la visibilité et
//     suppriment, et un simple membre ne retire pas un admin. Le nommé reçoit
//     ses droits en direct, et rendre public un salon privé se confirme. La
//     seule admin qui part en est prévenue : le plus ancien membre la remplace,
//     comme quand son compte est désactivé (elle apparaît alors « Désactivé »,
//     sauf dans « Général ») ;
//   - quitter un salon, masquer une conversation directe (elle revient au
//     prochain message) ;
//   - chaque changement laisse une trace dans le salon (message de service).

const API_URL = process.env.E2E_API_URL || "http://localhost:4001";
// Requêtes côté Node : forcer IPv4 (Windows résout "localhost" en ::1).
const API = API_URL.replace("localhost", "127.0.0.1");
const tag = () => `sal_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4)}`;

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

// Un admin (bootstrap) et trois comptes invités : Alice, Bob, Carol.
async function setup(request) {
  const a = tag();
  const admin = await call(request, null, "POST", "/auth/register", {
    email: `${a}@e2e.local`,
    username: a,
    displayName: `Admin ${a}`,
    password: "test1234",
  });
  const invite = async (first) => {
    const t = tag();
    const { token } = await call(request, admin.token, "POST", "/auth/invitations", {
      email: `${t}@e2e.local`,
    });
    return call(request, null, "POST", "/auth/register", {
      email: `${t}@e2e.local`,
      username: t,
      displayName: `${first} ${t}`,
      password: "test1234",
      token,
    });
  };
  return { admin, alice: await invite("Alice"), bob: await invite("Bob"), carol: await invite("Carol") };
}

// Ouvre l'app déjà connectée : jeton + adresse serveur posés avant le boot.
async function openAs(browser, session) {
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
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Général/ })).toBeVisible();
  return page;
}

const sidebarItem = (page, name) => page.getByRole("button", { name: new RegExp(name) }).first();
// Le bouton d'un salon dans la barre latérale : le préfixe « # » et le nom sont
// deux <span> accolés (aucune espace dans le DOM). Le nom accessible qu'en tire
// Chromium colle ou non le « # » au nom selon le build (le runner CI diffère du
// conteneur local) ; on ancre donc sur « # » suivi d'une espace facultative,
// puis le nom exact — là où les autres cas ciblent le nom seul, qui suffit.
const salonItem = (page, name) =>
  page.getByRole("button", {
    name: new RegExp(`^#\\s?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
  });
// La ligne d'une personne dans un sélecteur (case à cocher + nom).
const personRow = (dialog, who) => dialog.locator("label").filter({ hasText: who.user.displayName });
const systemLine = (page, text) => page.locator("[data-system-message]").filter({ hasText: text });
// Les deux sections de l'onglet « Membres » des détails du salon : les membres
// (« Dans le groupe (N) »), puis l'annuaire sans eux (« Ajouter au groupe »).
const inGroup = (details) => details.getByRole("region", { name: /^Dans le groupe/ });
const toAdd = (details) => details.getByRole("region", { name: "Ajouter au groupe" });
const personIn = (section, who) => section.locator("div.rounded-md").filter({ hasText: who.user.displayName });
// La ligne d'un membre dans l'onglet « Membres » des détails du salon.
const memberRow = (details, who) => personIn(inGroup(details), who);
const adminPill = (row) => row.getByText("Admin", { exact: true });
// « Retirer » exactement : « Retirer admin » contient aussi le mot.
const removeButton = (row) => row.getByRole("button", { name: "Retirer", exact: true });

async function openSalon(page, name) {
  await sidebarItem(page, name).click();
  await expect(page.getByPlaceholder(`Message dans #${name}`)).toBeVisible();
}

test("créer un salon par le « + » de la section, en trois étapes, et y ajouter quelqu'un", async ({
  browser,
  request,
}) => {
  const { alice, bob } = await setup(request);
  const bobPage = await openAs(browser, bob);
  const page = await openAs(browser, alice);
  const name = `projet-${tag()}`;

  await page.getByRole("button", { name: "Ajouter un groupe" }).click();
  await page.getByRole("menuitem", { name: "Créer un groupe" }).click();
  const dialog = page.getByRole("dialog", { name: "Créer un groupe" });
  await dialog.getByPlaceholder("ex. projet-chantier").fill(name);
  await dialog.getByRole("button", { name: "Suivant" }).click();
  await expect(dialog.getByText("Étape 2 sur 2")).toBeVisible();
  await dialog.getByText("Privé", { exact: true }).click();
  await dialog.getByRole("button", { name: "Créer", exact: true }).click();

  // Étape 3 : ajouter Bob au salon tout juste créé.
  const people = page.getByRole("dialog", { name: "Ajouter des personnes" });
  await people.getByPlaceholder("Saisir un nom").fill(bob.user.displayName);
  await personRow(people, bob).getByRole("checkbox").check();
  await people.getByRole("button", { name: "Ajouter (1)" }).click();
  await expect(people).toBeHidden();

  // Le salon s'ouvre, privé ; l'ajout y laisse sa trace.
  await expect(page.getByRole("button", { name: `🔒 ${name}` }).first()).toBeVisible();
  await expect(systemLine(page, `a ajouté ${bob.user.displayName} au groupe`)).toBeVisible();

  // Bob est prévenu, et le salon apparaît dans sa liste.
  await expect(bobPage.getByText(`${alice.user.displayName} vous a ajouté`)).toBeVisible();
  await expect(sidebarItem(bobPage, name)).toBeVisible();
});

test("« Nouveau message » à plusieurs crée un salon privé, puis propose celui qui existe", async ({
  browser,
  request,
}) => {
  const { alice, bob, carol } = await setup(request);
  const page = await openAs(browser, alice);

  // On coche la ligne de la personne (pas « la première ») : la liste suit la
  // recherche avec un léger délai, la première ligne peut encore être l'ancienne.
  const pick = async (dialog, who) => {
    await dialog.getByPlaceholder(/Rechercher une ou plusieurs personnes/).fill(who.user.displayName);
    await personRow(dialog, who).getByRole("checkbox").check();
  };

  await page.getByRole("button", { name: "Nouveau message" }).click();
  let dialog = page.getByRole("dialog", { name: "Nouveau message" });
  await pick(dialog, bob);
  await pick(dialog, carol);
  // Nom proposé : les trois participants, par ordre alphabétique.
  const expected = [alice, bob, carol].map((u) => u.user.displayName).sort().join(", ");
  await expect(dialog.getByLabel("Nom du groupe privé")).toHaveValue(expected);
  await dialog.getByRole("button", { name: "Créer le groupe privé (3)" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByPlaceholder(`Message dans #${expected}`)).toBeVisible();

  // Mêmes personnes une seconde fois : le salon existant est proposé.
  await page.getByRole("button", { name: "Nouveau message" }).click();
  dialog = page.getByRole("dialog", { name: "Nouveau message" });
  await pick(dialog, carol);
  await pick(dialog, bob);
  await expect(dialog.getByText("Vous avez déjà")).toBeVisible();
  await dialog.getByRole("button", { name: "Ouvrir" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByPlaceholder(`Message dans #${expected}`)).toBeVisible();
});

test("un membre renomme le salon et retire quelqu'un, qui en est prévenu ; il ne peut pas le supprimer", async ({
  browser,
  request,
}) => {
  const { alice, bob, carol } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `equipe-${tag()}`,
    isPrivate: true,
    memberIds: [bob.user.id, carol.user.id],
  });
  const carolPage = await openAs(browser, carol);
  const page = await openAs(browser, bob); // Bob n'a pas créé le salon
  await openSalon(page, channel.name);

  await page.getByRole("button", { name: "Détails du groupe" }).click();
  const details = page.getByRole("dialog", { name: /^Détails de/ });
  // Simple membre (Alice, qui l'a créé, en est l'admin) : pas de suppression.
  await expect(details.getByRole("button", { name: "Supprimer le groupe" })).toHaveCount(0);
  const renamed = `${channel.name}-bis`;
  await details.getByLabel("Nom").fill(renamed);
  await details.getByRole("button", { name: "Enregistrer" }).click();
  await expect(systemLine(page, `a renommé le groupe en « ${renamed} »`)).toBeVisible();
  await expect(sidebarItem(carolPage, renamed)).toBeVisible();

  await details.getByRole("tab", { name: /Membres/ }).click();
  await details
    .locator("div.rounded-md")
    .filter({ hasText: carol.user.displayName })
    .getByRole("button", { name: "Retirer" })
    .click();
  await expect(systemLine(page, `a retiré ${carol.user.displayName} du groupe`)).toBeVisible();

  // Carol l'apprend, et le salon quitte sa liste.
  await expect(carolPage.getByText(`${bob.user.displayName} vous a retiré du groupe`)).toBeVisible();
  await expect(carolPage.getByRole("button", { name: new RegExp(renamed) })).toHaveCount(0);
});

test("salon sans nom : son créateur doit le nommer à l'ouverture, pas les autres membres (#509)", async ({
  browser,
  request,
}) => {
  const { alice, bob } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `temp-${tag()}`,
    memberIds: [bob.user.id],
  });
  // Simule un salon historique sans nom (POST /channels refuse désormais un nom
  // vide, ce cas ne peut plus naître que d'anciennes données).
  await call(request, alice.token, "POST", "/test/blank-channel-name", { channelId: channel.id });

  // Bob, simple membre, l'ouvre sans la moindre invite à le nommer.
  const bobPage = await openAs(browser, bob);
  await salonItem(bobPage, "groupe").click();
  await expect(bobPage.getByRole("dialog", { name: "Nommer le groupe" })).toHaveCount(0);

  // Alice, créatrice, l'ouvre : le nommage lui est demandé et bloque tant qu'il
  // reste vide ; une fois nommé, la fenêtre disparaît et la liste suit.
  const page = await openAs(browser, alice);
  await salonItem(page, "groupe").click();
  const dialog = page.getByRole("dialog", { name: "Nommer le groupe" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  const named = `projet-${tag()}`;
  await dialog.getByLabel("Nom du groupe").fill(named);
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(dialog).toBeHidden();
  await expect(salonItem(page, named).first()).toBeVisible();

  // Le nouveau nom parvient à Bob (channel:updated), sans recharger.
  await expect(salonItem(bobPage, named).first()).toBeVisible();
});

test("quitter un salon depuis le menu contextuel ; les autres en voient la trace", async ({
  browser,
  request,
}) => {
  const { alice, bob } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `libre-${tag()}`,
    memberIds: [bob.user.id],
  });
  const alicePage = await openAs(browser, alice);
  await openSalon(alicePage, channel.name);
  const page = await openAs(browser, bob);

  await sidebarItem(page, channel.name).click({ button: "right" });
  await page.getByRole("button", { name: "Quitter le groupe" }).click(); // confirmé (dialog accepté)
  await expect(page.getByRole("button", { name: new RegExp(channel.name) })).toHaveCount(0);
  await expect(systemLine(alicePage, "a quitté le groupe")).toBeVisible();
});

test("un groupe non lu remonte en tête de la liste des groupes (#570)", async ({
  browser,
  request,
}) => {
  const { alice, bob } = await setup(request);
  const t = tag();
  // Deux groupes dont Alice et Bob sont membres, nommés pour encadrer l'ordre
  // alphabétique : « aaa… » puis « zzz… ».
  const aaaName = `aaa-${t}`;
  const zzzName = `zzz-${t}`;
  await call(request, alice.token, "POST", "/channels", { name: aaaName, memberIds: [bob.user.id] });
  await call(request, alice.token, "POST", "/channels", { name: zzzName, memberIds: [bob.user.id] });

  const page = await openAs(browser, alice);
  // Locator maison plutôt que salonItem : non lu, la ligne gagne une pastille
  // « Non lu » dont le titre s'ajoute au nom accessible du bouton (« # zzz…
  // Non lu »), ce que l'ancre finale de salonItem ne tolère pas. On ancre donc
  // sur le préfixe « # » puis le nom, sans ancre de fin.
  // Scopé à la barre latérale : à l'arrivée du message, un toast (bouton fixé en
  // bas à droite, « #zzz… coucou ») porte lui aussi le nom du groupe.
  const groupItem = (p, name) =>
    p.locator("aside").getByRole("button", {
      name: new RegExp(`^#\\s?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`),
    });
  const aaaItem = groupItem(page, aaaName);
  const zzzItem = groupItem(page, zzzName);
  const topOf = async (loc) => (await loc.boundingBox()).y;

  // Au départ, tout est lu : l'ordre est alphabétique, « aaa… » au-dessus de « zzz… ».
  await expect(aaaItem).toBeVisible();
  await expect(zzzItem).toBeVisible();
  expect(await topOf(aaaItem)).toBeLessThan(await topOf(zzzItem));

  // Bob écrit dans « zzz… » (le plus bas) ; Alice, qui ne l'a pas ouvert, l'a en
  // non lu : sans recharger, il prend la pastille et remonte au-dessus de
  // « aaa… », resté lu.
  const bobPage = await openAs(browser, bob);
  await openSalon(bobPage, zzzName);
  const composer = bobPage.getByPlaceholder(`Message dans #${zzzName}`);
  await composer.fill("coucou, du nouveau par ici");
  await composer.press("Enter");
  await expect(bobPage.getByText("coucou, du nouveau par ici")).toBeVisible();

  await expect(zzzItem.getByTitle("Non lu")).toBeVisible();
  expect(await topOf(zzzItem)).toBeLessThan(await topOf(aaaItem));
});

test("masquer une conversation directe : elle revient au prochain message", async ({
  browser,
  request,
}) => {
  const { alice, bob } = await setup(request);
  await call(request, alice.token, "POST", "/channels/dm", { userId: bob.user.id });
  const page = await openAs(browser, alice);
  const bobPage = await openAs(browser, bob);

  const dmWithBob = page.getByRole("button", { name: new RegExp(bob.user.displayName) });
  await dmWithBob.first().click({ button: "right" });
  await page.getByRole("button", { name: "Masquer la conversation" }).click();
  await expect(dmWithBob).toHaveCount(0);

  // Bob écrit : la conversation réapparaît chez Alice.
  await bobPage.getByRole("button", { name: new RegExp(alice.user.displayName) }).first().click();
  const composer = bobPage.getByPlaceholder(/^Message à /);
  await composer.fill("coucou après masquage");
  await composer.press("Enter");
  await expect(dmWithBob.first()).toBeVisible();
});

test("un admin supprime un salon depuis ses détails, pour tous ses membres", async ({
  browser,
  request,
}) => {
  const { admin, alice } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `fin-${tag()}`,
    memberIds: [admin.user.id],
  });
  const alicePage = await openAs(browser, alice);
  await expect(sidebarItem(alicePage, channel.name)).toBeVisible();
  // L'admin du chat n'est pas admin de ce salon (Alice l'a créé) : il garde
  // pourtant le droit de le supprimer.
  const page = await openAs(browser, admin);
  await openSalon(page, channel.name);

  await page.getByRole("button", { name: "Détails du groupe" }).click();
  const details = page.getByRole("dialog", { name: /^Détails de/ });
  await details.getByRole("button", { name: "Supprimer le groupe" }).click();
  await details.getByRole("button", { name: "Confirmer la suppression" }).click();
  await expect(details).toBeHidden();
  await expect(alicePage.getByRole("button", { name: new RegExp(channel.name) })).toHaveCount(0);
});

// Admins du salon. Alice, Bob et Carol sont de simples comptes invités : seul
// le compte bootstrap de setup() est admin du chat, et il n'est pas membre ici.
test("le créateur d'un salon en est l'admin ; un simple membre n'en a pas les droits", async ({
  browser,
  request,
}) => {
  const { alice, bob, carol } = await setup(request);
  const bobPage = await openAs(browser, bob);
  const page = await openAs(browser, alice);
  const name = `geres-${tag()}`;

  // Alice crée un salon public par le « + » et y ajoute Bob et Carol.
  await page.getByRole("button", { name: "Ajouter un groupe" }).click();
  await page.getByRole("menuitem", { name: "Créer un groupe" }).click();
  const dialog = page.getByRole("dialog", { name: "Créer un groupe" });
  await dialog.getByPlaceholder("ex. projet-chantier").fill(name);
  await dialog.getByRole("button", { name: "Suivant" }).click();
  await expect(dialog.getByText("Vous serez admin de ce groupe.")).toBeVisible();
  await dialog.getByRole("button", { name: "Créer", exact: true }).click();
  const people = page.getByRole("dialog", { name: "Ajouter des personnes" });
  for (const who of [bob, carol]) {
    await people.getByPlaceholder("Saisir un nom").fill(who.user.displayName);
    await personRow(people, who).getByRole("checkbox").check();
  }
  await people.getByRole("button", { name: "Ajouter (2)" }).click();
  await expect(people).toBeHidden();
  await expect(page.getByPlaceholder(`Message dans #${name}`)).toBeVisible();

  // Chez Alice : la pastille « Admin » sur sa seule ligne ; elle peut nommer.
  await page.getByRole("button", { name: "Détails du groupe" }).click();
  let details = page.getByRole("dialog", { name: /^Détails de/ });
  await details.getByRole("tab", { name: /Membres/ }).click();
  await expect(adminPill(memberRow(details, alice))).toBeVisible();
  await expect(adminPill(memberRow(details, bob))).toHaveCount(0);
  await expect(adminPill(memberRow(details, carol))).toHaveCount(0);
  await expect(memberRow(details, bob).getByRole("button", { name: "Nommer admin" })).toBeVisible();
  // Seule admin : elle ne peut pas se retirer le rôle.
  await expect(details.getByRole("button", { name: "Retirer admin" })).toHaveCount(0);

  // Chez Bob, simple membre : visibilité en lecture seule, pas de suppression,
  // pas de « Retirer » face à l'admin (mais bien face à Carol), pas de rôles.
  await openSalon(bobPage, name);
  await bobPage.getByRole("button", { name: "Détails du groupe" }).click();
  details = bobPage.getByRole("dialog", { name: /^Détails de/ });
  await expect(details.getByText("Public — tous les membres du chat peuvent le rejoindre.")).toBeVisible();
  await expect(details.getByRole("radio")).toHaveCount(0);
  await expect(details.getByRole("button", { name: "Supprimer le groupe" })).toHaveCount(0);
  await details.getByRole("tab", { name: /Membres/ }).click();
  await expect(adminPill(memberRow(details, alice))).toBeVisible();
  await expect(removeButton(memberRow(details, alice))).toHaveCount(0);
  await expect(removeButton(memberRow(details, carol))).toBeVisible();
  await expect(details.getByRole("button", { name: "Nommer admin" })).toHaveCount(0);
  await expect(details.getByRole("button", { name: "Retirer admin" })).toHaveCount(0);

  // « Supprimer » n'est pas davantage proposé à Bob ailleurs (« Parcourir les
  // salons », menu contextuel) ; Alice, admin du salon, l'a dans « Parcourir ».
  const browseRow = async (p) => {
    await p.getByRole("button", { name: "Ajouter un groupe" }).click();
    await p.getByRole("menuitem", { name: "Parcourir les groupes" }).click();
    const browse = p.getByRole("dialog", { name: "Parcourir les groupes" });
    const row = browse.locator("div.rounded-md").filter({ hasText: `# ${name}` });
    await expect(row).toBeVisible();
    return { browse, row };
  };
  await details.getByRole("button", { name: "Fermer" }).click();
  const bobBrowse = await browseRow(bobPage);
  await expect(bobBrowse.row.getByRole("button", { name: "Supprimer", exact: true })).toHaveCount(0);
  await bobBrowse.browse.getByRole("button", { name: "Fermer" }).click();
  await sidebarItem(bobPage, name).click({ button: "right" });
  await expect(bobPage.getByRole("button", { name: "Quitter le groupe" })).toBeVisible();
  await expect(bobPage.getByRole("button", { name: "Supprimer le groupe" })).toHaveCount(0);

  await page.getByRole("dialog", { name: /^Détails de/ }).getByRole("button", { name: "Fermer" }).click();
  const aliceBrowse = await browseRow(page);
  await expect(aliceBrowse.row.getByRole("button", { name: "Supprimer", exact: true })).toBeVisible();
});

test("un admin du salon en nomme un autre : ses droits arrivent en direct, rendre public se confirme", async ({
  browser,
  request,
}) => {
  const { alice, bob, carol } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `relais-${tag()}`,
    memberIds: [bob.user.id, carol.user.id],
  });

  // Bob, simple membre, garde les détails ouverts : pas encore de visibilité
  // modifiable ni de suppression.
  const bobPage = await openAs(browser, bob);
  await openSalon(bobPage, channel.name);
  await bobPage.getByRole("button", { name: "Détails du groupe" }).click();
  const bobDetails = bobPage.getByRole("dialog", { name: /^Détails de/ });
  await expect(bobDetails.getByText("Public — tous les membres du chat peuvent le rejoindre.")).toBeVisible();
  await expect(bobDetails.getByRole("radio")).toHaveCount(0);
  await expect(bobDetails.getByRole("button", { name: "Supprimer le groupe" })).toHaveCount(0);

  // Alice, créatrice donc admin, nomme Bob.
  const page = await openAs(browser, alice);
  await openSalon(page, channel.name);
  await page.getByRole("button", { name: "Détails du groupe" }).click();
  const details = page.getByRole("dialog", { name: /^Détails de/ });
  await details.getByRole("tab", { name: /Membres/ }).click();
  await memberRow(details, bob).getByRole("button", { name: "Nommer admin" }).click();
  await expect(adminPill(memberRow(details, bob))).toBeVisible();
  // Deux admins : chacun peut désormais se voir retirer le rôle.
  await expect(memberRow(details, bob).getByRole("button", { name: "Retirer admin" })).toBeVisible();
  await expect(memberRow(details, alice).getByRole("button", { name: "Retirer admin" })).toBeVisible();
  const promoted = `a nommé ${bob.user.displayName} admin du groupe`;
  await expect(systemLine(page, promoted)).toBeVisible();

  // Chez Bob, sans recharger : la trace, puis les droits d'admin du salon.
  await expect(systemLine(bobPage, promoted)).toBeVisible();
  await expect(bobDetails.getByRole("radio", { name: /^Privé/ })).toBeVisible();
  await expect(bobDetails.getByRole("button", { name: "Supprimer le groupe" })).toBeVisible();

  // Bob rend le salon privé : tout le monde en voit la trace.
  await bobDetails.getByRole("radio", { name: /^Privé/ }).check();
  await bobDetails.getByRole("button", { name: "Enregistrer" }).click();
  await expect(systemLine(bobPage, "a rendu le groupe privé")).toBeVisible();
  await expect(systemLine(page, "a rendu le groupe privé")).toBeVisible();
  await expect(bobPage.getByRole("button", { name: `🔒 ${channel.name}` }).first()).toBeVisible();

  // Le rendre public à nouveau se confirme d'abord : rien n'est encore appliqué.
  await bobDetails.getByRole("radio", { name: /^Public/ }).check();
  await bobDetails.getByRole("button", { name: "Enregistrer" }).click();
  await expect(
    bobDetails.getByText(
      "Rendre ce groupe public ? Tout le monde pourra le trouver et lire tout son historique."
    )
  ).toBeVisible();
  const { channels } = await call(request, bob.token, "GET", "/channels");
  expect(channels.find((c) => c.id === channel.id)?.isPrivate).toBe(true);
  await expect(systemLine(bobPage, "a rendu le groupe public")).toHaveCount(0);

  await bobDetails.getByRole("button", { name: "Confirmer : rendre public" }).click();
  await expect(systemLine(bobPage, "a rendu le groupe public")).toBeVisible();
  await expect(systemLine(page, "a rendu le groupe public")).toBeVisible();
  await expect(bobPage.getByRole("button", { name: `# ${channel.name}` }).first()).toBeVisible();
});

test("la seule admin quitte le salon : elle en est prévenue, le plus ancien membre prend le relais", async ({
  browser,
  request,
}) => {
  const { alice, bob, carol } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `releve-${tag()}`,
    memberIds: [bob.user.id],
  });
  // Carol arrive après Bob : c'est lui le plus ancien membre une fois Alice partie.
  await call(request, alice.token, "POST", `/channels/${channel.id}/members`, {
    userIds: [carol.user.id],
  });
  const bobPage = await openAs(browser, bob);
  await openSalon(bobPage, channel.name);
  const page = await openAs(browser, alice);
  await openSalon(page, channel.name);

  await page.getByRole("button", { name: "Détails du groupe" }).click();
  const details = page.getByRole("dialog", { name: /^Détails de/ });
  await details.getByRole("button", { name: "Quitter le groupe" }).click();
  await expect(
    details.getByText("Vous êtes le seul admin : le membre le plus ancien le deviendra.")
  ).toBeVisible();
  await details.getByRole("button", { name: "Confirmer : quitter le groupe" }).click();
  await expect(details).toBeHidden();

  // Chez Bob, sans recharger : le départ, puis le relais, signé par lui.
  await expect(systemLine(bobPage, "a quitté le groupe")).toBeVisible();
  await expect(
    systemLine(bobPage, `${bob.user.displayName} est maintenant admin du groupe`)
  ).toBeVisible();

  // Il reçoit aussitôt ses droits d'admin du salon : visibilité, suppression,
  // pastille « Admin » (Carol, arrivée après lui, reste simple membre).
  await bobPage.getByRole("button", { name: "Détails du groupe" }).click();
  const bobDetails = bobPage.getByRole("dialog", { name: /^Détails de/ });
  await expect(bobDetails.getByRole("radio", { name: /^Privé/ })).toBeVisible();
  await expect(bobDetails.getByRole("button", { name: "Supprimer le groupe" })).toBeVisible();
  await bobDetails.getByRole("tab", { name: /Membres/ }).click();
  await expect(adminPill(memberRow(bobDetails, bob))).toBeVisible();
  await expect(adminPill(memberRow(bobDetails, carol))).toHaveCount(0);
  await expect(memberRow(bobDetails, carol).getByRole("button", { name: "Nommer admin" })).toBeVisible();
});

test("la seule admin désactivée : le plus ancien membre prend le relais en direct, elle apparaît « Désactivé »", async ({
  browser,
  request,
}) => {
  const { admin, alice, bob, carol } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `relais-${tag()}`,
    memberIds: [bob.user.id],
  });
  // Carol arrive après Bob : c'est lui le plus ancien membre actif.
  await call(request, alice.token, "POST", `/channels/${channel.id}/members`, {
    userIds: [carol.user.id],
  });
  const bobPage = await openAs(browser, bob);
  await openSalon(bobPage, channel.name);

  // L'admin du chat désactive Alice (panneau d'admin).
  await call(request, admin.token, "PATCH", `/auth/users/${alice.user.id}`, { status: "disabled" });

  // Chez Bob, sans recharger : le relais, signé par lui, et ses droits.
  await expect(
    systemLine(bobPage, `${bob.user.displayName} est maintenant admin du groupe`)
  ).toBeVisible();
  await bobPage.getByRole("button", { name: "Détails du groupe" }).click();
  const details = bobPage.getByRole("dialog", { name: /^Détails de/ });
  await expect(details.getByRole("button", { name: "Supprimer le groupe" })).toBeVisible();
  await details.getByRole("tab", { name: /Membres/ }).click();
  await expect(adminPill(memberRow(details, bob))).toBeVisible();
  // Alice reste membre, signalée « Désactivé » : plus de pastille « Admin », et
  // personne ne la nomme (le serveur refuserait, 403 target_disabled).
  const aliceRow = memberRow(details, alice);
  await expect(aliceRow.getByText("Désactivé", { exact: true })).toBeVisible();
  await expect(adminPill(aliceRow)).toHaveCount(0);
  await expect(aliceRow.getByRole("button", { name: "Nommer admin" })).toHaveCount(0);
  await expect(memberRow(details, carol).getByRole("button", { name: "Nommer admin" })).toBeVisible();
});

test("la seule admin quitte un salon dont les autres membres sont désactivés : elle sait que personne ne prend le relais", async ({
  browser,
  request,
}) => {
  const { admin, alice, bob } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `isole-${tag()}`,
    memberIds: [bob.user.id],
  });
  await call(request, admin.token, "PATCH", `/auth/users/${bob.user.id}`, { status: "disabled" });
  const page = await openAs(browser, alice);
  await openSalon(page, channel.name);

  await page.getByRole("button", { name: "Détails du groupe" }).click();
  const details = page.getByRole("dialog", { name: /^Détails de/ });
  await details.getByRole("button", { name: "Quitter le groupe" }).click();
  await expect(
    details.getByText(
      "Vous êtes le seul admin et les autres membres sont désactivés : le groupe restera sans admin."
    )
  ).toBeVisible();
  await expect(details.getByText("le membre le plus ancien le deviendra")).toHaveCount(0);

  // Même avertissement depuis le menu contextuel (boîte de confirmation).
  await details.getByRole("button", { name: "Fermer" }).click();
  const question = new Promise((resolve) =>
    page.once("dialog", (d) => resolve(d.message()))
  );
  await sidebarItem(page, channel.name).click({ button: "right" });
  await page.getByRole("button", { name: "Quitter le groupe" }).click();
  expect(await question).toContain("les autres membres sont désactivés, le groupe restera sans admin");
});

test("« Désactivé » dans les membres d'un salon, pas dans « Général »", async ({ browser, request }) => {
  const { admin, alice, bob } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `badge-${tag()}`,
    memberIds: [bob.user.id],
  });
  await call(request, admin.token, "PATCH", `/auth/users/${bob.user.id}`, { status: "disabled" });
  // Ouverte après la désactivation : les listes de membres portent déjà le statut
  // de Bob — le salon le montre, ce qui rend la vérification sur « Général » parlante.
  const page = await openAs(browser, alice);
  await openSalon(page, channel.name);
  await page.getByRole("button", { name: "Détails du groupe" }).click();
  let details = page.getByRole("dialog", { name: /^Détails de/ });
  await details.getByRole("tab", { name: /Membres/ }).click();
  await expect(memberRow(details, bob).getByText("Désactivé", { exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Fermer" }).click();
  await expect(details).toBeHidden();

  // Tout le chat est membre de « Général » : le badge n'y est pas affiché.
  await openSalon(page, "Général");
  await page.getByRole("button", { name: "Détails du groupe" }).click();
  details = page.getByRole("dialog", { name: /^Détails de .*Général/ });
  await details.getByRole("tab", { name: /Membres/ }).click();
  await expect(memberRow(details, bob)).toBeVisible();
  await expect(memberRow(details, bob).getByText("Désactivé", { exact: true })).toHaveCount(0);
});

test("quitter un salon privé dont les autres membres sont désactivés : personne ne pourra vous y rajouter", async ({
  browser,
  request,
}) => {
  const { admin, alice, bob } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `prive-isole-${tag()}`,
    isPrivate: true,
    memberIds: [bob.user.id],
  });
  await call(request, admin.token, "PATCH", `/auth/users/${bob.user.id}`, { status: "disabled" });
  const page = await openAs(browser, alice);
  await openSalon(page, channel.name);

  // Détails : pas de « Un membre pourra vous ajouter à nouveau », démenti ici.
  await page.getByRole("button", { name: "Détails du groupe" }).click();
  const details = page.getByRole("dialog", { name: /^Détails de/ });
  await details.getByRole("button", { name: "Quitter le groupe" }).click();
  await expect(
    details.getByText(
      "Vous ne verrez plus ce groupe, et personne ne pourra vous y rajouter : ses autres membres sont désactivés. Il restera sans admin tant que l'un d'eux n'est pas réactivé."
    )
  ).toBeVisible();
  await expect(details.getByText("Un membre pourra vous ajouter à nouveau")).toHaveCount(0);
  await details.getByRole("button", { name: "Fermer" }).click();

  // Menu contextuel : même avertissement, puis départ confirmé.
  const question = new Promise((resolve) => page.once("dialog", (d) => resolve(d.message())));
  await sidebarItem(page, channel.name).click({ button: "right" });
  await page.getByRole("button", { name: "Quitter le groupe" }).click();
  expect(await question).toContain("Personne ne pourra vous y rajouter : ses autres membres sont désactivés.");
  await expect(sidebarItem(page, channel.name)).toHaveCount(0);

  // Le salon a survécu, sans admin ; Bob réactivé le reprend.
  await call(request, admin.token, "PATCH", `/auth/users/${bob.user.id}`, { status: "active" });
  const { channels } = await call(request, bob.token, "GET", "/channels");
  expect(channels.find((c) => c.id === channel.id)?.adminIds).toEqual([bob.user.id]);
});

test("l'onglet « Membres » montre qui est dans le groupe, et on y ajoute et retire en un clic", async ({
  browser,
  request,
}) => {
  const { admin, alice, bob, carol } = await setup(request);
  const { channel } = await call(request, alice.token, "POST", "/channels", {
    name: `membres-${tag()}`,
    isPrivate: true,
    memberIds: [bob.user.id],
  });
  const carolPage = await openAs(browser, carol);
  const page = await openAs(browser, alice);
  await openSalon(page, channel.name);

  // « + Membres » ouvre les détails sur l'onglet des membres, curseur dans la
  // recherche : plus de fenêtre d'ajout à part.
  await page.getByRole("button", { name: "+ Membres" }).click();
  const details = page.getByRole("dialog", { name: /^Détails de/ });
  await expect(details.getByRole("tab", { name: "Membres (2)" })).toHaveAttribute("aria-selected", "true");
  const search = details.getByRole("searchbox", { name: "Rechercher une personne" });
  await expect(search).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Ajouter des personnes" })).toHaveCount(0);

  // La vue : les membres d'un côté, les autres de l'autre, chacun une fois.
  const members = inGroup(details);
  const others = toAdd(details);
  await expect(members.getByRole("heading")).toHaveText("Dans le groupe (2)");
  await expect(personIn(members, alice)).toContainText("(vous)");
  await expect(personIn(members, bob)).toBeVisible();
  await expect(personIn(members, carol)).toHaveCount(0);
  await expect(personIn(others, carol)).toBeVisible();
  await expect(personIn(others, admin)).toBeVisible();
  await expect(personIn(others, bob)).toHaveCount(0);
  await expect(personIn(others, alice)).toHaveCount(0);
  // Pas de « Retirer » face à soi-même : on quitte le groupe par le pied du panneau.
  await expect(removeButton(personIn(members, alice))).toHaveCount(0);

  // La recherche filtre les deux sections.
  await search.fill(carol.user.displayName);
  await expect(members.getByText("Aucun membre ne correspond.")).toBeVisible();
  await expect(personIn(others, admin)).toHaveCount(0);

  // Ajouter : un clic, Carol passe dans le groupe, qui en garde la trace.
  await personIn(others, carol).getByRole("button", { name: "Ajouter" }).click();
  await expect(personIn(members, carol)).toBeVisible();
  await expect(personIn(others, carol)).toHaveCount(0);
  await expect(details.getByRole("tab", { name: "Membres (3)" })).toBeVisible();
  await expect(systemLine(page, `a ajouté ${carol.user.displayName} au groupe`)).toBeVisible();
  await expect(carolPage.getByText(`${alice.user.displayName} vous a ajouté`)).toBeVisible();
  await expect(sidebarItem(carolPage, channel.name)).toBeVisible();

  // Retirer : un clic, Carol repasse dans « Ajouter au groupe » (de quoi
  // rattraper une erreur) ; elle en est prévenue et le groupe quitte sa liste.
  await search.fill("");
  await expect(members.getByRole("heading")).toHaveText("Dans le groupe (3)");
  await removeButton(personIn(members, carol)).click();
  await expect(personIn(members, carol)).toHaveCount(0);
  await expect(personIn(others, carol).getByRole("button", { name: "Ajouter" })).toBeVisible();
  await expect(details.getByRole("tab", { name: "Membres (2)" })).toBeVisible();
  await expect(systemLine(page, `a retiré ${carol.user.displayName} du groupe`)).toBeVisible();
  await expect(carolPage.getByText(`${alice.user.displayName} vous a retiré du groupe`)).toBeVisible();
  await expect(carolPage.getByRole("button", { name: new RegExp(channel.name) })).toHaveCount(0);

  // Chez Bob, simple membre : il ajoute aussi, mais ne retire pas l'admin.
  const bobPage = await openAs(browser, bob);
  await openSalon(bobPage, channel.name);
  await bobPage.getByRole("button", { name: /^\d+ membres?$/ }).click();
  const bobDetails = bobPage.getByRole("dialog", { name: /^Détails de/ });
  await expect(bobDetails.getByRole("searchbox", { name: "Rechercher une personne" })).not.toBeFocused();
  await expect(personIn(toAdd(bobDetails), carol).getByRole("button", { name: "Ajouter" })).toBeVisible();
  await expect(adminPill(memberRow(bobDetails, alice))).toBeVisible();
  await expect(removeButton(memberRow(bobDetails, alice))).toHaveCount(0);
  await bobDetails.getByRole("button", { name: "Fermer" }).click();

  // « Général » (tout le chat en est membre) : la liste, sans section d'ajout
  // ni « Retirer ».
  await openSalon(bobPage, "Général");
  await bobPage.getByRole("button", { name: "Détails du groupe" }).click();
  const general = bobPage.getByRole("dialog", { name: /^Détails de .*Général/ });
  await general.getByRole("tab", { name: /Membres/ }).click();
  await expect(memberRow(general, carol)).toBeVisible();
  await expect(toAdd(general)).toHaveCount(0);
  await expect(general.getByRole("button", { name: "Retirer", exact: true })).toHaveCount(0);
});
