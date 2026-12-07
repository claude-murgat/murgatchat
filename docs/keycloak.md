# Connexion Keycloak (SSO)

Le chat se connecte au Keycloak de l'entreprise (`https://auth.charlesmurgat.com`,
royaume `charlesmurgat`). Tout compte du royaume peut se connecter : son compte du chat
est créé à sa première connexion, ou relié au compte existant de même adresse e-mail
(historique conservé). La connexion par mot de passe reste possible pendant la
transition, puis un admin la coupe depuis le panneau d'administration, sans nouvelle
version.

## Principe

Le serveur du chat est le **seul client Keycloak** (client confidentiel, code
d'autorisation + PKCE S256, secret envoyé en `client_secret_post`), comme l'app
`keycloak-users`. Le chat n'est pas derrière la plateforme oauth2-proxy des autres apps :
il a des clients natifs (app de bureau, APK Android).

1. Le client (web/PWA, app de bureau, APK) demande au serveur l'adresse de connexion
   (`POST /auth/sso/start`) et reçoit avec elle un **secret**, par l'API seulement.
2. Le navigateur passe par Keycloak, qui revient sur le serveur :
   `https://serveur-chat.charlesmurgat.com/auth/sso/callback`, la **seule** adresse de
   retour déclarée chez Keycloak.
3. Le serveur vérifie les jetons, retrouve, relie ou crée le compte du chat, puis renvoie
   le navigateur vers le client qui a lancé la connexion avec un code à usage unique
   (2 minutes) :
   - web/PWA : la page du chat elle-même (origine d'`APP_URL`) ;
   - app de bureau (Windows, Linux, TSE partagé) : `http://127.0.0.1:<port>/sso`, un port
     éphémère ouvert par l'app le temps de la connexion (boucle locale, aucune règle de
     pare-feu) ;
   - APK Android : `com.charlesmurgat.chat://sso`.

   Pour l'app de bureau et l'APK, le serveur affiche d'abord une page « Connecter
   l'application Chat de bureau (ou Android) en tant que *nom* ? » (compte, heure de la
   demande) : le code n'est émis qu'après « Connecter » ; « Annuler » arrête la connexion.
4. Seul ce client, qui détient le secret, peut échanger le code contre la session
   habituelle du chat (`POST /auth/sso/exchange`). Sur le TSE, une autre session qui
   intercepterait le code d'une connexion lancée par quelqu'un d'autre ne peut donc rien
   en faire.

Comment le compte du chat est trouvé, dans l'ordre :

- déjà relié à ce compte Keycloak (identifiant `sub`) : ce compte ; si son adresse a
  changé dans Keycloak (vérifiée, libre dans le chat), elle suit ;
- sinon le compte de **même adresse e-mail**, si Keycloak la dit vérifiée : il est relié ;
- sinon un compte est créé : identifiant tiré du nom d'utilisateur Keycloak (minuscules,
  sans accents, `-2`, `-3`… en cas de doublon), nom affiché tiré du nom complet, sans mot
  de passe ; il rejoint « Général » et reçoit « Mes notes », comme une inscription.

Un compte désactivé dans le chat le reste : la connexion est refusée. Les admins restent
gérés dans le chat ; en plus, le rôle de royaume `admin-apps` ou le rôle de client
`murgatchat:admin` rend admin à la connexion (jamais l'inverse : un admin n'est pas
rétrogradé par Keycloak).

### Risque restant : une connexion lancée par un tiers (TSE, Android)

Le secret protège une connexion que la personne a lancée elle-même. Il ne protège pas
d'une connexion **lancée par quelqu'un d'autre** : sur le TSE, l'adresse `127.0.0.1` est
commune à toutes les sessions, si bien qu'un autre utilisateur du TSE peut lancer une
connexion « app de bureau » vers un port à lui, puis envoyer l'adresse Keycloak (le vrai
`auth.charlesmurgat.com`) à sa victime. Si celle-ci a déjà une session Keycloak ouverte,
Keycloak ne lui demande rien et le code repartirait vers l'autre session, qui a le secret.
Même chose sur Android avec une appli malveillante qui revendiquerait le schéma
`com.charlesmurgat.chat`.

