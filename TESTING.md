# Tests — suite anti-régression murgatchat

Objectif : vérifier que toutes les fonctionnalités définies (voir [PROGRESS.md](PROGRESS.md))
fonctionnent et ne régressent pas d'une version à l'autre. La couverture est
organisée en quatre couches de test, par ordre de valeur (plus des garde-fous
**qualité / sécurité** en CI — lint, SAST, DAST — décrits en [fin de page](#ci-github-actions)) :

| Couche | Outil | Ce qu'elle protège | Vérifiée |
| --- | --- | --- | --- |
| **Backend** (priorité 1) | Vitest + supertest + socket.io-client | API HTTP, temps réel Socket.IO, crypto, DnD, gating push, invitations (jamais par e-mail) + « Mot de passe oublié » supprimé + profil + propriétaire/panel admin — **la source de vérité** pour web/desktop/mobile | ✅ 449 tests |
| **E2E Web** (priorité 2) | Playwright | Câblage de l'UI web (auth, envoi, édition, suppression, threads, persistance) | ✅ parcours vert |
| **Mobile** (priorité 3) | `expo export` + smoke APK | Le bundle RN se compile ; l'app se lance | Documentée |
| **Charge** (k6) | k6 (HTTP + Socket.IO) | Tenue à 150 utilisateurs simultanés (REST + temps réel) | ✅ script validé (smoke) |

La base de dev (`db-data`, port hôte **5433**) n'est **jamais** touchée : le backend
utilise un Postgres jetable sur le port 5434 ; l'E2E **et** la charge k6 visent le stack
isolé (5435/4001/5174).

---

## 1. Backend (Vitest)

Tests d'intégration qui démarrent le vrai serveur Express/Socket.IO en mémoire
(`createServer()` dans [server/src/index.js](server/src/index.js)) contre un
**Postgres de test jetable**.

### Prérequis
- Node 20+
- Docker (pour le Postgres de test local) — ou un `TEST_DATABASE_URL` fourni.

### Lancer
```bash
cd server
npm install
npx prisma generate # Prisma 7 : plus de postinstall, la génération est explicite
npm test            # vitest run (tous les tests)
npm run test:watch  # mode watch
npm test -- test/http/auth.test.js   # un fichier
```

### Comment ça marche
- **`test/globalSetup.js`** lève un conteneur `postgres:16-alpine` nommé
  `murgat-test-db` sur le port **5434**, attend `pg_isready`, puis applique le
  schéma (`prisma db push`). Il est supprimé en fin de run.
  - Si `TEST_DATABASE_URL` est défini (ex. en CI), aucun conteneur n'est créé :
    le schéma est poussé sur cette base.
  - Pas de capteur d'e-mails : le chat n'en envoie aucun.
- **`vitest.config.js`** injecte `DATABASE_URL`, `JWT_SECRET`, `MESSAGE_ENCRYPTION_KEY`
  (clé de test connue), `UPLOAD_DIR` et `APP_URL` (liens d'invitation, origine web de la
  connexion Keycloak) dans `process.env` de chaque worker, avant l'import de `src/db.js` /
  `src/crypto.js`.
- **`test/setup.js`** tronque toutes les tables avant chaque test (isolation).
  Les fichiers tournent en série (`fileParallelism: false`) pour partager sans
  risque l'unique base de test.
- L'appel Expo push est mocké (`vi.stubGlobal("fetch", …)`) et Web Push l'est au
  niveau de `web-push` (`vi.spyOn(webpush, "sendNotification")`) : aucun appel
  réseau, gating déterministe. Un message concernant un membre est poussé vers
  tous ses appareils (plus de détection de présence) ; seuls DnD, le niveau du
  salon (`none`/`mentions`), un compte désactivé, l'exclusion de l'auteur et
  **son appli desktop connectée** (socket `platform: "desktop"`, qui affiche la
  notification à la place du téléphone) suppriment le push.

### Couverture
- `test/unit/` — crypto (round-trip `enc1:`, fallback clair, déchiffrement KO),
  `isUserDnd` (fenêtre ponctuelle + plage quotidienne, passage de minuit).
- `test/http/` — auth (register **sur invitation** + bootstrap 1er compte admin,
  login/me/dnd/dnd-schedule/push-token), **invitations** (admin invite → lien + code dans
  la réponse, rien envoyé par e-mail → register via token ; non-admin refusé ;
  mismatch/expiré/utilisé), **password-reset-removed** (« Mot de passe oublié » supprimé :
  les trois anciennes routes répondent `410` avec une phrase en français dans `error`, que
  les anciens clients affichent telle quelle, et `code: "password_reset_removed"`, sans
  rien changer au compte ; plus de modèle ni de table `PasswordReset` ; la migration
  `20261209100000_drop_password_reset` fait expirer les invitations encore en attente,
  envoyées par e-mail avant la mise à jour — ni les acceptées ni les déjà expirées —, et
  l'invitation refaite marche), **temp-password** (mot de passe temporaire posé par
  l'administrateur du serveur, `scripts/set-password.js` : par e-mail ou identifiant,
  l'ancien mot de passe ne marche plus, compte introuvable ou désactivé refusé sans rien
  changer, la commande documentée affiche un mot de passe qui marche), **profile** (`PATCH /auth/me` :
  displayName + changement mdp avec ou sans mot de passe actuel, rejet 401/403/400),
  **admin-panel** (rôles bootstrap = owner+admin ;
  `GET /auth/users` admin-only ; `PATCH /auth/users/:id` avec permissions par champ : owner
  seul pour `isAdmin`, owner-pour-admin pour `status=disabled` ; auto-disable/transfer interdits ;
  `POST /auth/transfer-ownership` ; soft delete : login refusé + JWT invalidé via re-check
  du status (`authenticate`, partagé par `requireAuth`, la poignée de main Socket.IO et
  `GET /uploads/:id?token=`) ; sockets déjà ouvertes coupées (`session:revoked`), plus de
  push ni de messages planifiés ; **suppression définitive** (`DELETE /auth/users/:id`,
  compte désactivé seulement : purge messages/PJ/DM, réponses des autres conservées,
  rapports de bug gardés, bot protégé) ; `ensureOwner()` self-heal des bases pré-0.4.0), channels (create/list/public/join/dm/membres/leave +
  règles du salon par défaut ; « Mes notes » d'office à l'inscription, rattrapée au démarrage pour
  les comptes qui ne l'avaient pas, jamais pour le bot ; membre retiré d'un salon privé : plus d'édition/suppression de ses
  messages, planifiés abandonnés ; **gestion par les membres** (1.6.0, `channel-manage.test.js`) :
  tout membre renomme, ajoute (jamais le bot ni un compte désactivé), retire et quitte, seul un
  admin supprime ou change la visibilité, un compte désactivé n'est plus admin du salon (relais du
  plus ancien membre actif à la désactivation, rôle retrouvé à la réactivation, ni dernier admin ni
  nommable, désactivation tombée pendant une création ou un ajout de membre — forcée par un verrou
  Postgres —, admin réactivé pendant le choix d'un successeur ; `salon-load-order.test.js` : notify.ts chargé
  avant channels.ts, le bot reste écarté des successeurs), « Général » réservé aux admins, salon privé inexistant
  pour un non-membre admin compris, dernier membre d'un salon privé = salon supprimé (le bot ne
  compte pas ; `support-dev` garde son historique), messages de service ni non lus, ni aperçu, ni cherchables, ni modifiables, `POST /channels/dm` à plusieurs →
  salon privé rouvert ensuite, masquage d'un DM qui le marque lu, purge d'un compte), messages (edit/delete/thread ; **« Supprimer pour moi »** :
  masqué pour l'appelant seul — historique, citation des réponses, non-lus, recherche —,
  idempotent, réservé aux membres), planifiés (list/patch/delete +
  dispatch, auteur désactivé ou plus membre), pièces jointes (réservées aux membres du salon, auteur
  compris ; onglet *Stockage* `GET /uploads/storage` réservé aux admins, sans nom des fichiers
  privés), réactions (toggle/agrégation), non-lus, **sondages** (`polls.test.js` : création
  dans un salon seulement, texte de repli et chiffrement au repos, bornes 2–20 réponses /
  300 et 100 caractères, doublons insensibles à la casse ; vote qui remplace la sélection,
  choix unique ou multiple, votants comptés une fois ; ajout de réponse permis ou réservé à
  l'auteur, 21e réponse et ajouts simultanés du même texte refusés ; clôture par l'auteur ou un
  admin du salon, plus rien ensuite ; message non modifiable, suppression en cascade ; salon
  privé fermé à l'admin du chat non membre).
- `test/socket/` — accès aux salons privés (`channel:join` et `typing` refusés à un non-membre,
  membre retiré sorti de la room, admin rétrogradé sorti du salon du pipeline), `message:new`/`updated`/`deleted`, `message:hidden` (aux seuls appareils de celui qui masque), `thread:reply`,
  salons gérés par leurs membres (`salons.test.js` : retrait annoncé avec son auteur, message de
  service diffusé sur `message:system` sans notification, `addedBy` à l'ajout, réponse à un message
  de service refusée, `channel:hidden` vers les autres appareils et retour d'une conversation masquée
  au message suivant, « marquer non lu » ignoré pour un non-membre, relais d'un admin désactivé
  diffusé aux seuls membres),
  `reaction:update`, `poll:update` (sondage publié en `message:new` + notification, votes
  diffusés aux seuls membres), `presence`, `typing`, `channel:read`, événements de membres,
  handshake `auth.platform`, et les **notifications push** (`notifyMembers` :
  membre non-DND → push vers tous ses appareils, même connecté/actif, sauf si son
  appli desktop est ouverte (aucun push, la notification arrive au desktop ;
  appli fermée → push de nouveau ; le desktop d'un autre ne retient rien) ; natif +
  web poussés ensemble ; DND → rien ; `notifyLevel=none`/`mentions` → suppression ;
  compte désactivé → rien ; auteur exclu ; purge `DeviceNotRegistered` ;
  **message très long** → extrait tronqué, Web Push chiffré et message Expo sous 4 Ko ;
  **jeton de lecture** : chaque destinataire reçoit le sien, `/auth/web-push/read-state`
  le dit non lu à l'envoi puis lu dès que le destinataire lit ailleurs, jeton falsifié → null).
- `test/unit/pushReadToken.test.js` — jeton de lecture des Web Push : signé/vérifié,
  contenu ou signature altérés et entrées mal formées refusés.
- `test/unit/pushTriage.test.js` — tri d'un push à son arrivée dans le service worker
  (`shared/pushTriage.ts`) : message lu ailleurs non affiché, notifications lues fermées,
  silence quand il faut tout de même montrer, et l'invariant « jamais aucune notification
  visible » vérifié sur toutes les combinaisons.
- `test/unit/webpush.test.js` — en-têtes réellement produits par web-push
  (`Urgency: high`, `TTL: 86400`, pas de `Topic`, VAPID, timeout) et envois en
  parallèle (un service push lent ne retient pas les autres abonnés).
- `test/unit/pushExcerpt.test.js` — extrait porté par les pushs : 500 caractères
  « … » compris, 2 000 octets JSON au plus, paire de substitution jamais coupée.
- `test/unit/diskAlert.test.js` — disque presque plein : alerte dans `support-dev` à 90 %
  puis 95 %, une fois par palier, réarmée 2 points sous le palier.
- `test/http/sso.test.js` — connexion Keycloak contre un faux Keycloak lancé dans le
  processus des tests ([`tools/fake-oidc/fake-oidc.mjs`](tools/fake-oidc/fake-oidc.mjs),
  sans dépendance) : config, liste blanche de `returnTo`, création / liaison / conflit /
  compte désactivé / e-mail non vérifié, rôle d'admin, nom du bot jamais donné, jetons
  altérés, page de confirmation de l'app de bureau et d'Android (aucun code avant
  « Connecter », « Annuler » sans connexion comptée, double envoi), « Relier mon compte
  Keycloak » (`link: true` : jeton exigé, adresse différente → `email_mismatch` sans rien
  créer ni écrire, compte Keycloak relié ailleurs → `conflict`), retour arrière ou retard
  sur le web → `sso_error=expired` (page d'erreur pour l'app de bureau et Android),
  échange à usage unique qui seul compte la connexion, annuaire (dont un compte relié dont
  le compte Keycloak a été supprimé), bascule du mot de passe (invitations refusées
  comprises, `410` pour l'ancien « Mot de passe oublié » ; une invitation en attente
  honorée par Keycloak), dernière connexion,
  suppression d'un compte. `test/unit/sso.test.js` : configuration (valeur
  `# commentaire` d'un `.env` ignorée), rôles d'admin, `returnTo`, identifiants.

> Note : le handler de connexion Socket.IO enregistre ses écouteurs après un
> `await` ; un client qui émet immédiatement après `connect` peut perdre des
> événements. Les tests attendent que le serveur ait joint la socket à la room du
> salon (`waitInRoom`) avant d'émettre, ce qui est déterministe.

---

## 2. E2E Web (Playwright)

Parcours complet dans un vrai navigateur : invitation par l'admin (lien et code affichés
avec « Le chat n'envoie pas d'e-mail », copie du code ; serveur sans `APP_URL` simulé : le
code seul, et l'avertissement parle du code, pas d'un lien) → inscription → création d'un salon privé
(pour ne pas polluer « Général ») → envoi / édition / suppression d'un message →
réponse dans un fil → persistance après rechargement → déconnexion.
`salons-manage.spec.js` : création d'un salon par le « + » en trois étapes avec ajout d'une
personne (prévenue), « Nouveau message » à plusieurs → salon privé puis proposition du salon
existant, renommage et retrait par un simple membre (le retiré est prévenu, pas de suppression
sans être admin), départ depuis le menu contextuel, masquage d'un DM qui revient au message
suivant, suppression par un admin. Admins du salon : le créateur porte le badge « Admin » et
un simple membre n'a ni visibilité modifiable, ni suppression, ni « Retirer » face à un admin ;
« Nommer admin » donne ses droits en direct (sans rechargement) ; repasser un salon privé en
public demande confirmation ; quand l'unique admin s'en va, le plus ancien membre prend le relais,
de même quand son compte est désactivé (il apparaît « Désactivé », sans « Nommer admin » ; pas de
badge dans « Général ») ; la
seule admin d'un salon dont les autres membres sont désactivés est prévenue que personne ne prendra
le relais (détails et menu contextuel) — et, pour un salon privé, que personne ne pourra l'y
rajouter ; le salon survit et son membre réactivé le reprend.
`branding.spec.js` : l'onglet déclare `/favicon.ico` (trois rendus, 16, 32 et 48 px) puis
`/favicon.svg` (servi en `image/svg+xml`, avec sa variante sombre) ; l'icône iOS fait 180 px,
chaque icône du manifest est servie à la taille annoncée, le badge des notifications fait 72 px ;
le logo blanc, chargé, fait 40 px à gauche de « Murgat Chat ».
`polls.spec.js` : Alice crée un sondage dans un salon (Entrée sur la dernière réponse en ouvre
une autre, qui prend aussitôt le focus ; un doublon bloque la publication), Bob le voit sans
recharger, vote, change son vote (choix unique), ajoute une réponse ; Alice voit tout en direct,
clôture (Bob, lui, ne peut pas), et le sondage ne propose pas « Modifier » ; choix multiple
au toucher sur téléphone sans débordement de la page ; pas de bouton « Créer un sondage » dans
un message direct.
`paste-markdown.spec.js` : une liste copiée (vrai Ctrl+C dans Chromium, dont le texte brut
n'a ni puces ni retraits) puis collée (Ctrl+V) arrive en Markdown dans le composer, Ctrl+Z
l'annule d'un coup, et le message envoyé s'affiche en liste imbriquée ; listes Word / Outlook
(`mso-list`, libellés gardés) et Google Docs, mails Gmail, tableaux, blocs de code,
modification d'un message, cas limites (mots coupés par Google Docs, ponctuation collée au
gras, gras dans l'italique ou le barré, mise en page CSS, signatures, tableaux à drapeaux,
blocs de code GitHub et Confluence, formules, texte des boutons et des images) ; une vraie
copie d'une réponse dont le bloc de code contient `# commentaire` est bien traduite ; une
liste collée en milieu de ligne reste une liste ; collage natif quand rien n'est à traduire,
sur une seule ligne, pour du code seul (VS Code), un texte déjà en Markdown ou dans un bloc
``` ouvert ; 3 000 éléments collés sans geler l'onglet.
`delete-for-me.spec.js` : « Supprimer pour moi » sur le message d'un autre — masqué de
son côté (même après rechargement), toujours visible de l'auteur.
`push-read-state.spec.js` : injecte de vrais évènements `push` dans le service worker
(protocole DevTools, `ServiceWorker.deliverPushMessage`) avec des jetons de lecture signés
comme le serveur : un message déjà lu ailleurs n'est pas affiché, les notifications lues sont
fermées, l'app ferme celles d'une conversation qu'on ouvre. Il tourne sur le **Chromium
complet** (`channel: "chromium"`) : `chromium-headless-shell`, le headless par défaut de
Playwright, refuse la permission de notification.
`sync.spec.js` (fin) : conversation bloquée sur « Chargement… » — un fil qui ne répond pas
(requête retenue sans réponse, horloge avancée par `page.clock`) finit en « Impossible de
charger… » au bout de 25 s, puis s'affiche tout seul au nouvel essai dès que le réseau revient ;
sur l'app de bureau (faux `__TAURI_INTERNALS__`), un fil resté en plan se charge au retour de
la fenêtre depuis le tray, sans changer de conversation ; « Ne pas déranger » activé pendant
une coupure du socket ne vide plus le fil affiché. Les trois échouent sur le code d'avant le
correctif.
`sso.spec.js` : connexion Keycloak contre le faux Keycloak du stack (service `oidc-e2e`,
port 9001, un bouton par compte de test) — premier passage qui crée le compte (adresse
nettoyée, plus de connexion en attente dans le stockage local) ; un compte à mot de passe
voit le bandeau « Le chat passe à la connexion Keycloak », le relie et garde son
historique ; « Relier » avec une autre adresse Keycloak : message, même compte, aucun
second compte, et le message ne revient pas sur l'écran de connexion après déconnexion ;
un rôle `admin-apps` donne l'admin ; onglet « Keycloak » de l'administration (statuts,
« À traiter », export CSV des absents actifs seulement, confirmation qui compte les comptes
actifs privés d'accès par raison ou prévient d'un annuaire indisponible) ; « Annuler » chez
Keycloak → « Connexion annulée. » ; retour arrière depuis la page Keycloak, page restaurée
du cache arrière/avant (rejoué : Playwright coupe ce cache) → l'écran de connexion est de
nouveau utilisable ; retour arrière vers Keycloak après la connexion → de retour dans le
chat ; retour de Keycloak dans un autre onglet → connecté, dans un autre navigateur →
message ; connexion par mot de passe coupée depuis l'administration (confirmation,
invitations refusées et expliquées, plus de changement de mot de passe, écran réduit au
bouton Keycloak avec « Pas de compte Keycloak ? », ancien lien d'invitation expliqué,
`403` côté API) ; plus de « Mot de passe oublié » (le recours est écrit sous le formulaire :
Keycloak et, sans compte Keycloak, l'informatique ; l'administrateur quand la configuration
Keycloak est illisible ; un ancien lien
`/?reset=…` ouvre l'écran de connexion habituel, d'où la connexion marche) ; app de bureau
avec un faux `__TAURI_INTERNALS__` (« Annuler » ferme la
page de retour locale de son port, un retour d'une autre connexion est refusé, page de
confirmation du serveur dans un second navigateur puis renvoi vers `127.0.0.1`, un code
volé sans le secret ne vaut rien ; ✕ du bandeau pendant l'ouverture du navigateur arrête
la connexion sur-le-champ). **À vérifier à la main** :
le vrai navigateur système et la page `127.0.0.1` de l'app de bureau sous Windows et Linux,
le retour `com.charlesmurgat.chat://sso` de l'APK.
`notifications.spec.js` : même technique pour le service worker (un push récent ne passe pas
par l'attente de l'API, un push retenu si ; rien pour la conversation ouverte au premier plan ;
une seule alerte quand un message arrive par le socket et par le push) ; pour Windows, un faux
`__TAURI_INTERNALS__` enregistre les commandes natives et simule la fenêtre (retour du tray →
conversation lue, toasts retirés ; message dans la conversation ouverte, fenêtre absente →
point du tray et de la barre des tâches jusqu'au retour). **À vérifier à la main**, faute de vrai Windows ou de vrai
téléphone : l'affichage et le retrait réels des toasts, le délai sur un Android endormi.

### Option recommandée — stack isolé (ne touche pas la base de dev)
```bash
docker compose -f docker-compose.e2e.yml up -d --build      # db 5435, api 4001, web 5174, faux Keycloak 9001
cd e2e
npm install
npx playwright install chromium
E2E_BASE_URL=http://localhost:5174 npm test
cd ..
docker compose -f docker-compose.e2e.yml down -v            # base éphémère détruite
```

### Option rapide — contre le stack de dev déjà lancé
```bash
cd e2e && npm install && npx playwright install chromium && npm test
# (cible http://localhost:5173 par défaut ; ajoute un utilisateur e2e_* à la base de dev)
```

Rapport HTML : `npm --prefix e2e run report`.

### Page de retour de l'app de bureau (Rust, sans Tauri)
La page locale qui reçoit le retour de Keycloak dans l'app de bureau
([`web/src-tauri/src/sso_loopback.rs`](web/src-tauri/src/sso_loopback.rs)) n'utilise que la
bibliothèque standard : ses tests (analyse de la requête, décodage, pages, refus des autres
requêtes et des retours d'une autre connexion, plafond de taille et de durée d'une requête,
client lent, attente avec arrêt et échéance, commandes limitées à l'écoute de leur port)
tournent sans compiler l'app.
```bash
docker run --rm -v "$PWD/web/src-tauri/src:/s" -w /s rust:1-slim \
  sh -c 'rustc --edition 2021 --test sso_loopback.rs -o /tmp/t && /tmp/t'
```

---

## 3. Mobile (smoke)

Vérification que le bundle React Native se compile (Metro) — non bloquée par le
piège « chemin avec espace » (c'est du JS pur, contrairement au build natif Android) :
```bash
cd mobile
npm install
npx expo export --platform android   # ou --platform web ; échoue si le bundle ne compile pas
```
Smoke APK complet (build x86_64 hors chemin à espace, install émulateur `alarm_dev`,
launch + login) : voir la recette dans [PROGRESS.md](PROGRESS.md) et le README.

**Connexion Keycloak (Android).** Le retour du navigateur vers l'appli
(`com.charlesmurgat.chat://sso?sso_login=…&sso_code=…`) n'a pas de test automatisé :
il faut un vrai Android. Le côté serveur (adresse de retour Android comprise) est couvert
par `server/test/http/sso.test.js`. Sur l'export web, on vérifie l'écran de connexion
(bouton Keycloak seul quand le mot de passe est coupé, bouton + formulaire sinon), le
lancement (`POST /auth/sso/start` avec `client: "android"`, sans jeton ni `link` depuis
l'écran de connexion) et le bandeau « Relier mon compte Keycloak » (`link: true` avec le
jeton de la session). Sur un téléphone, avec un serveur où Keycloak est configuré :
1. « Se connecter avec Keycloak » ouvre le navigateur ; après la connexion Keycloak,
   l'appli revient au premier plan, connectée (pas de seconde instance de l'appli) ;
2. idem après avoir forcé l'arrêt de l'appli pendant le passage dans le navigateur
   (démarrage à froid : la connexion en attente est relue d'AsyncStorage) ;
3. retour arrière depuis le navigateur sans se connecter : l'appli reste sur « Connexion
   en cours dans votre navigateur… » ; « Annuler » l'efface et le bouton relance ;
4. connexion par mot de passe coupée dans le panneau d'administration → seul le bouton
   Keycloak reste ;
5. appli ouverte sur l'écran de connexion en mode avion : formulaire seul ; réseau
   rétabli → le bouton Keycloak revient seul en moins d'une minute (relecture de
   `/auth/sso/config`, immédiate au retour au premier plan, sur « Tester » ou
   « Réessayer »).
6. « Relier mon compte Keycloak » (bandeau) avec un compte Keycloak d'une autre adresse
   e-mail : de retour dans l'appli, le bandeau affiche « L'adresse de votre compte
   Keycloak ne correspond pas à celle de votre compte du chat : il n'a pas été relié… »,
   on reste connecté au même compte (pas de déconnexion, aucun compte créé) ; avec la
   bonne adresse : même compte, historique gardé, le bandeau disparaît.
7. « Relier mon compte Keycloak » puis ✕ aussitôt (réseau lent) : le bandeau disparaît
   et le navigateur ne s'ouvre pas ; s'il s'était déjà ouvert, finir la connexion
   Keycloak ramène à l'appli sans rien changer.
8. « Se connecter avec Keycloak », retour arrière, puis connexion par mot de passe ;
   finir ensuite la connexion Keycloak restée ouverte dans le navigateur : l'appli
   revient sans message ni changement de compte, et le serveur ne reçoit aucun
   `POST /auth/sso/exchange` (idem après une déconnexion pendant une liaison).

---

## 4. Charge (k6)

[load/k6/chat-load.js](load/k6/chat-load.js) — test de charge mixte **HTTP + Socket.IO**.

### Profil (par défaut)
- **150 utilisateurs simultanés** au pic, répartis en deux scénarios partageant le
  même timing :
  - **100 « chatters »** : connexions Socket.IO persistantes (handshake `40{auth}`,
    `message:send`, `typing`, `channel:read`, heartbeat `activity`, réponse aux pings).
  - **50 « readers »** : boucles REST (`/auth/me`, `/channels`, `/channels/:id/messages`,
    `/channels/public`, réactions, niveau de notif par salon, `/auth/dnd`) avec think-time.
- **Montée 1 min → plateau 8 min 30 → descente 30 s** (≈ 10 min).
- `setup()` repart d'une base vierge (`POST /test/reset`, gated `E2E_TEST_MODE`),
  bootstrap un admin, puis crée les 150 comptes **via le flux d'invitation** (inscription
  invitation-only — l'admin émet une invitation par compte, puis register avec le token) +
  des salons partagés (chaque envoi fait donc un vrai fan-out vers les membres). Aucun appel
  Expo réel (les comptes n'ont pas de push-token → `notifyMembers` n'émet pas de push).

### Prérequis
- [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (`winget install k6`,
  `choco install k6`, ou binaire portable).

### Lancer (contre le stack isolé — ne touche pas la base de dev)
```bash
docker compose -f docker-compose.e2e.yml up -d --build      # API sur :4001
k6 run load/k6/chat-load.js                                  # profil complet (~10 min)
docker compose -f docker-compose.e2e.yml down -v
```
Overrides : `-e BASE_URL=http://…`, `-e CHATTERS=120 -e READERS=30`, `-e CHANNELS=20`.

### Validation rapide (smoke, ~35 s, 6 VUs)
```bash
k6 run -e SMOKE=1 load/k6/chat-load.js
```

### Seuils (échec du run si dépassés)
`http_req_failed < 5%`, `http_req_duration p95 < 3 s`, `checks > 90%`,
`ws_connect_success > 95%`.

> Non câblé en CI (un run de ~10 min n'est pas un gate par PR) — à lancer à la demande,
> idéalement avant une montée de version.

## CI (GitHub Actions)

[.github/workflows/tests.yml](.github/workflows/tests.yml) tourne sur **chaque pull request**
(et est appelé par `release.yml` via `workflow_call`, comme gate avant publication ; il n'y a
**pas** de trigger `push` sur `main` — la PR a déjà tout validé). **Cinq jobs, tous bloquants** :

- **backend** — service Postgres + `npm ci` + `prisma generate` + `npm test`
  (passe `TEST_DATABASE_URL`, donc pas de Docker-in-Docker).
- **e2e** — monte `docker-compose.e2e.yml`, installe Playwright + Chromium,
  attend la santé du stack (API, web et faux Keycloak), lance le parcours, puis démonte (artefact = rapport
  Playwright en cas d'échec).
- **lint** — ESLint 9 (flat config) sur `web/` et `server/` (`npm run lint` dans chaque
  package). Échoue sur toute **erreur** ; `react-hooks/exhaustive-deps` reste en warning
  advisory. ⚠ En local, lancer `npx prisma generate` avant `npm test` — après une
  installation comme après un changement de schéma : depuis Prisma 7 le paquet
  `@prisma/client` n'a plus de hook `postinstall`, et le `globalSetup` fait un simple
  `db push` qui ne génère rien.
- **sast** — [Semgrep](https://semgrep.dev) (rulesets `javascript`, `react`, `nodejs`,
  `expressjs`, `secrets`, `owasp-top-ten`). SARIF publié en artefact ; **échoue sur les
  findings de sévérité ERROR**.
- **dast** — [OWASP ZAP](https://www.zaproxy.org) baseline (passif) contre le même stack e2e,
  lancé après montée du `docker-compose.e2e.yml`. Alertes triées/acceptées dans
  [.zap/rules.tsv](.zap/rules.tsv) (format `id⇥action⇥nom`) ; **échoue sur toute alerte
  WARN/FAIL non triée** ; rapport HTML/MD/JSON en artefact.

Les actions GitHub sont **épinglées au SHA de commit** et maintenues à jour par Dependabot
([.github/dependabot.yml](.github/dependabot.yml) — hebdo, cooldown de 7 j).

> **Durcissement associé** (côté image, pas côté test — validé indirectement par e2e/dast) :
> conteneurs **non-root** (serveur = user `node`, web = `nginx-unprivileged` sur `:8080`) +
> en-têtes de sécurité (Helmet côté API, en-têtes nginx côté web). Voir le
> [README](README.md#auth--sécurité) et la note de déploiement (chown des volumes).
