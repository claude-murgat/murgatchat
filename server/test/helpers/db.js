import { prisma } from "../../src/db.ts";

export { prisma };

// Wipe every table between tests for isolation. CASCADE + RESTART IDENTITY so
// order is irrelevant and sequences reset. Fast enough to run in beforeEach.
// `AppSetting` ne dépend de rien : nommé pour qu'un réglage (connexion par mot
// de passe coupée) ne survive pas au test qui l'a posé.
export async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "Reaction","Attachment","Message","Membership","PushToken","Channel","User","AppSetting" RESTART IDENTITY CASCADE'
  );
}
