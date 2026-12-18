import { test, expect } from "@playwright/test";

// Issue #559 : à l'affichage d'une photo jointe — la vignette dans le fil comme
// l'aperçu plein écran — un indicateur de chargement doit être visible pendant
// le téléchargement, au lieu d'une zone vide/figée sans aucun retour visuel
// (ressenti comme une app qui ne répond pas).
//
// `bypassCSP` : le stack e2e sert l'API en http://localhost:4001, que la CSP de
// nginx (`img-src … https:`) refuse pour les images — en production l'API est en
// https. Sans ce contournement les images ne se chargeraient pas (même raison
// que les autres specs de pièces jointes).
test.use({ bypassCSP: true });

const API_URL = process.env.E2E_API_URL || "http://localhost:4001";
const tag = () => `ldg_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4)}`;

// DB vierge avant l'essai (POST /test/reset gated par E2E_TEST_MODE ; un 404 —
// stack sans cette option — est toléré).
test.beforeEach(async ({ request }) => {
  const res = await request.post(`${API_URL.replace("localhost", "127.0.0.1")}/test/reset`);
  if (!res.ok() && res.status() !== 404) {
    throw new Error(`/test/reset failed: HTTP ${res.status()}`);
  }
});

// Premier compte (DB vierge) : le serveur le bootstrap en admin et ouvre
// directement #Général avec son composer.
async function bootstrapAdmin(page) {
  const t = tag();
  await page.goto("/");
  const server = page.getByPlaceholder(/Adresse du serveur/);
  await expect(server).toBeVisible();
  await server.fill(API_URL);
  await page.getByRole("button", { name: "Tester" }).click();
  await expect(page.getByText(/joignable/)).toBeVisible();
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
  await expect(page.getByPlaceholder("Message dans #Général")).toBeVisible();
  const hideBanner = page.getByRole("button", { name: "Masquer" });
  if (await hideBanner.count()) await hideBanner.click();
}

// PNG réel généré par le navigateur (canvas), pour que l'image ait de vraies
// dimensions naturelles.
async function pngOf(page, width, height) {
  const b64 = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#3f0e40";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#bcabbc";
      ctx.fillRect(0, h / 3, w, h / 3);
      return c.toDataURL("image/png").split(",")[1];
    },
    [width, height]
  );
  return Buffer.from(b64, "base64");
}

const messageRow = (page, text) => page.locator("div.group").filter({ hasText: text }).last();

async function send(page, file, text) {
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByText(file.name)).toBeVisible();
  const composer = page.getByPlaceholder(/^Message dans/);
  await composer.fill(text);
  await composer.press("Enter");
  return messageRow(page, text);
}

test("indicateur de chargement des photos (vignette et aperçu plein écran)", async ({ page }) => {
  await bootstrapAdmin(page);

  // Les images sont servies avec du retard : la fenêtre de chargement est alors
  // assez longue pour observer l'indicateur de façon déterministe. Activer le
  // routage coupe aussi le cache HTTP, donc l'aperçu plein écran redemande bien
  // l'image au lieu de la reprendre instantanément du cache.
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "image") {
      await new Promise((r) => setTimeout(r, 3000));
    }
    await route.continue();
  });

  const row = await send(
    page,
    { name: "photo.png", mimeType: "image/png", buffer: await pngOf(page, 800, 600) },
    "photo avec indicateur"
  );

  // 1) Vignette : l'indicateur est visible pendant le téléchargement.
  await expect(row.getByRole("status")).toBeVisible();

  // 2) Aperçu plein écran : on l'ouvre pendant que la vignette charge encore ;
  //    sa propre image repart d'une requête (également retardée) → indicateur.
  await row.getByRole("img", { name: "photo.png" }).click();
  const modal = page
    .locator("div.fixed.inset-0")
    .filter({ has: page.getByRole("button", { name: "Fermer" }) });
  await expect(modal.getByRole("status")).toBeVisible();

  // 3) Une fois téléchargée, l'image s'affiche et l'indicateur disparaît.
  const full = modal.locator("img");
  await expect
    .poll(() => full.evaluate((img) => img.complete && img.naturalWidth > 0), { timeout: 10_000 })
    .toBe(true);
  await expect(modal.getByRole("status")).toBeHidden();
  await expect(full).toBeVisible();

  // Fermer l'aperçu : la vignette a terminé, son indicateur a disparu aussi.
  await page.getByRole("button", { name: "Fermer" }).click();
  const thumb = row.getByRole("img", { name: "photo.png" });
  await expect
    .poll(() => thumb.evaluate((img) => img.complete && img.naturalWidth > 0), { timeout: 10_000 })
    .toBe(true);
  await expect(row.getByRole("status")).toBeHidden();
});
