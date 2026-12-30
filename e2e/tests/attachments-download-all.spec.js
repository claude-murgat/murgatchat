import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";

// Issue #479 / #566 : quand un message comporte plusieurs pièces jointes, un
// bouton « Tout télécharger » doit permettre de les enregistrer toutes en une
// seule action, au lieu de cliquer sur chaque bouton individuel. Depuis #566 ce
// n'est plus un téléchargement par fichier (une boîte de dialogue chacun,
// fastidieux) mais UNE archive zip unique regroupant tous les fichiers. Le bouton
// ne doit PAS apparaître lorsqu'il n'y a qu'une pièce jointe (le bouton par
// fichier suffit alors).
//
// `bypassCSP` : le stack e2e sert l'API en http://localhost:4001, que la CSP de
// nginx (`img-src … https:`) refuse pour les vignettes — en production l'API est
// en https. Sans ce contournement les images ne se chargeraient pas (même raison
// que les autres specs de pièces jointes).
test.use({ bypassCSP: true });

const API_URL = process.env.E2E_API_URL || "http://localhost:4001";
const tag = () => `dla_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e4)}`;

test.beforeEach(async ({ request }) => {
  const res = await request.post(`${API_URL.replace("localhost", "127.0.0.1")}/test/reset`);
  if (!res.ok() && res.status() !== 404) {
    throw new Error(`/test/reset failed: HTTP ${res.status()}`);
  }
});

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

const messageRow = (page, text) =>
  page.locator("div.group").filter({ hasText: text }).last();

// Petit document réel (quelques octets suffisent : seul le téléchargement nous
// intéresse ici, pas le rendu).
const doc = (name) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from(`%PDF-1.4 ${name}`),
});

async function send(page, files, text) {
  await page.locator('input[type="file"]').setInputFiles(files);
  for (const f of files) {
    await expect(page.getByText(f.name)).toBeVisible();
  }
  const composer = page.getByPlaceholder(/^Message dans/);
  await composer.fill(text);
  await composer.press("Enter");
  return messageRow(page, text);
}

test("plusieurs pièces jointes : « Tout télécharger » produit une archive zip (#479, #566)", async ({
  page,
}) => {
  await bootstrapAdmin(page);

  const files = [doc("rapport.pdf"), doc("annexe.pdf"), doc("budget.pdf")];
  const row = await send(page, files, "message multi pièces jointes");

  // Le bouton groupé apparaît et affiche le nombre de pièces jointes.
  const downloadAll = row.getByRole("button", { name: `Tout télécharger (${files.length})` });
  await expect(downloadAll).toBeVisible();

  // Un clic déclenche UN SEUL téléchargement : une archive .zip (et non plus un
  // fichier par pièce jointe, cf. #566).
  const downloads = [];
  page.on("download", (d) => downloads.push(d));
  const [download] = await Promise.all([page.waitForEvent("download"), downloadAll.click()]);
  expect(download.suggestedFilename()).toMatch(/\.zip$/);

  // L'archive regroupe EXACTEMENT toutes les pièces jointes, sans oubli : les
  // noms de fichiers sont stockés en clair dans les en-têtes zip (y compris quand
  // les données sont compressées), on les retrouve donc dans les octets bruts.
  const buf = await fs.readFile(await download.path());
  expect(buf.subarray(0, 2).toString("latin1")).toBe("PK"); // signature zip
  for (const f of files) {
    expect(buf.includes(Buffer.from(f.name, "latin1"))).toBeTruthy();
  }

  // Et il n'y a pas d'autre téléchargement parasite (le regroupement est bien
  // unique, c'est tout l'objet de #566). On laisse un court délai pour attraper
  // un éventuel second événement avant d'assurer qu'il n'y en a qu'un.
  await page.waitForTimeout(500);
  expect(downloads.length).toBe(1);
});

test("« Tout télécharger » affiche sa progression jusqu'à l'archive prête", async ({ page }) => {
  await bootstrapAdmin(page);
  const files = [doc("rapport.pdf"), doc("annexe.pdf"), doc("budget.pdf")];
  const row = await send(page, files, "message à progression");

  // Un des trois fichiers est retenu : la barre doit s'arrêter en chemin.
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let requests = 0;
  await page.route(/\/uploads\/[^/]+\?token=/, async (route) => {
    if (++requests === 3) await held;
    await route.continue();
  });

  await row.getByRole("button", { name: /^Tout télécharger/ }).click();
  const bar = row.getByRole("progressbar");
  await expect(bar).toHaveAttribute("aria-valuenow", /^6\d$/); // 2 fichiers sur 3
  await expect(row.getByText("Téléchargement de 3 fichiers…")).toBeVisible();
  await expect(row.getByRole("button", { name: /^Tout télécharger/ })).toHaveCount(0);

  // Changer de conversation puis revenir : la barre est toujours là.
  await page.getByText("Mes notes", { exact: true }).click();
  await expect(bar).toHaveCount(0);
  await page.getByText("Général", { exact: true }).first().click();
  await expect(bar).toHaveAttribute("aria-valuenow", /^6\d$/);

  const download = page.waitForEvent("download");
  release();
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);
  await expect(row.getByText("Archive prête")).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test("« Tout télécharger » : un fichier en échec, repli annoncé", async ({ page }) => {
  await bootstrapAdmin(page);
  const row = await send(page, [doc("un.pdf"), doc("deux.pdf")], "message en échec");
  await page.route(/\/uploads\/[^/]+\?token=[^&]*$/, (route) => route.fulfill({ status: 500 }));

  await row.getByRole("button", { name: /^Tout télécharger/ }).click();
  await expect(row.getByText(/fichiers téléchargés un par un/)).toBeVisible();
  await expect(row.getByRole("button", { name: /^Tout télécharger/ })).toBeVisible();
});

test("une seule pièce jointe : pas de bouton « Tout télécharger » (#479)", async ({ page }) => {
  await bootstrapAdmin(page);

  const row = await send(page, [doc("seul.pdf")], "message une seule pièce jointe");

  // Le bouton par fichier reste présent…
  await expect(row.getByRole("button", { name: "Télécharger seul.pdf" })).toBeVisible();
  // …mais pas le bouton groupé, inutile pour une unique pièce jointe.
  await expect(row.getByRole("button", { name: /^Tout télécharger/ })).toHaveCount(0);
});
