import { test, expect } from "@playwright/test";

// Issue #589 — recherche par mots-clés DANS la conversation ouverte.
//
// La recherche plein texte serveur (GET /search) acceptait déjà un `channelId`,
// mais aucune UI ne la restreignait à la conversation courante : seule la
// recherche unifiée de la barre latérale (globale, #319) l'exposait. Le
// correctif ajoute un bouton « Rechercher » dans l'en-tête de la conversation
// qui ouvre un champ dédié ; les résultats ne portent QUE sur ce salon.
//
// Ce parcours sème le MÊME mot-clé dans deux salons, ouvre la recherche
// intra-salon depuis le second, et vérifie l'invariant : seul le message du
// salon ouvert remonte — jamais celui de l'autre salon (ce que ferait une
// recherche globale).

const API_URL = process.env.E2E_API_URL || "http://localhost:4001";
const tag = () => `s589_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4)}`;

// DB vierge avant chaque tentative (POST /test/reset gated par E2E_TEST_MODE ;
// un 404 — stack sans cette option — est toléré). Voir search.spec.js (#319).
test.beforeEach(async ({ request }) => {
  // Requête côté Node : forcer IPv4 (Windows résout "localhost" en ::1, où le
  // serveur lié en IPv4 refuse la connexion ; Linux/CI n'est pas concerné).
  const res = await request.post(`${API_URL.replace("localhost", "127.0.0.1")}/test/reset`);
  if (!res.ok() && res.status() !== 404) {
    throw new Error(`/test/reset failed: HTTP ${res.status()}`);
  }
});

async function configureServer(page) {
  const server = page.getByPlaceholder(/Adresse du serveur/);
  await expect(server).toBeVisible();
  await server.fill(API_URL);
  await page.getByRole("button", { name: "Tester" }).click();
  await expect(page.getByText(/joignable/)).toBeVisible();
}

// Premier compte (DB vierge) : le serveur le bootstrap en admin.
async function bootstrapAdmin(page) {
  const t = tag();
  await page.goto("/");
  await configureServer(page);
  const banner = page.getByRole("button", { name: "Créer le compte admin" });
  const inviteLink = page.getByRole("button", { name: /j'ai une invitation/i });
  if (await banner.count()) await banner.first().click();
  else await inviteLink.click();
  await expect(page.getByPlaceholder("Nom affiché")).toBeVisible();
  await page.getByPlaceholder("Nom affiché").fill(`Admin ${t}`);
  await page.getByPlaceholder("Nom d'utilisateur").fill(t);
  await page.getByPlaceholder("Email").fill(`${t}@e2e.local`);
  await page.getByPlaceholder("Mot de passe").fill("test1234");
  const submit = page.getByRole("button", { name: "Créer le compte admin", exact: true });
  if (await submit.count()) await submit.click();
  else await page.getByRole("button", { name: "S'inscrire", exact: true }).click();
  await expect(page.getByRole("button", { name: /Général/ })).toBeVisible();
  return t;
}

// Crée un salon privé via la recherche unifiée (action « Créer le groupe « … » »).
async function createPrivateChannel(page, name) {
  await page.getByPlaceholder(/^Rechercher…/).fill(name);
  await page.getByRole("button", { name: /Créer le groupe/ }).click();
  const dialog = page.getByRole("dialog", { name: "Créer un groupe" });
  await expect(dialog).toBeVisible();
  await dialog.getByPlaceholder("ex. projet-chantier").fill(name);
  await dialog.getByRole("button", { name: "Suivant" }).click();
  await dialog.getByText("Privé", { exact: true }).click();
  await dialog.getByRole("button", { name: "Créer", exact: true }).click();
  const skip = page.getByRole("button", { name: "Ignorer pour l'instant" });
  await skip.click();
  await expect(skip).toBeHidden();
}

test("recherche intra-conversation : ne remonte que les messages du salon ouvert", async ({
  page,
}) => {
  page.on("dialog", (d) => d.accept());
  await bootstrapAdmin(page);

  // Salon A : on y sème le mot-clé.
  const chA = `e2e-a-${Date.now().toString(36)}`;
  await createPrivateChannel(page, chA);
  const composerA = page.getByPlaceholder(`Message dans #${chA}`);
  await composerA.fill("le xylophone magique du salon A");
  await composerA.press("Enter");
  await expect(page.getByText("le xylophone magique du salon A")).toBeVisible();

  // Salon B : même mot-clé, autre message. On reste dans B pour la recherche.
  const chB = `e2e-b-${Date.now().toString(36)}`;
  await createPrivateChannel(page, chB);
  const composerB = page.getByPlaceholder(`Message dans #${chB}`);
  await composerB.fill("le xylophone discret du salon B");
  await composerB.press("Enter");
  await expect(page.getByText("le xylophone discret du salon B")).toBeVisible();

  // Le message du salon A n'est pas chargé dans le fil de B.
  await expect(page.getByText("le xylophone magique du salon A")).toHaveCount(0);

  // Ouvre la recherche DANS la conversation (bouton de l'en-tête) et interroge.
  await page.getByRole("button", { name: "Rechercher dans la conversation" }).click();
  const field = page.getByPlaceholder(/Rechercher dans cette conversation/);
  await expect(field).toBeVisible();
  await field.fill("xylophone");

  // Le terme ressort surligné (<mark>) : la recherche intra-salon fonctionne.
  await expect(page.locator("mark", { hasText: /xylophone/i })).toBeVisible();

  // Invariant #589 : scope limité au salon ouvert. Le message du salon A ne doit
  // JAMAIS apparaître (une recherche globale, elle, l'aurait remonté).
  await expect(page.getByText(/salon A/)).toHaveCount(0);

  // Cliquer le résultat met le message correspondant en évidence dans le fil.
  await page
    .getByRole("button")
    .filter({ has: page.locator("mark", { hasText: /xylophone/i }) })
    .click();
  await expect(page.getByText("le xylophone discret du salon B")).toBeVisible();
});