C'est la raison de la page de confirmation : la victime voit « Connecter l'application
Chat de bureau en tant que *son nom* ? » et l'avertissement « Vous n'avez pas lancé cette
connexion vous-même, à l'instant, depuis l'application ? Cliquez sur « Annuler » ». Le
risque n'est pas nul pour autant (hameçonnage : quelqu'un qui clique « Connecter » sans
lire). À rappeler aux utilisateurs du TSE : **ne jamais ouvrir un lien de connexion
Keycloak reçu par message**, et ne cliquer « Connecter » que juste après avoir cliqué
« Se connecter avec Keycloak » dans l'app. La page locale de l'app de bureau, elle,
n'accepte que le retour de la connexion qu'elle attend et ne se laisse pas bloquer par
une autre session (5 s au plus par requête).

## 1. Fiche pour l'administrateur Keycloak

Royaume `charlesmurgat` → **Clients** → **Create client** :

| Réglage | Valeur |
| --- | --- |
| Client type | OpenID Connect |
| Client ID | `murgatchat` |
| Client authentication | **ON** (client confidentiel) |
| Authorization | OFF |
| Standard flow | **ON** |
| Direct access grants | **OFF** |
| Implicit flow | **OFF** |
| Service accounts roles | **ON** (annuaire du panneau d'admin) |
| OAuth 2.0 Device Authorization Grant, OIDC CIBA | OFF |
| Root URL, Home URL | vides |
| Valid redirect URIs | exactement `https://serveur-chat.charlesmurgat.com/auth/sso/callback` |
| Valid post logout redirect URIs | vide |
| Web origins | vide (le navigateur n'appelle jamais Keycloak en JavaScript) |
| Advanced → Proof Key for Code Exchange Code Challenge Method | **S256** |

Puis :

- **Credentials** : Client Authenticator « Client Id and Secret » ; le secret va dans
  `KEYCLOAK_CLIENT_SECRET` (à transmettre à part, jamais par le chat).
- **Service account roles** → *Assign role* → *Filter by clients* → `realm-management` →
  **`view-users`**. Sans lui, l'onglet « Keycloak » du panneau d'admin affiche
  « Annuaire Keycloak indisponible » (la connexion, elle, fonctionne).
- **Client scopes** : laisser `profile`, `email` et `roles` en *Default* (valeurs par
  défaut) : le chat lit `email`, `email_verified`, `preferred_username`, `name`,
  `given_name`, `family_name`, et les rôles dans le jeton d'accès.
- Facultatif : **Roles** → *Create role* `admin` sur le client `murgatchat`, à donner aux
  personnes qui doivent être admins du chat. Le rôle de royaume `admin-apps` (celui de
  l'app fumee-noel) suffit aussi.
- Côté comptes : l'adresse e-mail doit être **vérifiée** (*Email verified* ON). Une
  adresse non vérifiée ne relie ni ne crée de compte du chat (sauf
  `KEYCLOAK_TRUST_UNVERIFIED_EMAIL=1`, déconseillé).

## 2. Variables du serveur (.env de prod)

```bash
# Adresse du web app (déjà utilisée pour les liens d'invitation) : seule origine web
# acceptée en retour de connexion, avec SSO_RETURN_ORIGINS.
APP_URL=https://<adresse du web app>

KEYCLOAK_URL=https://auth.charlesmurgat.com
KEYCLOAK_REALM=charlesmurgat
KEYCLOAK_CLIENT_ID=murgatchat
KEYCLOAK_CLIENT_SECRET=<secret de l'onglet Credentials>
KEYCLOAK_REDIRECT_URI=https://serveur-chat.charlesmurgat.com/auth/sso/callback

# Facultatives (vides en temps normal). Commentaires sur leur propre ligne : après
# une valeur vide, docker compose prendrait « # … » pour la valeur.
# Keycloak vu par le serveur s'il diffère de KEYCLOAK_URL.
KEYCLOAK_INTERNAL_URL=
# Vide = « admin-apps murgatchat:admin ».
KEYCLOAK_ADMIN_ROLES=
# 1 = adresses non vérifiées acceptées (déconseillé).
KEYCLOAK_TRUST_UNVERIFIED_EMAIL=
# Autres origines du web app, séparées par des virgules.
SSO_RETURN_ORIGINS=
# Secours : 1 = mot de passe toujours permis.
PASSWORD_LOGIN_FORCE=
```

Les cinq variables `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID`,
`KEYCLOAK_CLIENT_SECRET` et `KEYCLOAK_REDIRECT_URI` sont requises : l'une vide, et la
connexion Keycloak est coupée (mot de passe seul, comme avant). L'émetteur attendu des
jetons est `KEYCLOAK_URL/realms/KEYCLOAK_REALM`, soit
`https://auth.charlesmurgat.com/realms/charlesmurgat`. `KEYCLOAK_ADMIN_ROLES` : rôles
séparés par des espaces ou des virgules, `x` = rôle de royaume, `client:rôle` = rôle de
client. Détail de chaque variable : [.env.example](../.env.example).

Après modification du `.env`, recréer le conteneur du serveur (`docker compose up -d
server`). Vérification :

```bash
curl https://serveur-chat.charlesmurgat.com/auth/sso/config
# {"enabled":true,"passwordLogin":true}
```

## 3. Déroulé de la bascule

1. **Déployer avec le mot de passe actif** (réglage par défaut). L'écran de connexion
   propose « Se connecter avec Keycloak » au-dessus du formulaire habituel. Qui se connecte
   encore par mot de passe voit le bandeau « Le chat passe à la connexion Keycloak » et son
   bouton « Relier mon compte Keycloak ».
2. **Suivre l'onglet « Keycloak »** du panneau d'administration (admins du chat) : chaque
   compte du chat face à l'annuaire Keycloak.
   - *Relié* : rien à faire.
   - *Dans Keycloak, pas encore relié* : sera relié à sa première connexion Keycloak.
   - *E-mail non vérifié* : faire vérifier l'adresse dans Keycloak.
   - *Désactivé dans Keycloak* : à réactiver chez Keycloak, ou à désactiver dans le chat.
   - *Absent de Keycloak* : aucun compte Keycloak avec cette adresse, ou le compte
     Keycloak auquel le compte du chat était relié a été supprimé. Dans ce dernier cas, si
     l'informatique recrée la personne, sa connexion Keycloak sera refusée (« déjà relié à un
     autre compte du chat ») tant que l'ancien lien n'est pas effacé dans la base :
     `UPDATE "User" SET "keycloakSub" = NULL WHERE email = '<adresse>';`
   - *Inconnu* : annuaire injoignable, la raison est affichée (souvent le rôle
     `view-users` manquant).
   Le filtre « À traiter » masque les comptes reliés ; la dernière connexion et sa méthode
   (mot de passe / Keycloak) disent qui est passé.
3. **Envoyer les absents à l'informatique** : « Exporter les absents (CSV) » (séparateur
   `;`, ouvrable dans Excel) ; l'informatique crée les comptes, avec la même adresse e-mail
   que dans le chat pour que l'historique suive.
4. **Mettre à jour les clients** : les anciennes versions de l'app de bureau et de l'APK
   n'ont pas le bouton Keycloak.
   - TSE partagé : un **admin** doit installer la nouvelle version (les comptes standard
     ne se mettent pas à jour eux-mêmes) ;
   - postes Windows et Linux : bandeau de mise à jour de l'app ;
   - Android : mise à jour depuis l'appli (bouton « Installer »).
5. **Couper le mot de passe** : onglet « Keycloak » → interrupteur « Connexion par mot de
   passe » → confirmer. Les sessions ouvertes restent ouvertes ; connexion, inscription,
   mot de passe oublié et changement de mot de passe sont refusés ; l'écran de connexion ne
   montre plus que le bouton Keycloak. L'interrupteur se rallume de la même façon.
6. **Secours** (panne de Keycloak) : `PASSWORD_LOGIN_FORCE=1` dans le `.env`, puis
   `docker compose up -d server` : le mot de passe redevient permis quel que soit
   l'interrupteur. Retirer la variable une fois Keycloak revenu.

## Tests

- Serveur : `server/test/http/sso.test.js` et `server/test/unit/sso.test.js`, face au faux
  Keycloak [tools/fake-oidc/fake-oidc.mjs](../tools/fake-oidc/fake-oidc.mjs) démarré dans le
  processus.
- E2E : `e2e/tests/sso.spec.js`, face au même faux Keycloak (service `oidc-e2e` de
  `docker-compose.e2e.yml`, port 9001).
- App de bureau : `web/src-tauri/src/sso_loopback.rs` (retour sur 127.0.0.1, pur std) se
  teste seul : `rustc --edition 2021 --test sso_loopback.rs -o /tmp/t && /tmp/t`.
- À vérifier à la main dans un vrai navigateur système (Windows, TSE, Linux, Android) : la
  page de confirmation, puis le renvoi vers l'app après « Connecter ».
