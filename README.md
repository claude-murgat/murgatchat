# Chat — un clone Slack-like

Copie graphiquement inspirée de Slack avec :

- **Backend** Node.js (Express + Socket.IO) + Prisma + PostgreSQL
- **Web** React + Vite + Tailwind (thème aubergine de Slack)
- **Desktop** Tauri 2 (Windows, Linux en .deb / .rpm / .AppImage) — réutilise le React, ajoute system tray + notifications natives
- **Mobile** React Native via Expo (Android) ; **iOS** passe par la **PWA** (Safari → écran d'accueil)
- **Docker** `docker-compose` pour DB + backend + web
- **Fonctionnalités** : auth JWT, connexion Keycloak (SSO), **inscription sur invitation** (lien + code remis en main propre par un admin — le chat n'envoie **aucun e-mail**, voir [Auth & sécurité](#auth--sécurité)), salons publics/privés, messages directs (+ auto-DM « notes pour soi »), *Ne pas déranger*, **messages planifiés** (créer / modifier / supprimer), réponses inline (citation cliquable), **rendu Markdown** (GFM : gras, code inline + blocs colorés, listes, liens, tables…) — le texte mis en forme collé (réponse de Claude, Word, Google Docs, mail) est traduit en Markdown, listes imbriquées comprises, **pièces jointes chiffrées at-rest** + bodies chiffrés (AES-256-GCM), recherche full-text, notifications temps réel, **notifications système** (toast Windows/macOS via Tauri ou API browser)

```
.
├── docker-compose.yml
├── server/         # API + WebSocket + Prisma
├── web/            # client React (Slack look)
│   └── src-tauri/  # wrapper desktop (Rust + Tauri 2)
└── mobile/         # app Expo (Android ; iOS = PWA)
```

> L'installeur Windows `.exe` et les paquets Linux (`.deb`, `.rpm`, `.AppImage`) ne sont **pas** versionnés dans le dépôt : ils sont buildés par CI et publiés dans les [GitHub Releases](../../releases) au push d'un tag `v*`, avec l'APK Android de l'appli native (mobile = PWA d'abord).

## Démarrage avec Docker

Pré-requis : Docker + Docker Compose.

```bash
docker compose up --build
```

- Web : http://localhost:5173 (et http://&lt;IP-LAN&gt;:5173 depuis le réseau)
- API : http://localhost:4000 (`/health` pour vérifier)
- Postgres exposé sur `localhost:5433` (le `5432` interne du container)

> Le client web fait des appels XHR + WebSocket vers le backend ; comme ces URL sont **bakées dans le bundle à la build**, le compose pointe par défaut sur l'IP LAN `172.16.2.192:4000` (à adapter à ta machine). Pour la changer :
>
> ```bash
> VITE_API_URL=http://10.0.0.42:4000 docker compose up -d --build web
> ```

Au démarrage, le serveur applique les **migrations versionnées** (`prisma migrate deploy`, avec baseline auto d'une base héritée de `db push` — voir [Migrations](#migrations)).

> **⚠️ Mise à jour depuis une version antérieure à ce durcissement** — les conteneurs
> tournent désormais en **non-root** (serveur : user `node` ; web : nginx unprivileged).
> Les volumes prod **existants** (`uploads-data`, `server-meta`) ayant été créés en root,
> chownez-les **une seule fois** avant de déployer, sinon l'écriture des uploads et des
> clés VAPID sera refusée :
>
> ```bash
> docker compose run --rm --user root server chown -R node:node /data
> docker compose up -d --build
> ```
>
> Les nouveaux déploiements (volumes vierges) n'ont rien à faire : la propriété est
> déjà correcte dans l'image.

### Premiers pas

1. Crée le premier compte depuis l'écran de connexion (« Créer le compte admin » : il devient admin). Pour un second compte : menu utilisateur → *Inviter un utilisateur* → le lien et le code s'affichent (rien n'est envoyé par e-mail) ; ouvre le lien, ou « J'ai une invitation — s'inscrire » avec le code, dans une fenêtre privée pour tester en parallèle (invitation valable 7 jours).
2. `+` à côté de *Salons* → créer un salon, inviter des membres.
3. `+` à côté de *Messages directs* → démarrer un DM.
4. Composer :
   - `📎 Fichier` ou Cmd/Ctrl+V → joindre un fichier (jusqu'à 50 Mo)
   - `⏰ Planifier` → choisir date/heure d'envoi
   - *Entrée* envoie, *Shift+Entrée* retour à la ligne
5. Header du salon → `Planifiés (N)` → liste éditable de tes messages programmés.
6. Menu utilisateur (en haut à gauche) → *Activer Ne pas déranger*.

## Démarrage en local (sans Docker)

### Postgres

```bash
docker run --rm -p 5432:5432 \
  -e POSTGRES_USER=chat -e POSTGRES_PASSWORD=chatpass -e POSTGRES_DB=chat \
  postgres:16-alpine
```

### Backend

```bash
cd server
npm install
export DATABASE_URL="postgresql://chat:chatpass@localhost:5432/chat?schema=public"
export JWT_SECRET=dev-secret
export MESSAGE_ENCRYPTION_KEY=$(openssl rand -hex 32)
export UPLOAD_DIR=./uploads
npx prisma db push
npx prisma generate   # Prisma 7 : plus de postinstall, la génération est explicite
npm run dev
```

### Web

```bash
cd web
npm install
VITE_API_URL=http://localhost:4000 npm run dev
```

### Mobile (Expo)

```bash
cd mobile
npm install
npx expo start
```

L'adresse du serveur se saisit **dans l'app** (écran de connexion), pré-remplie avec le serveur de l'entreprise (`extra.API_URL` dans `app.json`, contrôlé dans l'APK par la CI). Pour l'émulateur Android, l'hôte est `http://10.0.2.2:4000` (alias émulateur → machine) ; pour un device physique, l'IP LAN de ta machine. Le code RN reste cross-platform (un simulateur iOS tourne en dev via `expo run:ios`), mais la **distribution iOS passe par la PWA** — pas de build natif iOS (voir le pivot PWA).

### Desktop (Tauri — Windows / macOS / Linux)

**Installeur Windows** : téléchargez-le depuis la section **[Releases](../../releases)** du dépôt (mobile : la PWA, ou l'APK Android de l'appli native attachée à chaque release). Chaque release est buildée automatiquement par CI au push d'un tag `v*` (voir [Releases automatisées](#releases-automatisées-ci)). L'installeur NSIS est signé pour l'**auto-updater** (minisign) mais n'a pas de certificat **Authenticode** → SmartScreen avertit à la première installation. L'adresse du serveur est **pré-remplie** avec celle de l'entreprise (`https://serveur-chat.charlesmurgat.com`) et reste modifiable sur l'écran de connexion.

**Paquets Linux** (x86_64), attachés aux mêmes Releases et mis à jour **dans l'app** comme sous Windows (bannière « Installer ») :

| Distribution | Fichier | Installation |
| --- | --- | --- |
| Debian 12+, Ubuntu 22.04+, Mint 21+ | `Chat_X.Y.Z_amd64.deb` | `sudo apt install ./Chat_X.Y.Z_amd64.deb` |
| Fedora 37+ et autres distributions RPM récentes | `Chat-X.Y.Z-1.x86_64.rpm` | `sudo dnf install ./Chat-X.Y.Z-1.x86_64.rpm` |
| Toute autre distribution (Arch…) | `Chat_X.Y.Z_amd64.AppImage` | `chmod +x Chat_X.Y.Z_amd64.AppImage`, puis le lancer |

- **Mise à jour** : chaque paquet se met à jour par le même format (`latest.json` a une entrée `linux-x86_64-deb`, `-rpm` et `-appimage`). Un `.deb` ou un `.rpm` s'installe pour toute la machine : le système demande le mot de passe administrateur (pkexec). L'AppImage se remplace elle-même, sans mot de passe, si son fichier est modifiable par l'utilisateur.
- **Notifications** : notifications du bureau (D-Bus freedesktop), une par conversation, remplacée à chaque message et retirée une fois lue ; un clic ouvre la conversation.
- **Tray** : sous GNOME (Fedora, Debian), l'icône n'apparaît qu'avec l'extension *AppIndicator* (présente d'office sur Ubuntu). Sans elle, fermer la fenêtre laisse Chat tourner en arrière-plan (les notifications arrivent toujours) : le relancer depuis le menu des applications ramène la fenêtre.
- Construits sur Ubuntu 22.04 : leur glibc (2.35) est le minimum requis.

**Serveur partagé (TSE/RDS)** : un administrateur installe Chat une seule fois en choisissant **« Install for anyone using this computer »**. Les mises à jour se font de même, une seule fois, depuis la bannière d'une session admin ou avec l'installeur ; Chat se ferme alors dans les autres sessions, jusqu'à sa réouverture. Les sessions qui utilisent cette copie commune n'ont ni bannière ni installation à faire. Une session qui tourne encore sur une ancienne copie privée voit une dernière bannière : un clic la rebascule sur la copie commune.

Le scaffold complet est dans [web/src-tauri/](web/src-tauri/). Tauri lance Vite en dev et embarque le `dist/` en release.

**Pré-requis Windows :**
- Rust stable via [rustup.rs](https://rustup.rs/)
- [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) (présent par défaut sur Windows 11, déjà installé via Edge sur Windows 10 récent)
- Microsoft C++ Build Tools (cocher *Desktop development with C++* dans Visual Studio Installer)
- Node 20+

Sur macOS/Linux : Rust + Xcode CLT (macOS) ou paquets webkit2gtk (Linux). Voir [tauri.app/start/prerequisites](https://tauri.app/start/prerequisites/).

**Lancer en dev :**

```bash
cd web
npm install
npm run tauri:dev          # ouvre la fenêtre native, hot-reload via Vite
```

L'app pointe par défaut vers `http://localhost:4000` pour l'API. Lance la stack backend en parallèle (`docker compose up db server`).

**Builder le bundle Windows (local, optionnel) :**

```bash
cd web
npm run tauri:build -- --bundles nsis   # → web/src-tauri/target/release/bundle/nsis/Chat_*.exe
```

En MSVC (toolchain standard, ce que fait la CI), `WebView2Loader.dll` est liée statiquement — rien à embarquer. Les releases officielles sont produites par CI (`windows-latest`, MSVC) ; un build local n'est utile que pour déboguer.

### Releases automatisées (CI)

Le workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) se déclenche au **push d'un tag `v*`** et publie une GitHub Release avec l'**installeur Windows** et les **paquets Linux**, tous signés pour l'auto-updater. La distribution mobile passe d'abord par la **PWA** (« Ajouter à l'écran d'accueil ») ; l'**APK Android** de l'appli native (gelée côté fonctionnalités) est construite en parallèle et attachée avec son manifeste `android.json` ([`android.yml`](.github/workflows/android.yml)), sans pouvoir bloquer l'installeur Windows : l'appli s'en sert pour se mettre à jour elle-même. Pas de build iOS (voir le *pivot PWA* dans [PROGRESS.md](PROGRESS.md)).

Pipeline : `release` (valide le tag et que les **3 fichiers de version == tag**, crée une release *draft*) → **en parallèle** : `test` (réutilise [`tests.yml`](.github/workflows/tests.yml)), `desktop` ([`desktop-build.yml`](.github/workflows/desktop-build.yml) : Windows sur `windows-latest` et Linux sur `ubuntu-22.04` en même temps, chaque installeur **signé** et envoyé avec sa `.sig`) et `android` (APK + `android.json`) → `publish`, qui n'attend que `test` et `desktop` (compose `latest.json` à partir des signatures — une seule écriture, pas de course entre les deux builds —, le relit et vérifie qu'il annonce la version pour Windows et les trois paquets Linux, passe la release en *live* par un simple `PATCH draft=false`, puis vérifie que `/releases/latest` pointe sur elle — jamais sur une pré-release ; relançable sans risque). Si les tests échouent, la release reste un brouillon, invisible des postes. Les caches Rust, npm et Gradle sont écrits depuis `main` (au push et chaque vendredi, par `desktop-installer.yml` et `android.yml`) : un cache écrit par un tag n'est lisible que par ce tag, et chaque release repartait de zéro.

Pour vérifier qu'une branche build sur les deux plateformes sans rien publier (PR Dependabot Tauri, changement dans `web/src-tauri/`) : `gh workflow run desktop-installer.yml --ref <branche>` (option `-f platform=linux` ou `windows` pour n'en construire qu'une) ; les installeurs sont téléchargeables en artefacts du run.

**Versionnage — SemVer strict depuis la 1.0.0.** Le tag doit respecter
`vMAJEUR.MINEUR.CORRECTIF` ; la CI **rejette tout tag mal formé** (`v1.0`, `v2`,
`v01.0.0`…) avant de construire quoi que ce soit — un numéro invalide fausserait
la comparaison de versions de l'auto-updater.

| Incrément | Quand |
|---|---|
| **MAJEUR** | changement cassant : API, format de données, migration non rétro-compatible, prérequis de déploiement |
| **MINEUR** | nouvelle fonctionnalité rétro-compatible |
| **CORRECTIF** | correction de bug sans changement d'API |

**Canal de pré-release.** Un tag **suffixé** (`v1.0.1-rc.1`) publie la release avec
le drapeau `prerelease`. GitHub l'exclut alors de `/releases/latest` — l'endpoint
interrogé par l'auto-updater — donc **aucun poste installé ne la voit**. Cela permet
d'éprouver un build complet (installeur signé **et** `latest.json`) puis de le
promouvoir en décochant « pre-release ». Le suffixe reste sur le **tag seul** : les
fichiers de version gardent un semver propre.

**Couper une release :**
```bash
# 1. bumper la version dans les 3 fichiers : web/package.json,
#    web/src-tauri/tauri.conf.json, web/src-tauri/Cargo.toml
#    (le job `release` échoue si l'un d'eux != tag, suffixe de pré-release exclu).
# 2. merger sur main, puis :
git tag v1.0.0 && git push origin v1.0.0
# …ou, pour valider sans exposer les postes :
git tag v1.0.0-rc.1 && git push origin v1.0.0-rc.1
```
Le build desktop fige le serveur de l'entreprise comme adresse **par défaut** (`VITE_API_URL`, défini dans [`desktop-build.yml`](.github/workflows/desktop-build.yml) et vérifié dans le bundle), modifiable sur l'écran de login.

**Secret requis** (Settings → Secrets and variables → Actions) — l'installeur est signé pour l'auto-updater Tauri (`createUpdaterArtifacts`), donc la clé est nécessaire à **chaque** build desktop :

| Secret | Contenu |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | clé privée minisign de l'updater (à **sauvegarder hors-ligne** — sa perte casse l'auto-update) |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | mot de passe de la clé (vide si générée sans) |

### Bannière de mise à jour (version checker)

Le serveur expose `GET /version` → `{ version, downloadUrl }`, piloté par les variables d'env **`CLIENT_VERSION`** (la version publiée à annoncer) et **`DOWNLOAD_URL`** (lien du bouton desktop ; défaut = page Releases). Chaque client compare sa version embarquée à celle annoncée — **au démarrage, au focus, toutes les 15 min** — et affiche une bannière si une version plus récente existe :

| Plateforme | Action proposée |
| --- | --- |
| Web | **Rafraîchir** (recharge le bundle déjà servi) |
| Desktop (Tauri, Windows et Linux) | **Installer** (l'updater Tauri télécharge le paquet signé, l'installe et relance l'app) |
| Android (appli native) | **Installer** quand l'APK de la release est publiée (`android.json`) : l'appli la télécharge, vérifie son empreinte et ouvre l'installeur d'Android (la première fois, Android demande d'autoriser les installations depuis Chat) ; sinon, bannière d'info |

Sans `CLIENT_VERSION`, le serveur renvoie sa propre version (basse) → aucune bannière (checker inactif). Pour tester : `CLIENT_VERSION=0.5.3 docker compose up -d server`, puis ouvrir un client plus ancien.

**Comportements desktop :**

- **System tray** — icône aubergine `#` ; clic gauche bascule afficher/masquer la fenêtre, clic droit ouvre un menu *Afficher / Masquer / Quitter*.
- **Fermer ≠ quitter** — la croix de la fenêtre la masque dans la tray, l'app continue de tourner et de recevoir les messages.
- **Notifications natives** — quand un message arrive alors que la fenêtre n'a pas le focus, un toast Windows apparaît (sous Linux, une notification du bureau par D-Bus) ; un clic ouvre la conversation. En navigateur classique (sans Tauri), [web/src/desktop.js](web/src/desktop.js) bascule sur l'API `Notification` du navigateur.
- **Pas de double notification avec le téléphone** — tant que l'appli desktop est ouverte (même réduite dans la tray), le serveur n'envoie aucun push au téléphone (APK ou PWA) : c'est le desktop qui notifie. Appli quittée (menu *Quitter*) ou PC éteint / en veille : le téléphone reçoit de nouveau les pushs (une veille est détectée en ~45 s au plus). Un onglet web ouvert sur un poste ne retient rien.
- **Permission notification** — demandée au premier login. Si elle est refusée, seul le toast in-app reste.

**Auto-start au boot Windows :** placer un raccourci vers `Chat.exe` dans `shell:startup` (Win+R → `shell:startup`). Pour une intégration plus propre via le registre, on pourrait ajouter le plugin [tauri-plugin-autostart](https://v2.tauri.app/plugin/autostart/) — pas activé pour l'instant.

Icônes : sources dans [web/src-tauri/icons/](web/src-tauri/icons/) ; pour les régénérer depuis un PNG source, `npm run tauri icon path/to/source.png`.

## Architecture en bref

```
                    +----------------+
   web (React) <--> |   server :4000 |  <--> Postgres (db-data)
                    | Express +      |   \-- uploads (uploads-data)
   mobile (RN) <--> | Socket.IO +    |
                    | Prisma         |
                    +----------------+
```

### Real-time
Socket.IO. Le client rejoint `user:<id>` (notifs perso) et `channel:<id>` (messages). Le serveur émet :
- `message:new` → tous les sockets dans `channel:<id>`
- `notification` → `user:<id>` des destinataires hors-salon **non DnD**
- `channel:created` → `user:<id>` de chaque nouveau membre, qui est aussi auto-abonné (`socketsJoin`) au nouveau channel sans refresh.

### Messages planifiés
Un message avec `scheduledAt > now` est créé `delivered=false`. Un dispatcher tourne toutes les 10 s ([server/src/index.js](server/src/index.js)) :
- requête `WHERE delivered=false AND scheduledAt <= now()`
- pour chaque message dû : `UPDATE delivered=true, createdAt=scheduledAt` puis émission `message:new`.

> Le `createdAt` est réécrit avec `scheduledAt` à la livraison, pour que l'heure affichée dans le fil soit celle prévue par l'auteur — pas celle où le message a été mis en file d'attente.

L'auteur peut lister / modifier / supprimer ses planifications :
- `GET /channels/:id/scheduled`
- `PATCH /channels/scheduled/:id` (body, scheduledAt)
- `DELETE /channels/scheduled/:id`

### Ne pas déranger
`User.dndUntil` (timestamp). Le serveur ignore `notification` pour les destinataires en DnD ; les messages restent stockés et visibles à l'ouverture du salon.

### Chiffrement des messages
**Décision : chiffrement at-rest, pas E2E.**

- AES-256-GCM, clé symétrique côté serveur ([server/src/crypto.js](server/src/crypto.js)).
- Clé via `MESSAGE_ENCRYPTION_KEY` (64 hex). Si absente, dérive une clé dev d'un mot de passe constant et logue un warning — **inacceptable en prod**.
- Format stocké : `enc1:<base64(iv(12) || tag(16) || ciphertext)>`.
- Décryptage transparent dans `serializeMessage`/`serializeScheduled` ; les anciens bodies plaintext restent lisibles (fallback).
- Couvre : messages, dernier message de canal, liste planifiée. **Ne couvre pas** : nom du salon, displayName des utilisateurs, contenu des pièces jointes (voir ci-dessous).

E2E (le serveur ne peut pas lire) a été écarté pour cette itération car incompatible avec :
- messages planifiés côté serveur (le serveur devrait pré-chiffrer pour chaque destinataire),
- recherche full-text future,
- prévisualisation de notifications avec le contenu.
À reprendre quand on aura clarifié quels canaux veulent quelle garantie (ex. : E2E uniquement pour les DM, planification désactivée dans ce cas).

### Pièces jointes
- Upload `multipart/form-data` via `POST /uploads` (multer, **50 Mo max** par fichier, configurable via `MAX_UPLOAD_MB`).
- Stockage disque dans `UPLOAD_DIR` (volume Docker `uploads-data` monté sur `/data/uploads`).
- Téléchargement / aperçu `GET /uploads/:id?token=<jwt>` — auth + check d'appartenance au salon du message lié (ou être l'uploader si pas encore attaché). `?download=1` force le téléchargement (`Content-Disposition: attachment`) au lieu de l'inline.
- UI Composer : bouton `📎 Fichier`, picker multi-sélection, **collage Cmd/Ctrl+V** (capture d'écran ou n'importe quel fichier dans le presse-papier).
- Rendu : miniature pour les images (`image/*`), bornée à la largeur du message ; carte pour les autres types (icône teintée selon le format, nom tronqué, extension + taille), pleine largeur sur mobile. Chacune porte un bouton rond **Télécharger** posé en overlay sur la miniature ou dans la carte, toujours visible, qui télécharge sans ouvrir l'aperçu (#366, #375). **Clic → modale de preview** (image / vidéo / audio / PDF) avec bouton Télécharger. Sur mobile (Android), image+vidéo en in-app ; PDF et autres types sont téléchargés puis ouverts/partagés via l'OS (`expo-file-system` + `expo-sharing`).
- Encodage des noms : multer décode en latin1 par défaut → reconverti côté serveur en UTF-8 pour préserver accents/apostrophes.

**Chiffrement at rest : oui.** Les blobs sont chiffrés en **AES-256-GCM** (`cryptoFile.js`, même clé que les bodies de messages) au format `[version][iv][ciphertext][tag]`, et déchiffrés à la volée au download (`Attachment.encrypted=true`). Les blobs antérieurs au rollout du chiffrement restent servis en clair (`encrypted=false`).

### Schéma de données
Tables (Prisma) :
- `User` (id, email, username, displayName, passwordHash, avatarColor, status, dndUntil)
- `Channel` (id, name?, isDirect, isPrivate, description?)
- `Membership` (userId, channelId, joinedAt, lastReadAt, role `admin`/`member`) — unique sur la paire
- `Message` (id, channelId, authorId, body **(chiffré)**, createdAt, scheduledAt?, delivered) — indices `(channelId,createdAt)` et `(scheduledAt,delivered)`
- `Attachment` (id, messageId?, uploadedBy?, filename, mimeType, size, storagePath, createdAt) — indices `(messageId)` et `(uploadedBy)`

### Migrations
**Migrations versionnées Prisma** (`server/prisma/migrations/`), appliquées au démarrage par [`server/scripts/db-migrate.js`](server/scripts/db-migrate.js) (lancé par le `Dockerfile` avant le serveur) :

- **Base héritée de l'ancien `db push`** (schéma déjà là, pas d'historique de migrations) → le script la **baseline** automatiquement (marque la migration initiale `0_init` comme déjà appliquée), puis `prisma migrate deploy` n'a rien à recréer — **aucun risque de perte de données**. No-op sur une base fraîche (deploy crée tout) ou déjà sous migrations.
- **Faire évoluer le schéma** : modifier `prisma/schema.prisma`, générer la migration contre une base jetable, committer le dossier généré ; le prochain déploiement l'applique :
  ```bash
  cd server && npx prisma migrate dev --name <description>   # crée prisma/migrations/<ts>_<description>/
  ```
- En **dev local / tests**, la base jetable reste synchronisée par `prisma db push` (rapide, éphémère — voir `server/test/globalSetup.js`).
- **Où vit l'URL de connexion** : depuis Prisma 7 elle n'est plus dans `schema.prisma`, mais dans [`server/prisma.config.ts`](server/prisma.config.ts) pour la CLI et dans l'adaptateur `@prisma/adapter-pg` pour l'exécution ([`server/src/db.ts`](server/src/db.ts)). Les deux lisent la même variable `DATABASE_URL` ; la config recharge `server/.env` s'il existe, une variable déjà présente dans l'environnement restant prioritaire.

## Variables d'environnement (server)

| nom                        | défaut                  | rôle                                              |
|----------------------------|-------------------------|---------------------------------------------------|
| `DATABASE_URL`             | (requis)                | URL Postgres                                      |
| `JWT_SECRET`               | `dev-secret`            | secret des tokens                                 |
| `MESSAGE_ENCRYPTION_KEY`   | (dérivée dev + warning) | 64 hex (32 octets) pour AES-256-GCM               |
| `UPLOAD_DIR`               | `/data/uploads`         | répertoire de stockage des PJ                     |
| `PORT`                     | `4000`                  | port HTTP                                         |
| `CORS_ORIGIN`              | `*`                     | origine CORS autorisée                            |
| `APP_URL`                  | `http://localhost:5173` | adresse du web app (liens d'invitation `?invite=<code>`, affichés à l'admin, jamais envoyés par e-mail) ; seule origine web acceptée en retour de connexion Keycloak |
| `KEYCLOAK_URL`             | (vide = SSO coupé)      | Keycloak vu par le navigateur, ex. `https://auth.charlesmurgat.com` |
| `KEYCLOAK_REALM`           | (vide = SSO coupé)      | realm (`charlesmurgat`)                           |
| `KEYCLOAK_CLIENT_ID`       | (vide = SSO coupé)      | client confidentiel du chat (`murgatchat`)        |
| `KEYCLOAK_CLIENT_SECRET`   | (vide = SSO coupé)      | secret du client (onglet *Credentials*)           |
| `KEYCLOAK_REDIRECT_URI`    | (vide = SSO coupé)      | `https://<api>/auth/sso/callback`, seule adresse de retour enregistrée chez Keycloak |
| `KEYCLOAK_INTERNAL_URL`    | `KEYCLOAK_URL`          | Keycloak vu par le serveur (jetons, clés, annuaire), s'il diffère |
| `KEYCLOAK_ADMIN_ROLES`     | `admin-apps murgatchat:admin` | rôles qui font un admin du chat (realm, ou `client:rôle`) |
| `KEYCLOAK_TRUST_UNVERIFIED_EMAIL` | (vide)           | `1` = adresses non vérifiées acceptées (déconseillé) |
| `SSO_RETURN_ORIGINS`       | (vide)                  | autres origines du web app, séparées par des virgules |
| `PASSWORD_LOGIN_FORCE`     | (vide)                  | secours : `1` = connexion par mot de passe toujours permise (panne de Keycloak) |
| `RELAIS_TOKEN`             | (vide = route coupée)   | secret du relais de la plateforme de déploiement, propre à `POST /relais/message` (distinct de `SUPPORT_NOTIFY_TOKEN`) |
| `RELAIS_APPS_DOMAIN`       | (vide = aucun lien)     | domaine des petites apps (`apps.charlesmurgat.com`) : seul lien admis, vers l'app qui écrit |
| `MCP_TOKEN`                | (vide = route coupée)   | jeton d'accès du connecteur MCP de Claude (`POST /mcp`, en-tête `Authorization: Bearer`) |
| `MCP_ACCOUNT_EMAIL`        | (vide = route coupée)   | adresse du compte propriétaire au nom duquel le connecteur MCP agit (accès limité à ce compte) |

Génère une clé prod avec : `openssl rand -hex 32`.

Aucune variable d'envoi d'e-mail : le chat n'envoie aucun e-mail (voir
[Auth & sécurité](#auth--sécurité)). Celles d'un ancien `.env` (serveur SMTP, expéditeur)
sont ignorées et peuvent être retirées.

La connexion Keycloak ne s'active qu'avec les cinq variables `KEYCLOAK_URL`, `KEYCLOAK_REALM`,
`KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET` et `KEYCLOAK_REDIRECT_URI` ; fiche pour
l'administrateur Keycloak, valeurs de prod et déroulé de la bascule dans
[docs/keycloak.md](docs/keycloak.md).

## Endpoints HTTP

| Méthode | Route                              | Description                                  |
|---------|------------------------------------|----------------------------------------------|
| GET     | `/health`                          | liveness                                     |
| POST    | `/auth/register`                   | inscription                                  |
| POST    | `/auth/login`                      | connexion                                    |
| GET     | `/auth/me`                         | utilisateur courant                          |
| POST    | `/auth/invitations`                | `{ email }` → `{ invitation, token, link }` (admin) : invitation valable 7 jours, **jamais envoyée par e-mail** — l'admin remet le lien ou le code ; `403 password_login_disabled` une fois le mot de passe coupé |
| GET     | `/auth/invitations`                | invitations et leur état (admin)             |
| GET     | `/auth/invitations/:token`         | validité d'un code + adresse invitée, pour préremplir l'inscription (public) |
| POST · GET · POST | `/auth/forgot-password` · `/auth/password-reset/:token` · `/auth/reset-password` | **supprimées** (« Mot de passe oublié ») : `410 { error: "« Mot de passe oublié » n'existe plus : connectez-vous avec Keycloak ou contactez l'administrateur du chat.", code: "password_reset_removed" }`, gardées pour que les anciens clients affichent une erreur lisible (ils montrent `error` tel quel) |
| GET     | `/auth/sso/config`                 | `{ enabled, passwordLogin }` : ce qu'affiche l'écran de connexion (public) |
| POST    | `/auth/sso/start`                  | `{ returnTo, client, link? }` → `{ url, loginId, secret }` : démarre une connexion Keycloak (public) ; `link: true` (« Relier mon compte Keycloak ») exige le jeton de la session, et la connexion ne peut mener qu'à ce compte (sinon `sso_error=email_mismatch` ou `conflict`) |
| GET     | `/auth/sso/callback`               | retour du navigateur depuis Keycloak, renvoie vers `returnTo` avec `sso_login` + `sso_code` (ou `sso_error`) ; app de bureau et APK : page « Connecter l'application … ? » d'abord ; web : connexion déjà terminée ou expirée → `sso_error=expired` |
| POST    | `/auth/sso/confirm`                | formulaire de cette page : « Connecter » → renvoi vers l'app avec le code, « Annuler » → `sso_error=cancelled` |
| POST    | `/auth/sso/exchange`               | `{ loginId, code, secret }` → `{ token, user }` (public, usage unique) ; seule étape qui compte la connexion (`lastLoginAt`, `lastLoginMethod`) |
| GET     | `/auth/sso/directory?refresh=1`    | chaque compte du chat face à l'annuaire Keycloak (admin) |
| PUT     | `/auth/sso/settings`               | `{ passwordLogin }` : couper / rétablir la connexion par mot de passe (admin) |
| POST    | `/auth/dnd`                        | `{ minutes }` (0 = désactive DnD)            |
| GET     | `/auth/users?q=&page=`             | lister les utilisateurs (admin)              |
| PATCH   | `/auth/users/:id`                  | `{ isAdmin?, status? }` — rôle (propriétaire) ou désactivation (admin ; sessions ouvertes coupées aussitôt) |
| DELETE  | `/auth/users/:id`                  | suppression définitive d'un compte **déjà désactivé** (admin ; propriétaire pour un admin) — voir `server/src/userPurge.ts` |
| GET     | `/users?q=`                        | recherche d'utilisateurs (comptes actifs, sans le bot) |
| GET     | `/channels`                        | mes conversations                            |
| POST    | `/channels`                        | créer un salon (`{ name, description?, isPrivate?, memberIds? }` ; `409 reserved_name` sous le nom du salon du pipeline) |
| GET     | `/channels/public?q=`              | salons publics dont je ne suis pas membre (« Parcourir les salons ») |
| POST    | `/channels/dm`                     | ouvrir ou retrouver un DM (`userIds` à plusieurs : salon privé, pour les clients antérieurs à la 1.6.0) |
| PATCH   | `/channels/:id`                    | renommer / décrire (tout membre ; `409 reserved_name` vers ou depuis le nom du salon du pipeline) ; visibilité (admin du salon ou admin) |
| DELETE  | `/channels/:id`                    | supprimer un salon et son contenu (admin du salon ou admin) |
| POST    | `/channels/:id/members`            | ajouter des personnes (tout membre)          |
| PATCH   | `/channels/:id/members/:userId`    | `{ role: "admin" \| "member" }` : nommer ou retirer un admin du salon (admin du salon ou admin ; `409 last_admin` pour le dernier actif, `403 target_disabled` pour un compte désactivé, `403 no_roles` hors salon géré) |
| DELETE  | `/channels/:id/members/:userId`    | retirer quelqu'un (tout membre ; un admin du salon : admin du salon ou admin) |
| POST    | `/channels/:id/join` · `/leave`    | rejoindre un salon public · quitter un salon |
| POST    | `/channels/:id/hide`               | masquer une conversation directe (revient au prochain message) |
| GET     | `/channels/:id/messages`           | messages d'un salon                          |
| GET     | `/channels/:id/scheduled`          | mes messages planifiés dans le salon         |
| PATCH   | `/channels/scheduled/:id`          | modifier un planifié (body, scheduledAt)     |
| DELETE  | `/channels/scheduled/:id`          | annuler une planification                    |
| POST    | `/uploads`                         | upload multipart (champ `file`, ≤ 50 Mo)     |
| GET     | `/uploads/:id?token=<jwt>`         | aperçu (inline) d'une PJ ; `&download=1` force le téléchargement |
| POST    | `/bug-reports`                     | signaler un bug (`{ message, logs?, diagnostics?, appVersion?, platform? }`) |
| GET     | `/bug-reports?status=&page=`       | lister les rapports (admin)                  |
| PATCH   | `/bug-reports/:id`                 | changer le statut `open`/`closed` (admin)    |
| DELETE  | `/bug-reports/:id`                 | supprimer un rapport (admin)                 |
| GET     | `/gifs/search?q=&pos=`             | recherche/tendances GIF (proxy GIPHY, clé serveur) |
| POST    | `/gifs/import`                     | ré-héberge le GIF choisi (`{ url }`) comme PJ chiffrée |
| POST    | `/relais/message`                  | message privé d'une petite app (`Bearer RELAIS_TOKEN`, voir ci-dessous) |
| POST    | `/mcp`                             | serveur MCP distant du connecteur Claude (`Bearer MCP_TOKEN`, voir ci-dessous) |

### Messages privés des petites apps (relais de la plateforme)

Les petites apps de la plateforme de déploiement (dépôt Murgat-Ingenierie/deployer) qu'un
administrateur de la plateforme a listées peuvent prévenir quelqu'un dans le chat, par
exemple « Facture Dupont, 1 240 €, à valider » avec le lien de la facture. Elles ne
joignent jamais le chat elles-mêmes : seul le relais de la plateforme
(`plateforme/relais-chat`) appelle la route, avec `RELAIS_TOKEN`. Il reconnaît l'app,
vérifie le message et plafonne les envois ; le chat revérifie tout.

```
POST /relais/message
Authorization: Bearer <RELAIS_TOKEN>
{"app": "factures", "email": "prenom.nom@charlesmurgat.com", "texte": "…", "lien": "https://factures.apps.charlesmurgat.com/…"}
```

- **Destinataire** : le compte actif qui a exactement cette adresse (en minuscules), pro
  ou perso ; jamais un compte technique. Sinon `404 unknown_recipient`.
- **Expéditeur** : le compte technique de l'app, créé au premier message (`app-factures`,
  affiché « factures », adresse `factures@apps.murgatchat.local`). Il ne se connecte
  jamais, n'est ni dans « Général », ni dans l'annuaire, ni dans le panneau d'admin, et ne
  se supprime pas (`403 bot_protected`). Il écrit en conversation directe, une par app et
  par personne, rouverte si la personne l'avait masquée.
- **Lecture seule** : cette conversation (`Channel.kind = "app"`) se lit, mais on n'y
  écrit pas. L'app ne lit pas ce qu'on y mettrait, et un « ok, validé » ou un 👍 ne
  validerait rien. Le serveur refuse donc message, réponse et réaction (`read_only`), et
  toute conversation ordinaire avec le compte de l'app (`POST /channels/dm` :
  `400 invalid_target`). Le web et le mobile remplacent la saisie par un bandeau : pour
  agir, ouvrir le lien du message. On peut la masquer, et transférer un message ailleurs.
- **Texte** : 1 à 500 caractères, sans caractère invisible ni adresse web ; affiché tel
  quel (les caractères de mise en forme Markdown sont échappés). **Lien** facultatif,
  seulement vers l'app qui écrit (`https://<app>.<RELAIS_APPS_DOMAIN>/…`, sans
  identifiants ni port, pas vers `/oauth2/`), ajouté sur sa propre ligne. Aucune pièce
  jointe : la personne ouvre la facture dans l'app, derrière Keycloak.
- **Réponses** : `200 { ok: true }` ; `400 invalid_payload` ; `401` mauvais secret ;
  `404 unknown_recipient` ; `503 relais_disabled` sans `RELAIS_TOKEN`.

### Connecteur MCP de Claude (mode vocal)

Serveur MCP distant (`POST /mcp`, transport *Streamable HTTP*, JSON-RPC 2.0 sans état)
à ajouter dans Claude comme connecteur personnalisé : depuis le mode vocal, écouter
ses messages non lus et y répondre à la voix. Quatre outils, aux noms explicites :
`lister_non_lus`, `lire_conversation`, `envoyer_message`, `marquer_comme_lu`.

```
POST /mcp
Authorization: Bearer <MCP_TOKEN>
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"lister_non_lus","arguments":{}}}
```

- **Authentification** : jeton d'accès `MCP_TOKEN` porté en en-tête `Authorization:
  Bearer`, et unique compte propriétaire `MCP_ACCOUNT_EMAIL` au nom duquel le connecteur
  agit — l'accès est limité à ce seul compte. Les deux vides → `503 mcp_disabled` ;
  mauvais jeton → `401`.
- **Réponses** : courtes, en texte simple, faciles à lire à voix haute.
- **Destinataire ambigu** : les conversations possibles sont renvoyées (nom + id), jamais
  deviné.
- **Anti-doublon** : `envoyer_message` accepte une `cle_idempotence` ; un envoi relancé
  avec la même clé ne réécrit rien. Sa description impose à Claude de relire le message et
  d'obtenir la confirmation de l'utilisateur avant l'envoi.
- **Messages vocaux** : l'app ne stocke pas encore de transcription ; un vocal (pièce
  jointe `audio/*`) est clairement signalé « message vocal (transcription indisponible) »,
  jamais passé sous silence.

### Sélecteur de GIF (GIPHY)

Bouton **GIF** dans le Composer (web/PWA/desktop + mobile) → recherche/tendances, clic = envoi. La clé `GIPHY_API_KEY` vit **uniquement côté serveur** (proxy `/gifs/search`, jamais dans le bundle client) ; le filtre de contenu est réglable via `GIF_RATING`. Le GIF choisi est **ré-hébergé chiffré** : le serveur le télécharge (URL restreinte aux hôtes `*.giphy.com`, anti-SSRF) et le stocke comme pièce jointe `image/gif` — donc chiffré at rest, rendu inline + modale de preview, et les destinataires ne touchent jamais le CDN GIPHY. Sans clé, la recherche est désactivée proprement (« non configuré »). Sur mobile, `expo-image` anime les GIF (Android).

### Remontée de bug & logs de diagnostic

Le menu utilisateur expose **« 🐞 Signaler un bug »** sur toutes les plateformes
(web, PWA, desktop, mobile). Le client tient un **buffer de logs en mémoire**
(`logbuffer.js` : ~300 lignes ; `console.warn/error`, erreurs globales et
breadcrumbs socket/API — **jamais de contenu de message**) ; l'utilisateur peut le
copier, le télécharger (`.txt`, web) ou le joindre au rapport. Les rapports sont
**stockés en base** (`BugReport`) — pas d'e-mail — et consultés par les admins dans
**Administration → Rapports de bug** (filtre ouverts/tous, marquer résolu, supprimer).

#### Conversation de support in-app (Claude raffine le ticket)

Optionnel. Si `ANTHROPIC_API_KEY` est configuré, « Signaler un bug » lance une
**conversation avec Claude côté serveur** (`server/src/anthropic.js`,
`server/src/routes/support.js`, modèle `SupportConversation`) : Claude pose quelques
questions de clarification puis, une fois la demande précise, **finalise et trie** le
ticket via un outil `submit_ticket` (titre, corps structuré, **sévérité** et
**domaine**). La finalisation crée le `BugReport` (avec la description raffinée) et
l'issue GitHub **déjà classée** — c.-à-d. l'entrée du pipeline ci-dessous. La clé API
n'est **jamais** exposée au client. Clé absente ⇒ le bouton retombe automatiquement
sur l'**envoi direct** d'un signalement brut (comportement historique).

#### Pipeline automatisé signalement → issue → PR (Claude)

Optionnel. Si `GITHUB_BUG_TOKEN` est configuré, le ticket finalisé est **miroité**
vers une **issue GitHub déjà triée** — best-effort, sans jamais bloquer la
soumission (cf. `server/src/github.js`). Le classement étant fait par le Claude in-app
au moment de la création, l'issue naît **sans aucun label** ; le **domaine** et la
**sévérité** sont écrits **dans le corps** de l'issue (et non en labels). On ne pose
**aucun** label à la création parce que GitHub émet un événement `labeled` par label
et chacun démarre (puis « skip ») un run `claude-fix` inutile. Le **gate humain est
donc implicite** : une issue ouverte **sans** `claude:fix` est en attente de
validation. **Il n'y a plus de workflow de triage.** Le lien de l'issue est stocké
sur le rapport et affiché dans le panneau admin. Cette issue alimente ensuite les
workflows GitHub Actions (`.github/workflows/`) :

1. **Validation humaine** — un développeur de l'équipe relit le rapport déjà classé et,
   pour autoriser le correctif automatique, pose lui-même le tag **`claude:fix`**. C'est
   le gate de validation du pipeline.
2. **`claude-fix.yml`** (**runner LOCAL**) — déclenché par `claude:fix`, Claude
   implémente un correctif sur une branche et ouvre une **PR** (`Fixes #N`) laissée en
   **attente de revue**. Ce workflow tourne sur un **runner self-hosted** étiqueté
   `[self-hosted, murgatchat]` (cf. setup ci-dessous) — sur ta machine de dev, ce qui
   lui permet de joindre le chat sur `localhost`. Avant de pousser, Claude rejoue toute
   la suite e2e (`.github/scripts/e2e-local.sh`). La PR ouverte, le job **attend le
   verdict de `tests.yml`** ; si la CI est rouge, Claude est relancé sur les logs, deux
   fois au plus, sur la même branche. Une fois le verdict connu, une étape appelle
   `POST /support/notify` du serveur, qui **poste un message dans le salon d'équipe**
   (défaut `support-dev`) pour notifier directement dans MurgaChat — le message signale
   une CI encore rouge ou sans verdict.
3. **Revue** — un humain relit la PR et décide du merge. Pour une seconde paire d'yeux,
   `claude.yml` permet d'itérer avec Claude en commentant **`@claude`** sur la PR.

Mise en service (une fois, **en tant que propriétaire du dépôt** — droits admin requis
pour les secrets) :

- **PAT GitHub** (`GH_BOT_TOKEN`) : un *personal access token* d'un compte ayant
  l'écriture sur le dépôt. Fine-grained avec, sur ce dépôt, *Contents*, *Issues* et
  *Pull requests* en **Read & write** (ou un PAT classique scope `repo`). Le PAT agit
  comme un utilisateur réel : c'est lui qui fait que le label `claude:fix` déclenche
  `claude-fix.yml` et que la PR déclenche la CI `tests.yml` (le token `github-actions`
  par défaut ne le ferait pas). **Aucune App GitHub à installer.**
- **Secrets repo** (Settings → Secrets and variables → Actions) :
  `CLAUDE_CODE_OAUTH_TOKEN` (accès modèle, généré par `claude setup-token`),
  `GH_BOT_TOKEN` (le PAT ci-dessus) et `SUPPORT_NOTIFY_TOKEN` (le **même** secret que
  côté serveur, pour la notif chat — voir ci-dessous). Optionnel : variable
  `CHAT_NOTIFY_URL` (défaut `http://localhost:4000`, joignable car le fix tourne en local).
- **Variables serveur** (`.env`, voir `.env.example`) : `GITHUB_BUG_TOKEN` (peut être
  le même PAT ; *Issues: write* suffit pour le pont), `GITHUB_REPO_OWNER`,
  `GITHUB_REPO_NAME`. Token vide ⇒ pont désactivé (comportement historique).
  `ANTHROPIC_API_KEY` (+ `SUPPORT_MODEL`, défaut `claude-opus-4-8`) pour la
  conversation de support ; clé vide ⇒ envoi direct (chat désactivé). En
  alternative, `SUPPORT_RELAY_URL` (URL du service `claude-helper`, secret
  `CLAUDE_HELPER_TOKEN`) relaie le tour à la VM qui l'exécute via le SDK sur
  l'abonnement Claude ; il prime sur la clé API. Quota partagé avec l'expert.
  `SUPPORT_NOTIFY_TOKEN` (+ `SUPPORT_NOTIFY_CHANNEL`, défaut `support-dev`) pour la
  notification in-app ; vide ⇒ endpoints `/support/notify`, `/support/disk-alert` et
  `/support/deploy` désactivés. Le deuxième reçoit les alertes de disque presque plein du
  serveur TSE (script [`ops/alerte-disque.ps1`](ops/README.md)) ; le troisième celles de la
  plateforme de déploiement des petites apps (première mise en ligne d'une app, échec avec sa
  raison exacte, publication automatique arrêtée puis repartie),
  envoyées par son serveur (dépôt Murgat-Ingenierie/deployer).
  `CLAUDE_HELPER_URL` + `CLAUDE_HELPER_TOKEN` + `CLAUDE_CALLBACK_TOKEN` pour
  les experts Claude de la section CLAUDE (pont vers le service
  [`claude-helper/`](claude-helper/) sur sa VM) ; l'un vide ⇒ section inerte.
  `CLAUDE_EXPERTS` (défaut `supervision`) liste les experts ouverts : `supervision`
  (appli SUPERVISION) et/ou `management` (Murgat Management, refonte sur .203) —
  chacun a son workspace sur la VM (`WORKSPACE_<CLÉ>` côté helper).
- **Runner local** (pour `claude-fix.yml`) : enregistre un *self-hosted runner* sur ta
  machine de dev (Settings → Actions → Runners → New self-hosted runner) avec le label
  **`murgatchat`** (en plus du `self-hosted` implicite). La machine doit avoir `git`,
  Node/Bun, `gh`, `jq`, `curl`, **`unzip`** (requis par `setup-bun` dans
  `claude-code-action`, sinon `bun: command not found` / exit 127), Docker + docker
  compose, et un accès au chat sur `http://localhost:4000` (l'app via `docker compose
  up`). ⚠️ Un runner self-hosted exécute du code — il n'agit qu'après
  le gate humain `claude:fix`, garde-le sur une machine de confiance.
- **Label** à créer : `claude:fix` (le domaine et la sévérité ne sont pas des labels —
  ils figurent dans le corps de l'issue ; aucun label n'est posé à la création, le gate
  est implicite ; `wontfix`/`duplicate`/`bug` existent déjà). Ex. :
  `gh label create "claude:fix" -c "#0e8a16" -d "Autorise le développement par Claude"`.

## Événements Socket.IO

Côté client → serveur : `channel:join`, `channel:read` (`{ channelId, messageId? }` : avec `messageId`, le message le plus récent affiché à l'écran — non-lus et accusés de lecture avancent jusqu'à lui, sans reculer ; sans, tout est lu, sans accusé de lecture), `channel:unread`, `typing`, `message:send` (`{ channelId, body?, attachmentIds?, scheduledAt?, parentId? }`).
Côté serveur → client : `message:new`, `message:system` (message de service, `kind: "system"` — évènement à part, qu'un client antérieur à la 1.6.0 ignore), `message:updated`, `message:deleted`, `message:hidden`, `reaction:update`, `channel:created` (`addedBy` quand quelqu'un vous ajoute), `channel:updated`, `channel:removed` (`reason` `left`/`removed`/`deleted`, `by`, `channelName`), `channel:hidden`, `channel:members` (`{ channelId, members, adminIds }`), `channel:read` (vers ses autres appareils, une fois la conversation lue jusqu'en bas), `channel:seen` (accusé de lecture `{ channelId, userId, seenAt, joinedAt }`, aux membres du salon), `channel:unread`, `notification`, `presence:state`, `presence:update`, `typing:update`, `claude:progress`, `session:revoked`, `user:deleted`.

### Salons et conversations directes

Comme dans Slack, la barre latérale range les **salons** (publics ou privés) et les
**messages directs** (conversations à deux) ; un « + » à côté de
chaque section crée un salon (nom → visibilité → personnes) ou un nouveau message.
« Mes notes », la conversation avec soi-même, est épinglée au-dessus des sections :
chaque compte a la sienne d'office dès son inscription (les comptes plus anciens la
reçoivent au démarrage du serveur), sans avoir à l'ouvrir d'abord.
Un « groupe de discussion » est un **salon privé** (depuis la 1.6.0) : choisir plusieurs
personnes dans « Nouveau message » en crée un, et la migration
`20261029000000_private_salons` a converti les anciens DM de groupe. Comme les
gestionnaires de canal de Slack, chaque salon a ses **admins du salon** : son créateur,
puis ceux qu'un admin du salon nomme (« ⓘ Détails » → « Membres »). Rien à voir avec
les **admins du chat** (rôle global donné par le propriétaire dans le panneau
Administration), qui gardent la main sur tous les salons. Règles (serveur,
`server/src/routes/channels.ts`, seul juge ; le client les reflète dans
`web/src/channelRules.ts`) :

- **tout membre** d'un salon ajoute des personnes, retire un simple membre, renomme,
  décrit et quitte ; les personnes ajoutées (simples membres) voient tout l'historique ;
- **un admin du salon ou un admin du chat** change sa visibilité, le supprime, nomme ou
  retire les admins du salon (`PATCH /channels/:id/members/:userId`), et peut seul en
  exclure un admin du salon ; un admin du chat renomme ou supprime un salon public, et y
  nomme des admins, sans en être membre (il doit en être membre pour changer sa
  visibilité ou en retirer quelqu'un) ;
- un salon garde **toujours au moins un admin du salon actif** tant qu'il y reste un
  membre actif : le dernier ne peut pas se retirer le rôle (`409 last_admin`) ; s'il
  quitte le salon, en est retiré, ou que son compte est désactivé ou supprimé, le **plus
  ancien membre actif** prend le relais (jamais le bot ni un compte désactivé) ; qui
  rejoint un salon public resté sans admin actif en devient l'admin ;
- un **compte désactivé n'est plus admin de rien** (1.6.2) : il garde son rôle, qu'il
  retrouve s'il est réactivé, mais il sort d'`adminIds`, ne compte pas comme dernier
  admin, se retire comme un simple membre et ne peut pas être nommé
  (`403 target_disabled`) ; réactivé dans un salon resté sans admin actif, il le reprend ;
- pas d'admins du salon dans les conversations directes, les conversations d'expert,
  « Général » ni le salon du pipeline (`adminIds` toujours vide, `403 no_roles`) ;
  « Général » ne se modifie que par un admin du chat et ne se quitte ni ne se supprime ;
- le salon du pipeline se reconnaît à son nom (`SUPPORT_NOTIFY_CHANNEL`, `support-dev` par
  défaut), qui lui est **réservé** (`409 reserved_name`) : aucun salon ne le prend, à la
  création comme au renommage — il y perdrait ses admins du salon et le pipeline pourrait
  l'adopter —, et le salon du pipeline n'en change pas ;
- un **salon privé n'existe que pour ses membres**, admins du chat compris (404 sinon) ;
  le dernier membre qui le quitte le supprime ;
- une conversation directe ne se quitte pas : elle se **masque** jusqu'au prochain message ;
- chaque changement laisse un **message de service**, lu après le nom de son auteur
  (« Charles a ajouté Bob au salon », « Charles a nommé Bob admin du salon », « Charles a
  retiré le rôle d'admin à Bob », « Charles n'est plus admin du salon ») ; une promotion
  automatique est signée par le promu (« Bob est maintenant admin du salon ») ; jamais
  notifié, jamais non lu, ni cherchable ni modifiable.

Le rôle est stocké par adhésion (`Membership.role` : `"admin"` | `"member"`, migration
`20261029150000_salon_admins`). Chaque salon sérialisé (`GET /channels`,
`GET /channels/public`, `channel:created`, `channel:updated`, réponses des routes) porte
`adminIds`, les ids de ses admins du salon actifs parmi `members` ; `channel:members` diffuse
`{ channelId, members, adminIds }` (un client 1.6.0 ignore ce champ). Au démarrage,
`ensureSalonAdmins()` donne un admin à chaque salon qui n'en a pas d'actif (tous, au
premier démarrage après la migration ; en 1.6.2, ceux qu'une 1.6.1 laissait à un compte
désactivé) : son créateur s'il en est encore membre actif, sinon le plus ancien membre
actif — sans message de service ; les clients déjà reconnectés reçoivent
`channel:members` ; sans effet ensuite. Désactiver ou réactiver un compte
(`PATCH /auth/users/:id`) applique la même règle à ses salons, annoncée cette fois
(« Bob est maintenant admin du salon »).

## Décisions techniques

Récap des choix faits pendant le build (et pourquoi), pour qu'on puisse les remettre en question facilement.

### Stack
- **Tauri 2 plutôt qu'Electron** pour le desktop : bundle ~3 Mo (vs ~150), WebView2 déjà présent sur Windows 10+, Rust backend, supporté en cross-compile depuis Linux. Coût : Rust à installer pour builder.
- **Expo pour le mobile** : codebase React Native cross-platform, ciblant **Android**. **iOS** passe désormais par la **PWA** (le build natif a été abandonné — pivot PWA, la VM macOS x86_64 ne peut pas faire tourner Xcode 26 arm64-only).
- **Prisma + Postgres** plutôt que Mongo/SQLite : relations natives (messages × channels × users × attachments), index, robuste pour l'historique.

### Typage & contrats de données
Le code est **100 % JS/JSX** — TypeScript sert d'**analyseur**, jamais de compilateur (`noEmit`) : rien n'est renommé en `.ts`, Vite et Node continuent d'exécuter le JS tel quel.

- **Contrats zod partagés** (`shared/`) : les schémas décrivent ce que le serveur sérialise. Le client valide ce qu'il **reçoit**, le serveur ce qu'il **émet** — une seule source de vérité. La vérification est **non bloquante** : en cas d'écart elle journalise un avertissement et laisse passer la donnée, un décalage de schéma ne peut jamais casser l'app.
- **Strict pour les types, tolérant à l'exécution** : chaque forme existe en version stricte (source des types) et en `.passthrough()` (validation). Un champ ajouté côté serveur ne casse rien au runtime, mais une faute de frappe (`msg.bodyy`) est bien détectée à l'analyse.
- **Types inférés des schémas** (`z.infer`), donc impossible qu'ils divergent du contrôle runtime :
  ```js
  /** @type {import("../../shared/contracts.js").Message} */
  ```
- **Adoption incrémentale** : `checkJs: false` — un fichier n'est analysé que s'il porte `// @ts-check` en tête. Ajouter un fichier ne peut donc **jamais** casser le gate. Pour élargir la couverture : ajouter le commentaire, lancer `npm run typecheck`, annoter les paramètres signalés.
- **TypeScript épinglé en 6.x** (`^6`) : la 7.x est la réécriture native (port Go), pas encore couverte par l'outillage — et `latest` sur npm pointe déjà dessus, d'où le garde-fou dans [dependabot.yml](.github/dependabot.yml).

`npm run typecheck` (dans `web/` et `server/`) ; le job **lint** de la CI le lance sur chaque PR.

### Auth & sécurité
- **JWT 30j sans refresh token** pour la simplicité MVP. À ajouter dès qu'on veut une vraie politique d'expiration.
  Le statut du compte est relu en base à chaque accès (`authenticate()`, HTTP comme Socket.IO) :
  un compte désactivé est refusé malgré un JWT valide, et ses sockets ouvertes sont coupées.
- **Accès aux salons = appartenance en base**, revérifiée partout : lecture, écriture (y compris
  édition/suppression de ses anciens messages), messages programmés (abandonnés si l'auteur n'est
  plus membre), pièces jointes (réservées aux membres du salon, auteur compris), recherche, et
  rooms Socket.IO (`channel:join` et l'indicateur de saisie réservés aux membres ; un membre retiré
  quitte la room aussitôt). Le salon du pipeline (`support-dev`) est réservé aux admins : un admin
  rétrogradé le perd sur-le-champ.
- **Connexion Keycloak (SSO)** : le serveur est le seul client OIDC de Keycloak (code +
  PKCE, jetons vérifiés côté serveur). Web, appli de bureau (page de retour sur
  `127.0.0.1`, port éphémère) et APK reçoivent un code de résultat à usage unique qu'ils
  échangent avec un secret gardé de leur côté : un code intercepté seul ne vaut rien.
  Comptes rapprochés par l'identifiant Keycloak, puis par e-mail vérifié ; les rôles
  `KEYCLOAK_ADMIN_ROLES` donnent l'admin. « Relier mon compte Keycloak » ne mène qu'au
  compte de la session (jamais de second compte quand les adresses diffèrent). Un admin
  peut couper la connexion par mot de passe (et avec elle les invitations) depuis l'onglet
  « Keycloak » de l'administration. Voir [docs/keycloak.md](docs/keycloak.md).
- **Aucun e-mail d'accès** : toutes les adresses @charlesmurgat.com arrivent dans une boîte
  mail commune, lisible par tout le personnel ; un e-mail qui donne accès à un compte le
  livrerait à n'importe quel collègue. Le chat n'envoie donc aucun e-mail : pas de « Mot de
  passe oublié » (recours : « Se connecter avec Keycloak » ; pas de compte Keycloak :
  l'informatique en crée un ; mot de passe Keycloak perdu : réinitialisé par
  l'informatique dans la console Keycloak, sans e-mail — voir
  [docs/keycloak.md](docs/keycloak.md)), et une invitation (lien + code, 7 jours) est
  remise en main propre par l'admin qui la crée. Les invitations encore en attente à la
  mise à jour 1.6.31 (envoyées par e-mail) expirent dans la migration
  `20261209100000_drop_password_reset` : les refaire et les remettre en main propre.
- **Mot de passe oublié sans Keycloak** (Keycloak pas configuré, ou personne sans compte
  Keycloak : l'écran de connexion dit « Contactez l'administrateur du chat ») :
  l'administrateur du serveur pose un mot de passe temporaire et le donne **de vive voix**
  (jamais par e-mail) ; la personne le change ensuite dans *Mon profil* :

  ```bash
  docker compose exec server node scripts/set-password.js <e-mail ou identifiant>
  # Mot de passe temporaire de Léa Martin (lea, lea@exemple.fr) :
  #   k7m2-xq9h-4tbe
  ```

  Compte introuvable ou désactivé : rien ne change (code de sortie 1). Aucune route ni
  écran ne le permet : il faut la main sur le serveur.
- **CORS `*`** : OK en dev, à restreindre en prod.
- **Pas de HTTPS direct** sur le backend : à reverse-proxier (Caddy/nginx) en prod.
- **Conteneurs non-root** : serveur en user `node`, web sur base `nginx-unprivileged`
  (`:8080` en interne, ports hôte inchangés). ⚠ Volumes prod existants à chowner une fois —
  voir la note dans « [Démarrage avec Docker](#démarrage-avec-docker) ».
- **En-têtes de sécurité** : Helmet côté API + nginx côté web (CSP, X-Content-Type-Options,
  X-Frame-Options, Referrer-Policy, Permissions-Policy, `server_tokens off`).
- **CI de sécurité bloquante** : ESLint (lint), Semgrep (SAST) et OWASP ZAP baseline (DAST)
  sur chaque PR ; actions GitHub épinglées au SHA + suivies par Dependabot. Détails dans
  [TESTING.md](TESTING.md#ci-github-actions).

### Chiffrement
- **At-rest, pas E2E.** Choix fait pour garder fonctionnels :
  - messages planifiés (le serveur doit pouvoir les délivrer en différé sans clé du destinataire)
  - une future recherche full-text Postgres
  - les notifications avec aperçu du contenu
- **Bodies texte ET fichiers chiffrés** at-rest sur disque (AES-256-GCM, même clé serveur). Les blobs de PJ antérieurs au rollout restent en clair (`Attachment.encrypted=false`).
- **Clé symétrique serveur** via `MESSAGE_ENCRYPTION_KEY` (32 octets hex). Valeur dev par défaut + warning logué.
- **AES-256-GCM** avec IV aléatoire 12 octets par message, format `enc1:<base64(iv||tag||ct)>` (le prefix permet le fallback plaintext pour les anciens messages).

### Persistence
- **`prisma db push` au démarrage**, pas de migrations versionnées. Optimisé MVP. Passer à `migrate deploy` + dossier `prisma/migrations/` en prod.
- **Port Postgres host = 5433** (le 5432 du host était déjà occupé localement).

### Real-time
- **Socket.IO** plutôt que WebSocket pur : fallback long-polling, ack natif, rooms gérées.
- **Auto-subscribe à la création d'un channel** côté serveur (`socketsJoin`) → pas besoin de refresh côté destinataire d'un nouveau DM.
- **Dispatcher de messages planifiés en polling 10 s**, pas de cron/queue : assez précis pour du chat, zéro infra additionnelle.
- **`createdAt` réécrit avec `scheduledAt` à la livraison** : l'heure affichée d'un message planifié est celle prévue par l'auteur, pas celle où il a appuyé sur *Planifier*.

### Notifications
- **Toast in-app TOUJOURS, toast système UNIQUEMENT si la fenêtre n'a pas le focus** : évite le double prompt.
- **Tauri natif + fallback API `Notification` du navigateur** dans le même module ([web/src/desktop.js](web/src/desktop.js)).
- **Pas de Push API** (nécessiterait service worker + VAPID + push service) : couvert par Tauri qui reste vivant via la tray.

### Pièces jointes
- **Max 50 Mo par fichier** (multer, configurable via `MAX_UPLOAD_MB`).
- **Stockage disque local** (volume Docker `uploads-data`) plutôt que S3 : zéro dépendance externe. À migrer si on veut du multi-instance.
- **Filename UTF-8 explicite** : multer décode en latin1 par défaut, on reconvertit côté serveur pour préserver accents/apostrophes.
- **Paste support** (Cmd/Ctrl+V) en plus du picker : indispensable pour les captures d'écran.

### Desktop / distribution
- **Close = hide to tray** : l'app continue de tourner et de recevoir les messages.
- **Pas de signature de code** : SmartScreen va râler à la première exécution. À fixer avec un certificat de signature si distribution publique.
- **Cross-compile Linux → Windows GNU** via `mingw-w64` + `nsis` : produit du `.exe` NSIS, **pas de `.msi`** (WiX = Windows only). Pour le MSI, builder sur Windows ou via CI `windows-latest`.
- **`VITE_API_URL` baked à la build** côté web et Tauri : le bundle pointe sur une URL fixe, à rebuilder si l'IP du serveur change. Compose lit la variable d'env, défaut `http://172.16.2.192:4000` (à adapter).
- **Pas d'auto-start au boot** dans le bundle actuel : ajouter `tauri-plugin-autostart` plus tard si voulu.
- **Installeur pré-buildé committé** dans [dist/](dist/) : pratique pour un MVP, à remplacer par une release GitHub si le projet grossit.

### Mobile (Expo)
- **Android d'abord** (le dossier `mobile/` Expo cible Android) ; **iOS passe par la PWA** (Safari → « Sur l'écran d'accueil » + web-push VAPID). Le build natif iOS a été **abandonné** (pivot PWA — la VM macOS x86_64 ne peut pas faire tourner Xcode 26 arm64-only exigé par l'App Store).

## Pistes pour la suite

État d'avancement détaillé dans [PROGRESS.md](PROGRESS.md). Ce qui reste, classé
par thème :

### Sécurité & production
- **HTTPS** (reverse proxy Caddy/Traefik) — requis en prod pour la **PWA** :
  service worker + web-push exigent un contexte sécurisé hors `localhost`.
- **Refresh tokens** côté serveur, à la place du JWT 30j non révoquable.
- **2FA / MFA** pour les comptes admin/owner.
- **CORS strict** (`*` aujourd'hui).
- **Audit log** des actions admin (qui a désactivé qui, transferts de
  propriété, promotions / révocations).

### Mobile (Android + PWA)
- **Envoi de pièces jointes** depuis mobile (l'affichage et les GIF marchent déjà ;
  il manque le picker natif de fichiers).
- **Vraie clé de signature Android** (à la place de la clé debug actuelle) pour
  distribuer sur le Play Store.
- **Push natives Android réelles** : projectId Expo + FCM (`google-services.json`).
  Le gating serveur est déjà en place.
- _iOS : passe désormais par la **PWA** (Safari → « Sur l'écran d'accueil ») + web-push
  VAPID. Le build natif iOS a été **abandonné** (voir le pivot PWA) — ne pas le remettre
  dans `release.yml` sans décision explicite._

### Desktop
- **Signature de code** Windows (Authenticode) pour éviter le warning SmartScreen
  à la première installation. _(L'installeur est déjà signé pour l'**auto-updater**
  Tauri via minisign, mais ce n'est **pas** un certificat Authenticode → SmartScreen
  reste présent.)_
- **Build macOS** (le code Tauri est cross-platform, juste à câbler le bundle ;
  il faudrait un compte Apple Developer pour la signature et la notarisation).

### Fonctionnalités
- **E2E (chiffrement bout-en-bout) pour les DM** — empêcherait la recherche
  full-text (déjà en place) et la planification de messages sur ces canaux, donc à
  arbitrer / exclure sur les DM concernés.
