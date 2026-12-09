-- Plus de « Mot de passe oublié » : toutes les adresses @charlesmurgat.com
-- arrivent dans une boîte mail commune, lisible par tout le personnel, donc un
-- lien de réinitialisation envoyé par e-mail permettait à n'importe quel
-- collègue de prendre n'importe quel compte. Le chat n'envoie plus aucun e-mail
-- (recours : « Se connecter avec Keycloak »). Les jetons de réinitialisation en
-- attente partent avec la table (index et clé étrangère compris).

-- DropForeignKey
ALTER TABLE "PasswordReset" DROP CONSTRAINT "PasswordReset_userId_fkey";

-- DropTable
DROP TABLE "PasswordReset";
