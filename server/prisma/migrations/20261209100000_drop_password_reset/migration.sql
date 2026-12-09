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

-- Invitations encore en attente : créées avant cette version, elles ont été
-- envoyées par e-mail, donc lisibles dans la boîte commune. Leur lien
-- permettrait encore, pendant 7 jours, de créer le compte sous l'adresse d'un
-- autre avec son propre mot de passe. Elles expirent ici (affichées
-- « Expirée ») ; l'admin refait celles qui servent encore et les remet en main
-- propre. Les invitations acceptées ou déjà expirées ne changent pas.
UPDATE "Invitation" SET "expiresAt" = CURRENT_TIMESTAMP
WHERE "acceptedAt" IS NULL AND "expiresAt" > CURRENT_TIMESTAMP;
