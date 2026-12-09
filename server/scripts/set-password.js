// Mot de passe temporaire pour une personne qui a oublié le sien et n'a pas de
// recours Keycloak (« Mot de passe oublié ? Contactez l'administrateur du
// chat. » sur l'écran de connexion). Le chat n'envoie aucun e-mail (boîte mail
// commune) : l'administrateur du serveur lance, sur le serveur,
//
//   docker compose exec server node scripts/set-password.js <e-mail ou identifiant>
//
// puis donne le mot de passe affiché DE VIVE VOIX (jamais par e-mail) ; la
// personne le change ensuite dans son profil. Code de sortie : 0 posé, 1 compte
// introuvable ou désactivé, 2 usage.
import { prisma } from "../src/db.ts";
import { passwordLoginEnabled } from "../src/sso.ts";
import { setTemporaryPassword } from "../src/tempPassword.ts";

const identifier = process.argv[2] || "";
if (!identifier.trim()) {
  console.error("Usage : node scripts/set-password.js <e-mail ou identifiant>");
  process.exit(2);
}

try {
  const result = await setTemporaryPassword(identifier);
  if (!result.ok) {
    console.error(
      result.error === "disabled"
        ? `Compte « ${identifier} » désactivé : réactivez-le d'abord dans le panneau d'administration.`
        : `Aucun compte avec l'adresse e-mail ou l'identifiant « ${identifier} ».`
    );
    process.exitCode = 1;
  } else {
    const { user, password } = result;
    console.log(`Mot de passe temporaire de ${user.displayName} (${user.username}, ${user.email}) :`);
    console.log("");
    console.log(`  ${password}`);
    console.log("");
    console.log("À donner de vive voix (jamais par e-mail : la boîte mail est commune).");
    console.log("La personne le change ensuite dans son profil.");
    if (!(await passwordLoginEnabled())) {
      console.log(
        "Attention : la connexion par mot de passe est coupée (onglet « Keycloak » du panneau" +
          " d'administration) ; ce mot de passe ne servira qu'une fois rétablie."
      );
    }
  }
} finally {
  await prisma.$disconnect();
}
