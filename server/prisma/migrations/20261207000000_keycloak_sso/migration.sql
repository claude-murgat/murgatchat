-- Connexion Keycloak (SSO). Additif pour les comptes existants : ils gardent
-- leur mot de passe et seront reliés à leur compte Keycloak (par e-mail vérifié)
-- à leur première connexion Keycloak.
--   - User.passwordHash devient facultatif : un compte créé par Keycloak n'a pas
--     de mot de passe local ;
--   - User.keycloakSub : identifiant du compte Keycloak relié (unique) ;
--   - User.lastLoginAt / lastLoginMethod : suivi de la bascule (panneau d'admin) ;
--   - SsoLogin : connexions Keycloak en cours (state OIDC, PKCE, confirmation
--     des apps de bureau et Android, code à usage unique remis au client qui a
--     lancé la connexion) ;
--   - AppSetting : réglages modifiables depuis le panneau d'admin
--     ("passwordLogin" : connexion par mot de passe permise, absent = oui).

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "keycloakSub" TEXT,
ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "lastLoginMethod" TEXT,
ALTER COLUMN "passwordHash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "SsoLogin" (
    "id" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "pkceVerifier" TEXT NOT NULL,
    "returnTo" TEXT NOT NULL,
    "client" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "codeHash" TEXT,
    "confirmHash" TEXT,
    "userId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "SsoLogin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "SsoLogin_codeHash_key" ON "SsoLogin"("codeHash");

-- CreateIndex
CREATE INDEX "SsoLogin_expiresAt_idx" ON "SsoLogin"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_keycloakSub_key" ON "User"("keycloakSub");

-- AddForeignKey
ALTER TABLE "SsoLogin" ADD CONSTRAINT "SsoLogin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
