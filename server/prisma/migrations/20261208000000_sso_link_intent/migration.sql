-- Connexion Keycloak : « Relier mon compte Keycloak » (bandeau, session ouverte)
-- garde le compte du chat à relier. La connexion ne mène alors qu'à ce compte :
-- jamais de compte créé ni de bascule vers un autre quand l'adresse e-mail de
-- Keycloak diffère de celle du chat (refus email_mismatch, routes/sso.ts).

-- AlterTable
ALTER TABLE "SsoLogin" ADD COLUMN     "linkUserId" TEXT;

-- AddForeignKey
ALTER TABLE "SsoLogin" ADD CONSTRAINT "SsoLogin_linkUserId_fkey" FOREIGN KEY ("linkUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
