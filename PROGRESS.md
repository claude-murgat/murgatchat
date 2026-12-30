# PROGRESS — journal de travail & mémoire long terme

Ce fichier récapitule ce qui a été construit sur **murgatchat** (clone Slack-like)
au fil des sessions, ainsi que les conventions et l'état du projet. Il sert de
**mémoire de référence** : à lire en priorité au début d'une session pour savoir
où on en est. La doc d'architecture détaillée reste dans le [README](README.md).

Dernière mise à jour : **2026-12-30** (**1.6.38** : « Tout télécharger » affiche une barre de progression, du clic à l'archive prête (#596) ; **1.6.37** : app de bureau Linux — à la fin d'un téléchargement, le dossier s'ouvre avec le fichier sélectionné, « Tout télécharger » semblait ne rien faire (#594) ; **1.6.36** : recherche par mots-clés dans la conversation ouverte (#591) ; connecteur MCP pour écouter ses messages non lus et y répondre depuis le mode vocal de Claude, inactif sans configuration (#588) ; **1.6.35** : l'app de bureau annonce une mise à jour sans être relancée (#585) ; **1.6.34** : les groupes qui ont des messages non lus remontent en tête de la liste des groupes (#582) ; dépendances relevées, dont helmet 9 côté serveur (#571–#583) ; **1.6.33** : « Tout télécharger » enregistre une seule archive zip au lieu d'un fichier à la fois (#568) ; indicateur de chargement à l'ouverture des photos jointes (#567) ; app de bureau sur Tauri 2.13 et dépendances relevées (#549–#565) ; **1.6.32** : messages des petites apps — l'app factures de la plateforme de déploiement peut prévenir une personne dans le chat, dans une conversation en lecture seule (pas de réponse ni de réaction, un bandeau renvoie au lien du message), via le relais de la plateforme et `POST /relais/message` (#560) ; **1.6.31** : plus aucun e-mail d'accès — les adresses @charlesmurgat.com arrivent toutes dans une boîte mail commune : « Mot de passe oublié » retiré (recours : « Se connecter avec Keycloak »), invitations remises en main propre au lieu d'être envoyées par e-mail, le chat n'envoie plus aucun e-mail (#547) ; **1.6.30** : connexion Keycloak — on se connecte au chat avec son compte Charles Murgat sur le web, la PWA, l'app de bureau (Windows, Linux, TSE) et l'appli Android ; un compte existant se relie en un clic depuis un bandeau et garde son historique ; onglet « Keycloak » de l'administration pour repérer qui n'a pas encore de compte Keycloak, puis couper la connexion par mot de passe sans nouvelle version (#543/#545) ; **1.6.29** : l'app de bureau ne reste plus bloquée sur « Chargement… » après une veille, un retour du tray ou une session TSE reprise — délai sur les lectures, nouvel essai automatique, rechargement au retour de la fenêtre (#541) ; **1.6.28** : les membres d'un groupe se voient, s'ajoutent et se retirent dans une seule liste avec recherche (#532) ; failles de ws et engine.io corrigées côté serveur — déni de service sur le socket, atteignable sans être connecté (#539) ; nodemailer 10.6.1, dompurify 3.5.0, read-excel-file 9.3.20, vite 8.4.0, typescript-eslint 8.74, vitest 5.1.2, claude-code-action 1.0.290 (#533–#538) ; **1.6.27** : appli desktop Linux — « N conversations non lues », « Ouvrir Chat » et le clic sur une notification ramènent la fenêtre au premier plan, même après un clic dans une autre appli (#530) ; **1.6.26** : appli Android sur réseau lent — squelette de chargement et « Réessayer » au lieu de « Premier message… », message affiché dès l'envoi (« Envoi… », « Non envoyé »), bandeau de connexion, fil rechargé à la reconnexion, réouverture instantanée, transitions (#528) ; **1.6.25** : appli Android — une conversation s'ouvre sur les messages récents, et non plus en haut du fil (liste inversée, #526) ; **1.6.24** : appli Android — les liens collés tels quels dans un message sont cliquables (http(s)://, www. et e-mails, comme sur le web), et « Copier le texte » dans le menu d'un message (#524) ; **1.6.23** : le menu du tray suit la fenêtre sous Windows et Linux — « Ouvrir Chat » ou « Masquer Chat » selon qu'elle est affichée, nombre de conversations non lues, fenêtre ramenée au premier plan sous Linux (#522) ; « salon » devient « groupe » dans toute l'interface (#508/#520) ; le nom d'un groupe est obligatoire, et son créateur doit nommer un groupe resté sans nom à son ouverture (#509/#521) ; effect 3.22.5 forcé sous la CLI Prisma (#519) ; **1.6.22** : maintenance — la raison exacte d'un échec de déploiement des petites apps dans l'alerte de support-dev (#517) ; nodemailer 10.6, dompurify 3.4.18, read-excel-file 9.3.19, eslint 10.15, Tauri 2.12.5 / 2.12.6, vitest 5.1.1, claude-code-action 1.0.283 (#512–#516) ; **1.6.21** : les sondages dans les salons — une question, 2 à 20 réponses, choix unique ou multiple, réponses ajoutées par les membres si l'auteur le permet, votes en direct avec qui a voté, clôture par l'auteur ou un admin ; web, PWA, appli Windows et appli Android (#510) ; **1.6.20** : l'appli Android s'ouvre sur des onglets Récents / Salons / Directs — non lus en tête, extrait et heure du dernier message, nombre de non-lus par onglet (#506) ; plus de push au téléphone quand l'appli desktop est ouverte (#505) ; support-dev prévenu quand la publication automatique des petites apps s'arrête puis reprend (#502, à la suite de #501) ; read-excel-file 9.3.15 et @eslint-react 5.30.2 (#503/#504) ; **1.6.19** : l'APK connaît enfin sa version — elle annonçait 0.6.1 à l'appli, d'où un bandeau de mise à jour sans fin même après l'installation in-app ; **1.6.18** : serveur de l'entreprise pré-rempli dans l'appli desktop et l'APK, description « Client du chat d'entreprise » des paquets Linux, CI/CD encore plus courte — tests découpés en 2 jobs, caches apt / Docker / Playwright / Gradle écrits depuis main, LTO thin ; **1.6.17** : une release en quelques minutes — tests, builds Windows / Linux et APK en parallèle, caches écrits depuis main — et l'APK Android qui se met à jour depuis l'appli (`android.json`, bouton « Installer »), deux fois plus légère (ARM seulement) ; **1.6.16** : l'appli desktop sous Linux — paquets .deb, .rpm et .AppImage dans chaque release, mis à jour dans l'app comme sous Windows, et notifications du bureau par D-Bus ; bouton « Tout télécharger » sur les messages à plusieurs pièces jointes (#496) ; **1.6.15** : maintenance des dépendances — web-push 4 (module ESM), nodemailer 10.5, Vite 8.3.8, plugins Tauri notification 2.8.1 / opener 2.7.3, typescript-eslint 8.72.2, claude-code-action 1.0.271 (#487–#492) ; **1.6.14** : les logos dessinés par l'équipe partout — onglet du navigateur (bulle noire, blanche en mode sombre), barre latérale et écran de connexion, icône de l'appli Windows et de la PWA (bulle blanche sur tuile aubergine), badge des notifications Android (#485) ; CI e2e réparée sous Ubuntu 26.04 — Playwright 1.65.1, suivi par Dependabot (#486) ; **1.6.13** : la barre latérale affiche « Murgat Chat » à droite du logo, à la place de « Chat Workspace » (#483) ; **1.6.12** : le logo de Murgat Chat — le logo de l'entreprise dans une bulle de discussion — remplace le « # » dans l'onglet du navigateur (un rendu par taille, 16 / 32 / 48 px) et s'affiche à gauche de « Chat Workspace » dans la barre latérale (#481) ; dépendances de développement et de CI relevées (#473–#480) ; **1.6.11** : sur le serveur TSE, une seule installation pour toutes les sessions — un compte standard ne crée plus de copie privée à côté de l'installation commune et n'a plus de bannière de mise à jour, un admin met à jour une fois pour tout le monde (#471) ; **1.6.10** : notifications plus proches de Slack — sur Android, un push récent s'affiche sans attendre le réseau ; sur Windows, rouvrir l'application depuis le tray marque la conversation comme lue, avec une seule entrée par conversation dans le centre de notifications, retirée une fois lue ; rien pour la conversation ouverte au premier plan de l'appareil ; le point du tray et le compteur s'allument pour la conversation restée ouverte sans le focus (#468/#469) ; **1.6.9** : le clic droit sur un message ouvre le menu d'actions à l'endroit du curseur, avec « Copier » ; sur du texte sélectionné, même à cheval sur plusieurs messages, sur un lien ou sur une image, c'est le menu du navigateur, et le texte copié ne contient plus les boutons ni les heures masquées (#457/#465/#466) ; **1.6.8** : un message se copie avec « Copier » au clic droit ou à l'appui long (#457/#460) ; sur desktop, le point rouge du tray suit les non-lus, y compris sur le TSE (#458/#461) ; le diagnostic joint aux signalements indique bien « desktop » (#459/#462) ; le pipeline `claude:fix` attend le verdict de la CI avant d'annoncer une PR et la répare si elle est rouge (#463) ; **1.6.7** : « Mes notes » apparaît d'office dans la barre latérale, dès l'inscription et pour les comptes qui ne l'avaient jamais ouverte (#454) ; failles hautes de ws, engine.io, socket.io-parser et body-parser corrigées côté serveur — atteignables sans être connecté (#455) ; dépendances relevées, dont les plugins Tauri notification 2.8 / updater 2.14.1 avec crates alignées (#446–#450) ; **1.6.6** : « Vu par » ne s'affiche plus au survol d'un message, seulement au survol des avatars posés dessous — et sur téléphone en les touchant, faute de survol (#452) ; **1.6.5** : accusés de lecture — l'avatar de chaque membre est posé sous le dernier message qu'il a eu à l'écran (5 au plus, puis « +N », noms au survol), « Vu par … » au survol d'un message ou par appui long, en direct et visible des seuls membres ; la lecture avance avec ce qui s'affiche : rouvrir une conversation quittée en cours de route reprend au premier message jamais affiché (#445) ; paliers de l'alerte disque du TSE relevés à 100, 70 puis 50 Go libres (#444) ; **1.6.4** : le serveur TSE prévient le salon support-dev quand un de ses disques passe sous 50, puis 20, puis 10 Go libres — script `ops/alerte-disque.ps1` en tâche planifiée et route `POST /support/disk-alert` (#442) ; sur mobile, un appui long sur un message ouvre son menu d'actions — Modifier et Transférer étaient inaccessibles au tactile (#439/#440) ; un nom de salon très long n'élargit plus la page sur mobile (#438/#441) ; **1.6.3** : une liste à puces collée garde sa mise en forme — puces, retraits, gras, code, liens, titres, tableaux et blocs de code copiés depuis une réponse de Claude, un Google Docs, Word ou un mail sont traduits en Markdown au collage, dans le composer comme en modification d'un message ; sous-listes en puces creuses puis carrées (#436) ; job `publish` de la release fiabilisé (#435) ; **1.6.2** : un admin de salon dont le compte est désactivé passe la main au plus ancien membre actif — avant, un salon dont le seul admin était désactivé ne pouvait plus être administré par ses membres ; réactivé, il retrouve son rôle ; badge « Désactivé » dans les membres d'un salon (#433/#434) ; dépendances relevées — Prisma 7.10.1, multer, nodemailer, emoji-picker-react, Vite, ESLint, CLI Tauri, actions CI (#425–#432) ; **1.6.1** : admins du salon, comme les gestionnaires de canal de Slack — le créateur d'un salon en est l'admin et peut en nommer d'autres ; un admin du salon change la visibilité (confirmation avant de rendre public), supprime le salon et peut seul en exclure un admin ; quand le dernier admin s'en va, le plus ancien membre prend le relais (#423) ; **1.6.0** : salons gérés par leurs membres, comme dans Slack — un groupe de discussion devient un salon privé (anciens groupes convertis par migration), tout membre ajoute, retire, renomme et quitte, seul un admin supprime ou change la visibilité, un salon privé n'existe que pour ses membres (admins compris) ; « + » à côté de Salons (créer en trois étapes, parcourir) et de Messages directs (nouveau message, plusieurs personnes = salon privé) ; panneau « Détails », masquer une conversation directe, messages de service et toasts d'ajout / de retrait (#421) ; **1.5.3** : au démarrage sur un réseau lent ou instable, la PWA rouvre directement la dernière conversation — plus de liste vide le temps du chargement, plus de liste à la place de la conversation quand la première requête échoue, plus de saut de conversation à l'ouverture depuis une notification (#419) ; **1.5.2** : alerte dans le salon support-dev quand le disque du serveur dépasse 90 % puis 95 % d'occupation (#417) ; **1.5.1** : une section repliée de la barre latérale affiche sur son en-tête le nombre de conversations non lues qu'elle cache (#415) ; **1.5.0** : onglet « Stockage » dans l'administration — place libre du disque du serveur, fichiers du chat par type du plus lourd au plus léger et plus gros fichiers, noms des fichiers privés masqués (#413) ; photos réduites à 1600 px avant l'envoi, l'aperçu n'attend plus l'upload d'une photo pleine résolution (#410/#411) ; 8 PR Dependabot, dont express 5.3 (correctifs CVE), emoji-picker-react 5 (emoji natifs dans le sélecteur) et plugins Tauri notification 2.7 / updater 2.14 avec crates alignées ; **1.4.10** : plus de notifications de messages déjà lus sur un autre appareil — le téléphone vérifie à l'arrivée du push et efface ce qui est lu (#400) ; **1.4.9** : le bouton de confirmation de planification ne se confond plus avec « Envoyer » — bleu, libellé « Planifier l'envoi », plus empilé au-dessus (#394/#398) ; **1.4.8** : « Supprimer pour moi » — on peut retirer de son fil le message d'un autre membre, masqué pour soi seul et toujours visible des autres (#396) ; le runner `claude:fix` purge aussi les caches Bun et npm (#395) ; **1.4.7** : la déconnexion désabonne vraiment l'appareil des pushs du compte (#390) ; une conversation s'ouvre toujours sur son dernier message, même quand les images arrivent après (#389/#391) ; le pipeline `claude:fix` ne meurt plus disque plein sur le runner (#392) ; **1.4.6** : notifications push envoyées à tous les appareils de l'utilisateur, même celui qu'il regarde — retrait du gating de présence (#387) ; **1.4.5** : pushs PWA qui n'arrivent plus en retard — sonde de présence avant de retenir un push, une connexion seule ne vaut plus présence, Web Push en parallèle avec timeout (#377) ; un long message (réponse d'expert Claude…) notifie de nouveau : le push n'en porte qu'un extrait de 500 caractères, sous la limite de 4 Ko des services push (#378) ; **1.4.4** : pièces jointes lisibles sur mobile — bouton « Télécharger » rond posé en overlay sur la vignette ou dans la carte du fichier (plus à côté), vignettes d'images bornées à la largeur du message (le fil ne défile plus horizontalement), icône et pastille de couleur selon le type de fichier, nom long tronqué sans masquer le bouton (#370/#371) ; barre d'outils du composer qui tient dès 320 px ; **1.4.3** : le créateur d'un salon peut le renommer/modifier ou le supprimer (PWA + desktop), experts Claude sur Sonnet ; **1.4.2** : bouton « Télécharger » directement à côté de chaque pièce jointe du fil, sans passer par l'aperçu (#366) ; **1.4.1** : « Mes notes » (conversation avec soi-même) épinglée en tête de la barre latérale, sortie de la liste des messages directs (#362) ; **1.4.0** : un compte désactivé est vraiment coupé (sockets, pièces jointes, push, messages programmés), suppression définitive d'un utilisateur depuis l'administration, aucun accès à un salon privé sans en être membre ; **1.3.3** : montée des dépendances compatibles (DOMPurify, socket.io, nodemailer, Vite, plugins Tauri 2.7 avec crates alignées…), release de maintenance sans changement fonctionnel ; **1.3.2** : l'app ne déconnecte plus l'utilisateur quand le serveur est injoignable au démarrage (desktop lancée à l'ouverture de session sur le TSE, PWA hors ligne) ; maintenance des dépendances (7 PR Dependabot, dont la pile Tauri 2.12 et nodemailer 10) et **release desktop réparée** — paquets npm et crates Rust Tauri désalignés depuis la 1.3.0, contrôle ajouté en CI ; les postes desktop passent directement de 1.2.3 à 1.3.2 ; **1.3.1** (jamais publiée en desktop) : synchro du fil de discussion — un message reçu s'affiche toujours, y compris pendant l'ouverture d'une conversation ou après une coupure du socket (PWA en arrière-plan, veille, réseau), et changer de conversation n'affiche plus jamais le fil de la précédente ; **1.3.0** : recherche par mot-clé dans les conversations (#319) et, PR #339, la section CLAUDE devient multi-experts et accueille l'expert **Murgat Management** — refonte `clean_v3`, stack de test .203, jamais la vraie prod ; **1.2.3** : le logo de l'expert Claude s'anime pendant la rédaction de sa réponse dans la barre latérale (#314) ; **1.2.2** : release de maintenance — ESLint 10.9.1, Prisma 7.10.0, @types/react-dom 19.2.5 et claude-code-action 1.0.208 relevés, aucun changement fonctionnel ; **1.2.1** : le support in-app passe vraiment par l'abonnement — relais SDK via la VM claude-helper, le mode OAuth brut de la 1.2.0 étant throttlé par politique ; **1.2.0** : l'expert et le support in-app peuvent tourner sur l'abonnement Claude (OAuth) faute de crédits API, messages d'erreur clairs + retry ; **1.1.0** : la section CLAUDE devient un expert de l'appli supervision (VM auxiliaire, accès lecture seule, progression en direct) + sections de la barre latérale repliables ; **1.0.2** : release de maintenance — dompurify, Vite/plugin-react, Vitest et claude-code-action relevés, aucun changement fonctionnel ; **1.0.1** : correctif des modales qui se fermaient sur un glisser sortant du panneau (#191), **Prisma 6 → 7** — adaptateur de driver et `prisma.config.ts` —, groupage Dependabot repensé pour que les paquets indissociables voyagent ensemble, et une trentaine de dépendances relevées ; **1.0.0 — sortie d'alpha** : SemVer strict + canal de pré-release ; socle modernisé (Node 24 LTS, React 19, Tailwind 4, Vite 8, Express 5, Prisma 6, zod 4, ESLint 10, Vitest 4) ; **dépôt 100 % TypeScript**, les trois phases du typage livrées ; quatre bugs révélés par l'outillage ; 0.7.6 : modales plein écran lisibles sur mobile (bouton de validation visible), clic sur notification web qui ouvre la conversation, pièces jointes jusqu'à 50 Mo configurables via `.env` + fix du crash desktop sur fichier trop lourd ; 0.7.5 : aperçu intégré Word/Excel/CSV/texte + PDF réparé, clic notification desktop par protocole, purge du résidu de démarrage TSE, DM triés par récence + non-lus plus visibles, ouverture sur le 1er message non lu + auto-chargement des anciens, mentions surlignées à la saisie ; 0.7.4 : CI durcie lint/SAST/DAST + conteneurs non-root + actions épinglées/Dependabot, migrations Prisma versionnées, brouillons conservés par conversation, clic notification → conversation, badge non-lus PWA+Desktop, marquer non-lu ; 0.7.3 : correctif urgent — pagination par curseur des messages).

---

## Conventions de collaboration

- **Branches** : `claude/[feat|fix]/[nom]` (ex. `claude/feat/threads`,
  `claude/fix/upload-encoding`). `feat` = nouvelle fonctionnalité, `fix` = correctif.
- **Commits** : identité passée en ligne de commande à chaque commit, jamais via
  la config git :
  `git -c user.name="Charles" -c user.email="charles@murgat-chat.local" commit ...`
- **Flux** : une branche par lot de travail → 1 commit par préoccupation (feat/fix/docs)
  → PR vers `main` → merge (merge commit) → suppression de la branche distante **et**
  des branches locales, puis retour sur `main`.
- **Remote** : `origin` = https://github.com/claude-murgat/murgatchat
- Les branches `claude/*` **suivent `origin/main`** : toujours pousser
  explicitement sur la branche de feature (`git push -u origin <branche>`),
  jamais un `git push` nu (qui viserait `main`).

## Lancer le projet (cette machine)

- **Toolchains installées (2026-05-22)** : Node 20, Rust 1.95 (GNU) + mingw-w64
  (build Tauri), JDK 17 + Android SDK + émulateur `alarm_dev` (build/test APK). Le
  stack serveur/web reste lancé via **Docker** : `docker compose up -d --build`.
- ⚠️ **Piège « chemin avec espace »** : le projet est sous `…\Projets Claude\…`. Les
  builds natifs cassent sur l'espace (`dlltool`/`as` pour Tauri ; `ninja` pour Android).
  Builder hors d'un chemin avec espace : Tauri via `CARGO_TARGET_DIR=C:\murgat-build` ;
  APK en copiant `mobile/` vers `C:\murgat-mobile`.
- **Adresse du serveur configurable au runtime** (écran de connexion, PR #12) :
  `VITE_API_URL` (web) et `app.json extra.API_URL` (mobile) ne sont plus que des
  **défauts de build**. IP LAN de la machine = **`172.16.2.191`** ; builder le web avec
  `VITE_API_URL=http://172.16.2.191:4000 docker compose up -d --build web` pour un défaut
  LAN-friendly. Le build mobile **public est livré sans serveur baké** (`extra.API_URL=""`).
- ⚠️ **Desktop Tauri (toolchain GNU) : `WebView2Loader.dll` doit être embarquée**
  (committée dans `web/src-tauri/`, référencée par `bundle.resources`) — sinon l'app ne
  démarre pas (« WebView2Loader.dll introuvable »). Le « portable » est un zip(exe+dll). PR #14.
- **Secrets dans un `.env` gitignoré** (interpolé par docker-compose) ; modèle
  versionné dans [.env.example](.env.example). Sur un nouveau checkout :
  `cp .env.example .env` puis remplir.
- **Clé de chiffrement** (`MESSAGE_ENCRYPTION_KEY`) : volontairement la valeur de
  test publique `0123…def` pour garder lisibles les messages de test déjà chiffrés.
  **À régénérer (`openssl rand -hex 32`) et figer avant toute vraie donnée.**
- **Comptes de test** : `alice` / `bob`, mot de passe `test1234` (login par email
  ou username). Persistés dans le volume `db-data`.
- Ports : web http://localhost:5173, API http://localhost:4000 (`/health`),
  Postgres host `5433`.

## Fonctionnalités livrées (mergées dans `main`)

1. **Secrets externalisés** — creds Postgres / `JWT_SECRET` /
   `MESSAGE_ENCRYPTION_KEY` sortis de `docker-compose.yml` vers `.env` + `.env.example`.
2. **Édition de messages** (auteur uniquement) — `PATCH /channels/messages/:id`,
   champ `Message.editedAt`, temps réel `message:updated`, UI inline + indicateur
   « (modifié) ».
3. **Suppression de messages** (auteur uniquement) — `DELETE /channels/messages/:id`,
   temps réel `message:deleted` (porte `parentId`), confirmation.
4. **Threads** — `Message.parentId` (auto-relation, cascade) ; `message:send`
   accepte `parentId` et émet `thread:reply` ; `GET /channels/messages/:id/thread` ;
   le canal ne liste que les racines + `replyCount`. UI : panneau latéral droit,
   action « Répondre », pied « N réponses ».

## Fonctionnalités livrées — suite (mergées)

5. **Réactions emoji** — modèle `Reaction` (unique `[messageId,userId,emoji]`,
   cascade) ; `POST /channels/messages/:id/reactions` en toggle ; `serializeMessage`
   expose `reactions: [{emoji, count, users:[{id,displayName}]}]` ; temps réel
   `reaction:update`. UI : sélecteur **emoji-picker-react** (bouton 😀, fermeture
   au clic extérieur), chips cliquables, **tooltip stylé au survol** listant qui a
   réagi (« X a réagi » / « X et Y ont réagi » / « X, Y et N autres ont réagi »).
6. **Présence en ligne** — suivi en mémoire des sockets par utilisateur ;
   `presence:state` (à la connexion) + `presence:update` (transitions 0↔1 socket).
   UI : pastille verte/grise sur les DM + statut dans l'en-tête.
7. **Indicateurs de saisie (typing)** — `typing {channelId}` relayé en
   `typing:update {channelId,userId}` aux autres du salon. UI : « X est en train
   d'écrire… » au-dessus du composer (throttle ~2s, expiration ~4s), et **avatar
   remplacé par « … »** dans la liste des DM quand l'autre tape.

## Fonctionnalités livrées — gestion des membres (mergées)

8. **Salon par défaut « Général »** — `Channel.isDefault` (unique). Créé au
   démarrage (`ensureDefaultChannel` dans index.js) ; tous les utilisateurs
   existants y sont ajoutés, et chaque nouvel inscrit aussi (route register).
9. **Rejoindre / parcourir les salons publics** — `GET /channels/public?q=`
   (publics non rejoints) + `POST /channels/:id/join`. UI : modale « Parcourir
   les salons » via le 🔍 de la section Salons.
10. **Gérer les membres** — ajouter (`POST /channels/:id/members`), voir/retirer
    (modale au clic sur « X membres » ; `DELETE /channels/:id/members/:userId`) et
    **quitter** un salon (`POST /channels/:id/leave`). Retirer/quitter sont
    interdits pour le salon par défaut. Émet `channel:removed` (+ socketsLeave) à
    l'utilisateur concerné. UI : bouton « + Membres » + « X membres » cliquable.
11. **UX modales** — toutes les modales se ferment au clic en dehors.

## Fonctionnalités livrées — extras messagerie (mergées)

12. **Emojis dans les messages** — bouton 😀 dans le composer (emoji-picker-react) ;
    l'emoji s'insère dans le texte. Ferme au clic extérieur.
13. **Indicateur de messages non lus** — `serializeChannel` expose `unread`
    (dernier message après le `lastReadAt` du membre, hors soi) ; suivi client en
    temps réel (message:new sur canal non actif → non lu, effacé à la sélection) ;
    sidebar en gras + pastille.
14. **DM de groupe** — `POST /channels/dm` accepte `userIds[]` : 2+ → conversation
    directe à 3+ membres, réutilisée si l'ensemble existe déjà ; affichée par les
    noms des participants joints (icône groupe, présence en 1-1 seulement).
15. **Planning DND** — `User.dndScheduleEnabled/dndStart/dndEnd` (HH:MM) +
    `POST /auth/dnd-schedule` ; `isUserDnd` gate les notifs (fenêtre ponctuelle OU
    plage quotidienne avec passage de minuit). ⚠ La plage utilise l'**heure du
    serveur** (pas le fuseau du client) — à affiner si besoin.

## Correctifs (mergés)

16. **Diffusion des membres à l'inscription** — `broadcastMembers` est désormais
    appelé après l'auto-ajout au salon par défaut dans `POST /auth/register` (était
    oublié ; les membres connectés voyaient un décompte de membres obsolète).

## Clients Web / Desktop / Mobile (mergés 2026-05-22)

- **Mobile (Expo) à parité complète avec le web** — refonte React Native autour d'un
  `ChatContext` (état + Socket.IO temps réel). Liste avec sections / non-lus / présence /
  typing / badges de groupe ; salon avec réactions / édition / suppression / threads /
  typing / planifiés ; gestion des membres, parcourir-rejoindre, DM de groupe, planning
  DND, EmojiPicker maison (sans dépendance native). `api.js` couvre tous les endpoints ;
  URL surchargée par `EXPO_PUBLIC_API_URL`. **Support Expo Web** ajouté
  (`react-native-web`) → l'app se lance et se teste dans un navigateur.
- **Desktop (Tauri) rebuildé en 0.2.0** — n'embarque que le bundle web (hérite de toutes
  les features). `dist/Chat_0.2.0_x64-setup.exe` reconstruit avec
  `VITE_API_URL=http://172.16.2.191:4000` (l'ancien défaut `.192` était faux). Build natif
  GNU + mingw-w64 (recette dans le README).
- **APK Android testée** — release APK standalone (Gradle, ABI x86_64), installée et
  lancée sur l'émulateur `alarm_dev` (Android 11), **login OK contre l'API Docker**
  (`10.0.2.2:4000`). ⚠ Le release bloque le HTTP en clair : `usesCleartextTraffic` requis
  pour un backend HTTP/LAN (ou HTTPS en prod).
- **Notifications push « si loin de l'ordi »** — sur mobile, push système uniquement
  quand l'app n'est pas active / le téléphone verrouillé, **et** que le web+desktop sont
  inactifs depuis ≥ 10 min, **et** que le compte n'est pas en DND. Serveur : modèle
  `PushToken`, `POST/DELETE /auth/push-token`, suivi `lastWebActivity` (sockets taggés par
  plateforme au handshake), `notifyMembers` → push Expo + purge des tokens invalides.
  Web/desktop : heartbeat `activity`. Mobile : `expo-notifications`. Gating vérifié côté
  serveur ; **livraison réelle = projectId Expo + FCM (`google-services.json`) à câbler**.

## Itération 2026-05-26 — tests, serveur configurable, fixes & v0.2.1 (mergés)

17. **Suite de tests anti-régression (PR #11)** — backend **Vitest** (70 tests : HTTP via
    `supertest` + temps réel via `socket.io-client` + unitaires crypto / `isUserDnd` + gating
    push avec `fetch` Expo mocké) contre un **Postgres jetable** (Docker port 5434, ou
    `TEST_DATABASE_URL` en CI) ; **E2E Playwright** (parcours web complet, stack isolé
    `docker-compose.e2e.yml`) ; **test de charge k6** (`load/k6/chat-load.js`, 150 VUs :
    montée 1 min / plateau 8 min 30 / descente 30 s, 100 chatters WS + 50 readers HTTP) ;
    **CI GitHub Actions** (backend + e2e sur PR) ; doc **`TESTING.md`**. `server/src/index.js`
    exporte désormais `createServer()` / `startServer()` (bootable en mémoire pour les tests).
18. **Adresse du serveur configurable au runtime (PR #12)** — champ « Adresse du serveur » +
    bouton « Tester » (`GET /health`) sur l'écran de connexion (web/desktop **et** mobile),
    persisté `localStorage` (`chat_api_base`) / `AsyncStorage`, utilisé pour le REST **et** le
    Socket.IO. **Build mobile public sans serveur baké** (`extra.API_URL=""`) → un installeur
    Store aléatoire ne peut pas rejoindre le serveur sans en connaître l'adresse.
19. **Synchro « lu » multi-appareils (PR #13)** — le serveur rediffuse `channel:read` à la
    room `user:<id>` (hors émetteur) ; web + mobile effacent leur badge non-lu en le recevant.
20. **Fix desktop — `WebView2Loader.dll` (PR #14)** — le build Tauri GNU lie cette DLL en
    dynamique ; embarquée via `bundle.resources` (committée dans `web/src-tauri/`), sinon l'app
    ne démarrait pas. Portable = `dist/Chat-portable.zip` (exe + DLL).
21. **Fix « lu » seulement au premier plan (PR #15) + release 0.2.1** — `channel:read` n'est
    émis que si la fenêtre est focus + visible (`isWindowFocused`) côté web/desktop ; sinon une
    instance **masquée** mais avec une conversation sélectionnée effaçait le non-lu sur toutes
    les autres. Desktop + APK rebuildés en **0.2.1** (`dist/Chat_0.2.1_x64-setup.exe`).
22. **Fix mobile — parité read-focus (2026-05-26)** — `ChannelScreen` n'émet `channel:read`
    (ouverture + réception) que si `AppState === "active"`, + rattrapage au retour au premier
    plan : même logique que le web, adaptée au cycle de vie mobile.
23. **Inscription sur invitation, admin-only (2026-05-26)** — fini l'inscription ouverte :
    `POST /auth/register` exige un `token` d'invitation valide (e-mail correspondant, non
    utilisé, non expiré). **Exception bootstrap** : le tout premier compte (base vide) est créé
    sans invitation et devient **admin** (`User.isAdmin`). Seuls les admins invitent :
    `POST /auth/invitations` (crée + envoie l'e-mail via **nodemailer**),
    `GET /auth/invitations` (liste), `GET /auth/invitations/:token` (public : valide + pré-remplit
    l'e-mail). L'e-mail contient un **lien** (`APP_URL/?invite=<code>`) **et** un **code**.
    Clients web/desktop + mobile : écran d'inscription avec code (pré-rempli depuis `?invite=` sur
    le web), e-mail en lecture seule issu de l'invitation, + modale admin « Inviter un utilisateur ».
    **Mailpit** (mail-catcher) ajouté au compose dev (SMTP `mail:1025`, UI http://localhost:8025) et
    lancé en test (globalSetup) ; les tests vérifient que l'e-mail d'invitation est capturé avec le code.
    `Invitation` model (`email`, `token` unique, `invitedBy`, `expiresAt`, `acceptedAt`).

## Itération 2026-05-28 — SMTP configurable, mot de passe oublié, page profil

24. **SMTP entièrement configurable via `.env` (Brevo-ready)** — `server/src/mail.js`
    accepte désormais `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`
    (SSL direct, p. ex. 465) et `SMTP_REQUIRE_TLS` (impose STARTTLS, p. ex. 587 pour Brevo).
    `docker-compose.yml` propage ces variables avec défauts vers Mailpit pour le dev — on bascule
    sur **Brevo** (ou n'importe quel SMTP) simplement en renseignant le `.env`. Doc complète
    dans [.env.example](.env.example) (bloc Brevo prêt à décommenter + exemples SendGrid / OVH / Gmail).
25. **Mot de passe oublié (réinit par e-mail)** — nouveau modèle `PasswordReset` (token unique,
    TTL 1 h, `usedAt` pour empêcher la réutilisation). `POST /auth/forgot-password` répond toujours
    **200** (pas d'énumération de comptes) ; si le compte existe, l'ancien jeton en attente est
    invalidé et un nouveau est envoyé par e-mail (`sendPasswordResetEmail`). `GET /auth/password-reset/:token`
    valide publiquement le code et renvoie l'e-mail **masqué** (`al***@…`) à afficher. `POST /auth/reset-password`
    consomme le code, change le mot de passe et **auto-login** (renvoie un JWT). UI web + mobile : nouveau
    mode « Mot de passe oublié ? » → demande, puis écran « Définir le mot de passe » (rempli depuis
    `?reset=<code>` sur le web pour cliquer sur le lien de l'e-mail).
26. **Page « Mon profil »** — `PATCH /auth/me` permet de changer le nom affiché et/ou le mot de
    passe ; tout changement de mot de passe **exige le mot de passe actuel** (defense-in-depth contre
    une session volée). UI : nouvelle entrée « Mon profil » dans le menu de la sidebar (web/desktop)
    et du menu trois points (mobile) → modale avec deux blocs (nom affiché / mot de passe). Mises
    à jour reflétées dans tout l'UI via `setUser`.
27. **Desktop + APK 0.3.0 (alpha-testing)** — `dist/Chat_0.3.x_x64-setup.exe` (NSIS) +
    `dist/Chat-portable.zip` (exe + WebView2Loader.dll) **et** `dist/Chat_0.3.x.apk` (~65 Mo)
    rebuildés avec toutes les features ci-dessus. Versions harmonisées partout
    (`tauri.conf.json`, `web/src-tauri/Cargo.toml`, `web/package.json`, `mobile/app.json`
    versionCode, `mobile/package.json`). Smoke-tests OK : desktop window handle non-zero +
    12 procs msedgewebview2 ; APK installé sur émulateur `alarm_dev` Android 11, lancement
    + PID vivant, `dumpsys` confirme versionName/versionCode. **Règle persistée
    en mémoire** : un rebuild APK ou desktop ⇒ on rebuild **les deux** pour garder l'alpha
    aligné, sauf demande explicite "uniquement ...".
29. **Propriétaire + panel d'administration (0.4.0)** — Nouveau rôle `User.isOwner`
    (un seul à la fois). Hiérarchie **owner > admin > membre** :
    - Owner : peut promouvoir/révoquer les admins, désactiver les admins, transférer la
      propriété (l'ancien owner reste admin). N'est jamais désactivable/révocable
      (`owner_protected`).
    - Admin : peut inviter, désactiver les membres simples (pas les autres admins).
    - Suppression d'utilisateur = **soft delete** (`User.status='disabled'`). Login refusé
      avec le même `invalid_credentials` (anti-énum) et `requireAuth` re-vérifie le status
      à chaque requête, donc les JWT actifs sont invalidés instantanément.

    Endpoints : `GET /auth/users` (admin), `PATCH /auth/users/:id` (`{isAdmin?, status?}`,
    permissions au niveau du champ), `POST /auth/transfer-ownership`. **`ensureOwner()`
    au démarrage** auto-promeut le plus ancien admin si la base n'a pas d'owner (migration
    silencieuse pour les déploiements pré-0.4.0).

    UI : modale **AdminPanelModal** (web/desktop) + **AdminPanelScreen** (mobile, stack
    navigation) — recherche par nom/username/email, badges rôle (Propriétaire/Admin/Membre)
    et status, actions contextuelles, confirmation modale pour désactivation et transfert.
    Entrée « Administration » dans le menu utilisateur, gated `isAdmin`.

    Tests : 12 nouveaux dans `test/http/admin-panel.test.js`. Suite à **106/106 verts**.

28. **UX bootstrap premier compte (0.3.1)** — `GET /health` expose `needsBootstrap`
    (`User.count() === 0`). L'écran de login (web + mobile) **probe `/health` dès qu'une
    adresse de serveur est saisie** (debounced) et, si la base est vide, affiche un encart
    « Premier démarrage 🎉 — créez le compte admin » à la place du lien trompeur « J'ai une
    invitation ». Dans le mode register, le champ « Code d'invitation » est masqué et le
    bouton devient « Créer le compte admin ». Plus besoin de connaître l'astuce du code
    d'invitation vide pour installer un nouveau serveur. Tests : 3 nouveaux tests
    `test/http/health.test.js` (suite à 94/94). APK et desktop rebuildés en 0.3.1.

## Itération 2026-05-29 — robustesse, recherche, réponses inline, notes perso (v0.5.0)

29. **Cleanup des fichiers orphelins (#26)** — suppression synchrone des blobs sur disque
    quand un message à PJ est supprimé (route message + scheduled), **+ sweep périodique**
    (`server/src/sweep.js`, toutes les heures, 1ʳᵉ passe à T+5 min) : blobs sans `Attachment`
    row > 1 h, et rows `messageId=null` > 24 h. Helpers `server/src/storage.js`.
30. **Pagination + recherche du panel admin (#27)** — `GET /auth/users?page=&pageSize=&q=`
    (pageSize clampé ≤ 100, `q` OR insensible sur displayName/username/email). Web « Voir plus »,
    mobile infinite-scroll, anti-stale-response.
31. **Chiffrement at-rest des fichiers (#28)** — uploads chiffrés AES-256-GCM
    (`[version][IV][ciphertext][tag]`, même clé que les bodies). `Attachment.encrypted` ;
    les blobs pré-existants restent servis en clair (rétro-compat). multer en mémoire.
32. **Recherche full-text Postgres (#29)** — `Message.searchableBody` (plaintext, mirroir du
    body chiffré) + index GIN `to_tsvector('french', …)` créé au démarrage (`ensureSearchIndex`).
    `GET /search?q=&channelId?=&limit?=` scopé aux memberships, snippet `<mark>` via `ts_headline`,
    ranking `ts_rank`. UI : modale web (Cmd/Ctrl+K + 🔍 sidebar), écran mobile (🔍 header).
    ⚠ Compromis acté : exclut un futur E2E sur les mêmes canaux.
33. **Réponses inline « Discord/Messenger » (#31)** — abandon du panneau Thread Slack. Les
    réponses vivent désormais **dans la timeline** avec une bulle de citation (auteur + extrait)
    cliquable au-dessus du message. `serializeMessage` embarque `parent {id, author, body}` ;
    `GET /channels/:id/messages` ne filtre plus `parentId=null` ; `message:send` émet toujours
    `message:new` (plus de `thread:reply`) ; endpoint `/thread` supprimé. Bandeau « ↩ Réponse à »
    au-dessus du composer (web + mobile).
34. **Auto-DM « notes pour soi » (#32)** — un DM avec soi-même (canal à 1 membre) sert de
    bloc-notes permanent. `POST /channels/dm` accepte `userIds:[self]`/`[]`. UI : « 📝 Mes notes »
    dans NewDm + icône dédiée dans la sidebar. Checkboxes **mutuellement exclusives** : soi-même
    OU les autres, jamais les deux.

Tests backend à **128/128 verts**. Desktop + APK rebuildés en **0.5.0** (versionCode 6).

## Itération 2026-05-29 (bis) — Markdown + retrait des serveurs bakés (v0.5.1)

35. **Rendu Markdown (GFM) des messages** — les bodies sont saisis en texte brut et
    **interprétés en Markdown à l'affichage** (gras/italique, code inline + blocs avec
    coloration syntaxique, listes, liens, citations, tables, barré, task-lists). Web/desktop :
    `react-markdown` + `remark-gfm` + `rehype-highlight` (`web/src/components/MessageMarkdown.jsx`,
    thème highlight.js scoped `.md-body` dans `styles.css`). Mobile : `react-native-markdown-display`
    (`mobile/src/components/MessageMarkdown.js`, blocs de code monospace sans coloration par
    langage). **Aucun HTML brut rendu → pas de XSS** ; liens ouverts en nouvel onglet / navigateur
    système. Le rendu ne s'applique qu'à la timeline ; les aperçus (citation de réponse, sidebar,
    notifications, recherche) restent en texte brut. Pas de changement serveur (le `body` stocké
    EST la source Markdown ; la recherche full-text marche sur cette source).
36. **Retrait des serveurs bakés dans les builds (desktop + APK)** — `web/src/api.js` :
    le défaut `localhost:4000` ne s'applique plus qu'en **dev** (`import.meta.env.DEV`) ;
    un build de prod **sans** `VITE_API_URL` part avec un serveur **vide**, forçant la saisie
    de l'adresse sur l'écran de connexion. L'installeur desktop 0.5.1 est désormais buildé **sans**
    `VITE_API_URL` (plus d'IP LAN `172.16.2.191` bakée). L'APK était déjà sans serveur baké
    (`extra.API_URL=""`) — inchangé, confirmé. Le web servi par Docker garde son `VITE_API_URL`
    baké (LAN), inchangé.

E2E web étendu (assertions Markdown `<strong>`/`<code>`, survit au reload). Desktop + APK
rebuildés en **0.5.1** (versionCode 7).

39. **Version checker in-app (bannière de MAJ)** — le serveur expose `GET /version`
    `{version, downloadUrl}` (piloté par les env `CLIENT_VERSION` / `DOWNLOAD_URL` ; défaut =
    version du `server/package.json`, basse → checker inactif tant que non configuré). Chaque
    client embarque sa version au build (web/desktop via `__APP_VERSION__` injecté par Vite ;
    mobile via `Constants.expoConfig.version`) et la compare à celle du serveur **au démarrage,
    au focus, et toutes les 15 min**. Si une version plus récente est annoncée, une bannière
    apparaît : **web → « Rafraîchir »** (`location.reload`), **desktop (Tauri) → « Télécharger »**
    (ouvre `downloadUrl` = page Releases), **Android → bannière d'info seule** (sans action, par
    décision produit). Comparaison semver maison (`version.js`, suffixe `-rc` ignoré), bannière
    masquable par version. Pour tester : déployer le serveur avec `CLIENT_VERSION=<version publiée>`
    > version du client ouvert. Tests : +2 `test/http/version.test.js` (suite à 132/132).

38. **Pipeline de release automatisé (CI sur tag `v*`)** — nouveau
    [`.github/workflows/release.yml`](.github/workflows/release.yml) : push d'un tag `v*` →
    `test` (réutilise `tests.yml` via `workflow_call`) → `release` (release **draft** + validation
    que les 5 fichiers de version == tag) → `desktop` (`windows-latest`, **MSVC** via
    `tauri-apps/tauri-action`, sans `VITE_API_URL`) **et** `android` (`ubuntu-latest`, `expo prebuild`
    + APK **signée upload-keystore**) en parallèle → `publish` (draft → live). Les deux binaires sont
    attachés à la Release ; **on ne committe plus `dist/`** (gitignoré). Signature Android via le
    config-plugin [`mobile/plugins/withReleaseSigning.js`](mobile/plugins/withReleaseSigning.js)
    (`signingConfig release` gardé par `hasProperty`, fallback debug en local) + `app.config.js`
    (injecte versionName/versionCode depuis le tag) + `usesCleartextTraffic` via `expo-build-properties`.
    versionCode dérivé du semver (monotone). 4 secrets GitHub à créer (keystore base64 + mots de passe +
    alias). Cleanup : `WebView2Loader.dll` + `bundle.resources` retirés (MSVC lie en statique),
    `Cargo.lock` désormais committé. **Les builds locaux GNU sont dépréciés** au profit de la CI.
    Dry-run config-plugin validé en local (signingConfig release injecté, cleartext OK).

37. **Fix : serveur `10.0.2.2:4000` baké dans l'APK (v0.5.2)** — bug remonté par l'alpha :
    une APK fraîchement installée affichait `http://10.0.2.2:4000` pré-rempli dans le champ
    serveur, malgré `app.json extra.API_URL=""`. **Cause racine** : le défaut runtime mobile vient
    de `Constants.expoConfig.extra.API_URL`, lu depuis `android/.../assets/app.config` **figé au
    build** — pas de `app.json` directement ni du bundle JS. Le sync robocopy **exclut `android/`**
    et la tâche Gradle `createExpoConfig` restait `UP-TO-DATE`, donc cet `app.config` datait d'un
    prebuild **antérieur à PR #12** (quand `extra.API_URL` valait encore `10.0.2.2`). Invisible sur
    l'émulateur (où `10.0.2.2` fonctionne), visible sur un vrai téléphone. **Fix** : `gradlew clean`
    avant `assembleRelease` pour régénérer `app.config` depuis l'`app.json` courant ; vérification
    par `unzip -p app-release.apk assets/app.config | grep API_URL` → `""`. Desktop + APK rebuildés
    en **0.5.2** (versionCode 8, règle pair). Le desktop n'était pas affecté (jamais de `10.0.2.2`,
    et `172.16.2.191` déjà retiré en 0.5.1).

## Événements Socket.IO (catalogue)

_Relu sur le code le 2026-10-29 (1.6.0)._

- Client → serveur : `channel:join`, `channel:read`, `channel:unread`, `message:send`
  (`{channelId, body?, attachmentIds?, scheduledAt?, parentId?}`), `typing {channelId}`.
  Handshake : `auth.platform` (`web`/`desktop`/`mobile`). _(Le heartbeat `activity` / `away`
  et la sonde `presence:probe` ont disparu avec le gating de présence en 1.4.6.)_
- Serveur → client : `message:new` (les réponses incluses, avec `parent` pour la
  citation inline — plus de `thread:reply` depuis v0.5.0), **`message:system`** (messages de
  service, 1.6.0 — jamais notifiés ; un client antérieur ne l'écoute pas), `message:updated`,
  `message:deleted`, `message:hidden` (« Supprimer pour moi », aux appareils de l'utilisateur),
  `reaction:update`, `channel:created` (`addedBy` quand quelqu'un vous ajoute), `channel:updated`,
  `channel:removed` (`reason` `left`/`removed`/`deleted`, `by`, `channelName`), `channel:hidden`
  (conversation directe masquée ou revenue), `channel:members` (`adminIds` depuis la 1.6.1), `notification`,
  `presence:state` / `presence:update` (pastilles « en ligne »), `typing:update`,
  **`channel:read`** / **`channel:unread`** (rediffusés aux autres appareils du même utilisateur
  pour synchroniser les non-lus), `claude:progress` (étape en cours de l'expert),
  `session:revoked` (compte désactivé), `user:deleted` (compte purgé).

## Décisions notables

- **Auteur uniquement** pour éditer/supprimer/répondre/réagir n'est pas restreint
  (réagir & répondre ouverts à tous ; éditer/supprimer = auteur). Rôle **admin minimal**
  introduit (`User.isAdmin`, 1er compte bootstrap) uniquement pour gérer les invitations.
- **Réponses inline à plat** (modèle Discord/Messenger depuis #31) : on peut répondre à
  **n'importe quel** message livré du salon, **y compris une autre réponse**. La citation
  reste sur **un seul niveau** (on n'affiche que le message cité, jamais sa propre citation),
  donc pas d'imbrication. _(Avant le fix v0.5.2-bis, répondre à une réponse était refusé avec
  `invalid_parent` — reliquat du modèle Slack-threads.)_
- **Mobile (Expo)** désormais à parité complète avec le web (réactions, présence,
  typing, threads, gestion des membres, DM de groupe, planning DND, push).
- Présence & typing : état **en mémoire** (perdu au redémarrage serveur, OK pour ce stade).

## Limites connues / pistes

- Suppression d'un message avec PJ : lignes `Attachment` supprimées en cascade,
  mais **fichiers orphelins** sur disque.
- Sécurité (mise de côté pour l'instant) : `JWT_SECRET` à 30j sans refresh, CORS `*`,
  pas de HTTPS, `prisma db push` au démarrage. **Inscription sur invitation** + **mot de passe
  oublié** + **profil** désormais en place ; **SMTP entièrement configurable** (Brevo, etc.).
  Reste : HTTPS. **iOS** : `app.json` `ios.infoPlist.NSAppTransportSecurity.NSAllowsArbitraryLoads=true`
  (autorise le HTTP en clair, nécessaire pour le serveur dev/LAN configurable) — à durcir
  (HTTPS) avant une publication App Store. Voir le README pour le détail.
- **Mobile** : envoi de **pièces jointes** non porté (l'affichage marche ; l'upload
  demande un picker natif). Build Android à faire hors d'un chemin avec espace ; l'APK
  release est signée avec la **clé debug** (à remplacer par une vraie clé pour distribuer).
- **Notifications push** (livrées — voir plus haut) : reste à câbler côté infra un
  **projectId Expo + FCM** (`google-services.json` + `android.googleServicesFile`) pour
  la livraison réelle sur device, et `usesCleartextTraffic` (ou HTTPS) pour joindre l'API.

## Itération 2026-06-10 — Pivot PWA + responsive web

**Pivot stratégique iOS** (cf [`memory/project_pwa-pivot.md`](.) et conversation du 2026-06-10) :
abandon des builds natifs iOS (Xcode 26 exigé par Apple = arm64-only = incompatible
avec la Mac VM x86_64). **Les utilisateurs iPhone passent par la PWA installée via
Safari → "Ajouter à l'écran d'accueil"** plutôt que par TestFlight.

40. **PWA core + iOS support (#46)** — Le client web est désormais une PWA installable :
    `vite-plugin-pwa` en mode `injectManifest`, manifest web auto-généré au build
    (`name`, `short_name`, `start_url`, `display: standalone`, `theme_color: #3F0E40`).
    Icônes PNG générées sans dépendance externe par `web/scripts/generate-icons.cjs`
    (encodeur PNG zlib + CRC32) : `icon-192`, `icon-512`, `icon-512-maskable`, `badge-72`.
    `index.html` reçoit les meta iOS standalone (`apple-mobile-web-app-capable`,
    status bar `black-translucent`, `apple-touch-icon`, `theme-color`, viewport
    `viewport-fit=cover` pour le notch). Service worker dans `web/src/sw.js` :
    handler `push` défensif (parsing JSON → text → fallback, `showNotification`
    inconditionnel — silence-push = SW révoqué sur iOS), handler `notificationclick`
    qui focus une fenêtre existante OU `openWindow` avec workaround Cache Storage
    pour le bug WebKit "kill-app perd targetUrl" (le SW stocke l'URL cible dans
    une Cache Storage, le client la consomme au prochain boot via `pwa.js`).
    `web/src/pwa.js` orchestre côté client : registration SW, subscription push
    (resubscribe robuste au focus, gère `pushsubscriptionchange`), dispatch des
    messages SW vers la fenêtre. Sidebar expose "🔔 Activer les notifications"
    (idempotent) et "📱 Installer l'application" (déclenche `beforeinstallprompt`
    sur Chrome/Edge ; iOS Safari n'a pas d'événement, l'utilisateur fait Partager
    → Ajouter à l'écran d'accueil manuellement).

41. **Web Push backend (VAPID + endpoints) (#46)** — Nouveau modèle Prisma
    `WebPushSubscription` (endpoint unique par navigateur, `p256dh`, `auth`, `userAgent`
    optionnel). `server/src/webpush.js` charge ou génère les clés VAPID au démarrage,
    persistées dans `/data/meta/vapid.json` (volume Docker `server-meta`), surchargeables
    par les env `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`. Trois nouveaux
    endpoints : `GET /auth/web-push/vapid-public-key` (public, le SW en a besoin pour
    `pushManager.subscribe`), `POST /auth/web-push/subscribe` (upsert par endpoint, gère
    `oldEndpoint` pour rotation), `DELETE /auth/web-push/subscribe`. `notifyMembers`
    dans `socket.js` envoie **EN PLUS** des Expo pushes aux web-pushes, avec le même
    gating (DnD + web/desktop idle ≥ 10 min). Auto-cleanup sur 404/410 dans `sendWebPush`.
    Volume Docker `server-meta:/data/meta` ajouté à `docker-compose.yml`. `.env.example`
    documenté avec bloc VAPID prêt à décommenter (rotation, partage entre instances).

42. **Responsive web (mobile-first) (#46)** — L'app web fonctionne désormais sur
    smartphone, tablette et desktop. Approche : sur mobile (`<md=768px`), un seul
    écran à la fois (Sidebar OU ChannelView), commuté par `activeChannelId` ; sur
    tablette+ (`md+`), les deux côte à côte comme avant. **Aucun useMediaQuery / JS** —
    Tailwind `hidden md:flex` et `flex md:hidden` font tout le travail.
    `App.jsx` enveloppe Sidebar et ChannelView dans des divs responsive et passe
    `onBackToList` à ChannelView. ChannelView affiche un bouton retour `←` dans
    son header en mobile uniquement (`md:hidden`, touch target 44×44). Sidebar
    devient `w-full md:w-72`, items avec padding `py-2.5 md:py-1.5` pour respecter
    les touch targets Apple HIG. Les 11 modales (NewChannel, NewDm, Members,
    AddMembers, Browse, Profile, Invite, Dnd, Search, AdminPanel, Preferences)
    passent en **plein écran sur mobile** (`place-items-stretch` + `w-full h-full`
    + `rounded-none`) et **carte centrée sur sm+** (rounded-xl + max-w-md/lg/2xl).
    Composer reçoit `safe-area-inset-bottom` (iPhone home indicator).

**Tests :** la suite backend (push gating, etc.) reste verte — le test de push mock
le `fetch` global (Expo) qui est inchangé ; l'extension web push est silencieuse
quand aucune `WebPushSubscription` n'existe dans le test DB. `prisma db push` du
globalSetup crée automatiquement la nouvelle table.

**Limites connues / à durcir avant prod :**
- Le service worker précache l'app shell (`workbox-precaching`). En dev (`vite dev`)
  Workbox tourne via `devOptions.enabled` — peut être bruyant à invalider si on
  itère sur le SW lui-même. Préférer `vite build && vite preview` pour valider.
- Sur **Safari iOS**, web push nécessite que l'utilisateur **installe la PWA**
  d'abord ("Ajouter à l'écran d'accueil"). Sinon `Notification.permission` n'est
  même pas exposé. Le bouton "🔔 Activer les notifications" ne s'affiche pas dans
  Safari normal (faute de support) — c'est attendu.
- **HTTPS requis** côté production : Safari refuse `serviceWorker.register` en HTTP
  hors localhost. Le dev se fait via ngrok ou `mkcert` (voir TESTING.md).

43. **Remontée de bug + logs de diagnostic (web/PWA/desktop + mobile)** — Deux
    fonctionnalités jumelles : un buffer de logs client et un formulaire « Signaler
    un bug » qui le consomme. Stockage **DB uniquement** (pas de mailer) — choix
    assumé ; la consultation se fait dans l'Administration (sinon les rapports
    tomberaient dans un trou noir).
    - **Serveur** : modèle Prisma `BugReport` (`userId?` en `onDelete: SetNull` pour
      ne pas perdre un rapport quand l'auteur est supprimé ; `diagnostics Json?`,
      `logs String?`). Routeur `server/src/routes/bugReports.js` : `POST /bug-reports`
      (tout utilisateur authentifié), `GET` (admin, paginé + filtre `status` +
      `openCount`), `PATCH /:id` (statut open/closed), `DELETE /:id` (admin). Caps
      serveur (message 5 KB, logs 100 KB, diagnostics JSON 20 KB → tronqué en
      `{truncated:true}`). 10 tests Vitest (suite 140 → 150).
    - **Buffer de logs** (`logbuffer.js`, un par plateforme) : ring de 300 lignes,
      capture `console.warn/error` + erreurs globales (`window.onerror` /
      `unhandledrejection` web, `ErrorUtils` RN) + breadcrumbs applicatifs (socket
      connect/disconnect/erreur, erreurs API method+path+status, login). En-tête
      diagnostic (version, plateforme, URL serveur, user, état socket, notifs,
      écran, locale/device). **Aucun contenu de message** — événements et IDs
      uniquement. Contexte (serverUrl/user/socket) injecté via `setLogContext` pour
      éviter les imports circulaires (le buffer n'importe pas `api.js`/`version.js`).
    - **UI** : entrée « 🐞 Signaler un bug » dans le menu utilisateur (universelle)
      → modale description + case « joindre les logs » (avec aperçu de ce qui part)
      + boutons « Copier les logs » (presse-papier ; `expo-clipboard` sur mobile) et
      « Télécharger .txt » (web). Version + plateforme **toujours** jointes ; logs
      détaillés seulement si la case est cochée (transparence/RGPD).
    - **Consultation admin** : web → sélecteur d'onglets « Utilisateurs / Rapports
      de bug » dans `AdminPanelModal` ; mobile → écran `BugReports` (menu admin).
      Filtre ouverts/tous, détail dépliable (message + diagnostics + logs), marquer
      résolu / rouvrir, supprimer (avec confirmation).
    - **Dépendance** : `expo-clipboard ~6.0.3` ajoutée côté mobile (version pinnée
      SDK 51 via `bundledNativeModules.json`).
    - Aucun bump de version ni release (règle no-auto-release) ; `prisma db push` du
      boot crée la table `BugReport` automatiquement.

44. **Preview + téléchargement des pièces jointes (web/PWA/desktop + mobile)** —
    Cliquer une PJ ouvrait un onglet/navigateur sur l'URL interne du serveur ;
    désormais ça ouvre une **modale de preview avec bouton télécharger**. _Note :
    le chiffrement at rest des PJ était **déjà** en place (AES-256-GCM dans
    `cryptoFile.js`, flag `Attachment.encrypted`, déchiffrement à la volée au
    download) — rien à refaire de ce côté._
    - **Serveur** : `GET /uploads/:id` accepte `?download=1` →
      `Content-Disposition: attachment` (au lieu d'`inline`) pour forcer un vrai
      téléchargement avec le bon nom de fichier ; sans le paramètre, l'inline
      permet à `<img>/<video>/<iframe>` de prévisualiser. Test ajouté (suite 150 → 151).
    - **Web/PWA/desktop** : `AttachmentModal.jsx` (lightbox plein écran) prévisualise
      image / vidéo (`<video controls>`) / audio / PDF (`<iframe>`) ; types non gérés
      → carte « aperçu indisponible » + bouton. Téléchargement : web via une ancre
      vers `?download=1` ; desktop via le plugin opener (sinon la webview Tauri avale
      la navigation, cf #43). `ChannelView` ouvre la modale au clic au lieu de
      `<a target="_blank">`.
    - **Mobile (Android)** : `AttachmentModal.js` — image (`<Image>`) et vidéo
      (`expo-av <Video>`) en preview in-app, audio via les contrôles natifs ;
      PDF/autres → téléchargement (`expo-file-system`) puis partage/ouverture via
      l'OS (`expo-sharing`), la WebView Android ne rendant pas les PDF inline.
      `MessageItem` ouvre la modale au lieu de `Linking.openURL`.
    - **Dépendances mobiles** : `expo-av ~14.0.7`, `expo-file-system ~17.0.1`,
      `expo-sharing ~12.0.1` (pins SDK 51) → APK à rebuild à la prochaine release.
    - Aucun bump de version ni release (règle no-auto-release).

45. **Sélecteur de GIF (GIPHY) — web/PWA/desktop + mobile)** — Bouton GIF dans le
    Composer → recherche/tendances → clic envoie le GIF. Un GIF = une pièce jointe
    `image/gif`, donc réutilise tout le pipeline (chiffré at rest + rendu inline +
    modale de preview). **Provider : GIPHY** ; **stockage : ré-hébergement chiffré**
    (le GIF choisi est téléchargé puis stocké comme attachment — les destinataires
    ne touchent jamais le CDN GIPHY, pas de lien mort).
    - **Serveur** : `routes/gifs.js` — `GET /gifs/search?q=&pos=` (proxy GIPHY, clé
      `GIPHY_API_KEY` **lue côté serveur uniquement**, rating `GIF_RATING` ; `q` vide
      = tendances), `POST /gifs/import {url}` (⚠️ **anti-SSRF** : URL restreinte aux
      hôtes `*.giphy.com` + https, cap 25 Mo, content-type image/*), `GET /gifs/config`.
      L'import réutilise `storeEncryptedAttachment` (extrait de `uploads.js` →
      source unique pour upload + GIF). 6 tests Vitest (auth, SSRF, not_configured,
      search & import mockés) ; suite 151 → 157.
    - **Web/PWA/desktop** : `GifPicker.jsx` (popover : recherche debouncée + grille
      masonry de miniatures GIPHY + « Powered by GIPHY » + pagination). Bouton GIF
      dans `Composer` → au clic, `importGif(fullUrl)` puis envoi immédiat
      `{ body:"", attachmentIds:[id] }` (UX GIF classique, ne touche pas au texte en cours).
    - **Mobile (Android)** : `GifPicker.js` (modal plein écran, grille FlatList).
      Bouton GIF dans le Composer (qui était text-only) → import + `onSend` immédiat.
      **`expo-image`** (`~1.13.0`, pin SDK 51) remplace `<Image>` RN dans
      `MessageItem` + `AttachmentModal` pour **animer les GIF sur Android** (Fresco
      core ne les anime pas).
    - **Config** : `GIPHY_API_KEY` + `GIF_RATING` dans `.env.example` + `docker-compose.yml`.
      Sans clé → recherche désactivée proprement (« non configuré »).
    - APK à rebuild à la prochaine release (`expo-image`). Aucun bump de version ni release.

46. **Fix : staleness du service worker sur desktop (Tauri)** — Après install de la
    0.6.0, le desktop montrait encore l'ancien front (pas de bouton GIF + bannière
    de MAJ) ; un Ctrl+F5 corrigeait. Cause : la webview Tauri enregistrait le
    **service worker de la PWA**, qui précache l'app shell et continue de le servir
    après mise à jour (même classe de bug que le « Rafraîchir » web, #64, mais sans
    refresh facile). Le desktop n'a aucun besoin du SW (front embarqué en local,
    notifs via Tauri). Fix dans `pwa.js` : `ensurePwaReady()` **n'enregistre jamais**
    le SW sous `isTauri()` et **purge** tout SW + Cache Storage existant
    (`teardownServiceWorker`) pour soigner les installs déjà touchées. Web/PWA (vrai
    navigateur, iOS A2HS) inchangés. `injectRegister: false` côté vite-plugin-pwa →
    gater ce seul point suffit. Transition : sur la 1ʳᵉ build avec ce fix, un dernier
    Ctrl+F5 charge le code de purge, puis le SW disparaît définitivement.

## Itération 2026-06-17 — correctifs 0.6.1 (GIF, bannière de MAJ)

47. **GIF « server_error » à l'envoi** — envoyer un GIF renvoyait `server_error`. Cause :
    le client lisait `att.id` (undefined) au lieu de `att.attachment.id` dans la réponse
    `importGif`, et Prisma plantait sur un `where id in [undefined]`. Fix : les Composer web +
    mobile destructurent `{ attachment }` et utilisent `attachment.id` ; + garde serveur dans
    `message:send` (sanitisation des `attachmentIds` → ne garde que des ids string non vides).
    Découvert via un test de repro (qui passait, car il utilisait le bon chemin).
48. **Bannière de MAJ en bas sur mobile** — sur web/PWA mobile, la bannière « Nouvelle
    version » masquait le header ; repositionnée en bas (`order-last md:order-none` + safe-area).
    Le bouton « Rafraîchir » fait un **hardReload** (purge des Cache Storage + `SKIP_WAITING`
    du SW) pour ne pas re-servir l'app shell précachée (sinon la bannière revenait en boucle).

## Itération 2026-06-22 — fiabilité push PWA, badge tray, install PWA, CI allégée (0.6.2)

49. **iOS web push — `VAPID_SUBJECT` réel** — un compte sur iOS + Android ne recevait le push
    que sur Android. Cause : `VAPID_SUBJECT` au défaut `mailto:admin@murgat-chat.local` ;
    Apple (`web.push.apple.com`) **valide le claim `sub` du JWT VAPID et rejette** un sujet
    non routable (FCM l'ignore → Android marchait). Fix : `VAPID_SUBJECT` = vraie adresse
    (`mailto:lesfontaines@charlesmurgat.com`) + restart serveur. **Pas de re-souscription** —
    le sujet est signé à l'**envoi**, pas à la souscription ; ne pas toucher aux clés VAPID.
50. **Fiabilité du push PWA (#72)** — le push pouvait mettre jusqu'à 10 min à reprendre après
    mise en arrière-plan du téléphone. La fenêtre « away » de `webDesktopInactive` passe de
    **10 min à ~150s** (`AWAY_AFTER_MS`) : c'est ce fallback qui relance vraiment le push pour
    un téléphone fraîchement backgroundé (le signal « away » du PWA n'est pas fiable, l'OS
    suspend le JS avant le flush). Côté client, **re-souscription au retour au premier plan**
    (`resubscribeIfNeeded` dans `pwa.js`) si l'abonnement a expiré/été élagué.
51. **Badge non-lu sur l'icône du tray — desktop (#74)** — un point rouge est peint sur
    l'icône du tray Tauri à la réception d'un message (fenêtre non focus), effacé au retour du
    focus. Pur Rust (disque RGBA peint sur l'icône par défaut, pas de second asset), via une
    commande `set_tray_badge` invoquée depuis le front (no-op web/PWA).
52. **Bannière « Installer la PWA » — mobile web (#73)** — sur navigateur mobile (hors Tauri,
    hors PWA déjà installée), une bannière dismissible en bas invite à installer la PWA
    (Android : bouton via `beforeinstallprompt` ; iOS Safari : instructions Partager → Ajouter
    à l'écran d'accueil). Dismiss persisté en `localStorage`.
53. **CI de release allégée — plus d'APK (#75)** — le job `android` est retiré de
    `release.yml` (mobile = PWA-only depuis le pivot) → release plus rapide. La release ne
    build plus que l'installeur desktop ; la validation de version ne vérifie plus que les **3
    fichiers web/desktop** (`web/package.json`, `tauri.conf.json`, `Cargo.toml`).

## Itération 2026-06-23 — notifs desktop, dernière conversation, recherche unifiée, install & auto-update (0.6.3 + 0.6.4)

54. **Fix présence desktop « tray » — notifs (0.6.3, #78)** — diagnostiqué via un log serveur
    (`[push] notifying 0 native + 1 web for 1 away user(s)` sur une conv à 3 membres tous
    masqués dans le tray). **Cause racine commune** : une fenêtre Tauri masquée dans le tray
    garde `document.visibilityState='visible'` ET `document.hasFocus()=true`. Deux symptômes :
    (1) le heartbeat `activity` continuait d'annoncer le desktop « actif » → la passerelle away
    (par utilisateur) **coupait le push vers le téléphone du même compte** ; (2)
    `isWindowFocused()` renvoyait `true` → `onNotif` supprimait **toast ET point rouge**
    (« rien du tout, même pas le point rouge »). Fix : suivi de l'état natif réel
    (`isVisible`/`isMinimized`/`isFocused` + `onFocusChanged`, poll 20s de secours) dans
    `desktop.js`, exposé via `isAppHidden()` (pilote le heartbeat) et un `isWindowFocused()`
    **Tauri-aware** ; capabilities `core:window:allow-is-visible/-is-minimized/-is-focused`.
    Navigateur/PWA inchangés (Page Visibility API). **Bug latent**, pas une régression. En
    prime : init notifs Windows plus robuste (ne capitule plus si la permission se lit « non
    accordée » — faux négatif fréquent sous Windows). Validé en live (build DevTools).
55. **Réouverture sur la dernière conversation (0.6.3, #77)** — tous les clients rouvrent sur
    la dernière conversation **vue** au lieu du premier salon. `activeChannelId` persisté en
    `localStorage` par utilisateur (`murgat:lastChannel:<userId>`), restauré au chargement s'il
    existe encore (sinon premier salon). Un deep-link de notif (`?channel=`) reste prioritaire.
56. **Recherche unifiée (« quick switcher ») + retrait de la recherche de messages (0.6.4, #80)**
    — un **seul champ** en haut de la sidebar remplace les boutons parcourir-salons +
    nouveau-salon + nouveau-DM. Vide → listes normales ; en tapant → résultats groupés : vos
    conversations (switch), salons publics à rejoindre, personnes (→ DM direct), et actions
    « Créer le salon … » (ouvre le formulaire **pré-rempli**) / « Nouveau groupe ». **Insensible
    aux accents** (« gen » trouve « Général »). Nouveau `QuickSwitcher.jsx`. La **recherche de
    messages est retirée** (bouton 🔍 + raccourci Ctrl/Cmd+K + `SearchModal` supprimés ;
    `BrowseChannelsModal` aussi, fondu dans la recherche) — la route backend `/search` est
    laissée en place (inoffensive). E2E ajusté (création de salon via la recherche). Validé en
    live contre le stack.
57. **Bouton retour du téléphone → liste (0.6.4, #80)** — sur mobile/PWA, le bouton retour
    système quand on est sur une conversation la **ferme** (réaffiche la liste) au lieu de
    quitter l'app, via un sentinel History (push à l'ouverture d'une conversation, `popstate` →
    désélection). No-op en layout desktop/tablette (2 volets). Le bouton retour in-app passe
    par le même `history.back()` pour rester synchro.
58. **Installation tous-utilisateurs / TSE (0.6.4, #83)** — NSIS `installMode: "both"` dans
    `tauri.conf.json` : l'installeur laisse choisir « Moi seul » (per-user, sans admin) ou
    « Tous les utilisateurs » (perMachine, élévation) — pour un usage Terminal Server (RDS).
59. **Auto-updater desktop signé (0.6.4, #83)** — plugin **updater Tauri** : au lancement,
    l'app interroge `latest.json` (GitHub Releases, endpoint `/releases/latest/download/latest.json`),
    télécharge la version **signée**, l'installe et relance. Config : `bundle.createUpdaterArtifacts`
    + `plugins.updater` (endpoint + `pubkey`) ; plugins Rust `tauri-plugin-updater` +
    `tauri-plugin-process` ; capabilities `updater:default` + `process:allow-restart` ; deps JS
    `@tauri-apps/plugin-updater` + `plugin-process`. La bannière de MAJ **desktop installe** en
    place (download → install → relaunch) au lieu d'ouvrir un lien ; le web/PWA garde
    « Rafraîchir ». `release.yml` + `desktop-installer.yml` signent via le secret
    **`TAURI_SIGNING_PRIVATE_KEY`** (clé privée **hors repo** : `~/.tauri/murgatchat_updater.key`,
    **à sauvegarder** — la perdre casse l'auto-update des installs existantes ; clé publique
    committée dans `tauri.conf.json`). ⚠️ `createUpdaterArtifacts` ⇒ **tout** build desktop
    (y compris le test) exige le secret. MAJ auto **fluide pour les installs per-user** ;
    **perMachine/TSE** (Program Files) demande l'admin → MAJ gérées centralement par l'admin.
    **Vers l'avant uniquement** : 0.6.4 = dernière install manuelle, puis 0.6.4 → 0.6.5+
    automatique. `latest.json` de la release vérifié valide + signé.

## Itération 2026-06-23 (suite) — installeur TSE, fixes UX, pipeline support Claude (0.6.5)

60. **Installeur : force-kill toutes les sessions avant (ré)install (#85)** — sur Terminal
    Server (RDS), l'app autostart + se cache dans le tray dans **chaque** session **et**
    intercepte la fermeture (se cache au lieu de quitter), donc le « close » gracieux de
    l'installeur était ignoré et les instances verrouillaient les fichiers → (ré)install
    impossible. Hook NSIS (`web/src-tauri/installer-hooks.nsh` via
    `bundle.windows.nsis.installerHooks`) qui `taskkill /F /IM chat-desktop.exe` en
    `PREINSTALL` **et** `PREUNINSTALL`. Install perMachine = élevé → atteint **toutes les
    sessions** ; `/F` passe outre le hide-to-tray ; **pas de `/T`** (ne pas tuer le setup
    enfant d'une auto-MAJ per-user). ⚠️ Le process est **`chat-desktop.exe`** (nom du package
    Cargo, **pas** le `productName` « Chat » — `taskkill /IM Chat.exe` ne matchait rien). Le
    hook vivant dans l'installeur, il ferme **aussi les versions antérieures** déjà lancées.
61. **Fixes UX — trim login, menu, notes perso (#87)** — (1) **trim** des identifiants
    login/inscription côté client (`Login.jsx`) **et** serveur (`.trim()` Zod sur
    register/login/profil → couvre web + mobile ; le **mot de passe n'est pas trimé**, espaces
    significatifs) ; (2) le **menu utilisateur** (clic sur le nom) se ferme au **clic en
    dehors** (backdrop invisible, comme les modales) ; (3) **« Mes notes »** (DM avec
    soi-même) de nouveau accessible — perdu quand la recherche unifiée a remplacé la modale
    DM, ré-ajouté comme action **📝 Mes notes** dans la section « Créer » de la recherche.
62. **Pipeline support « Claude in-app → issue → dev → PR → revue » (#86)** — chaîne complète
    signalement→correctif pilotée par Claude, avec **gates humains**. (1) **Conversation de
    support in-app** : « 🐞 Signaler un bug » ouvre un chat avec Claude (côté serveur, clé
    jamais exposée ; le diagnostic plateforme/version/logs est injecté dans le *system prompt*)
    → à la finalisation (outil `submit_ticket`), crée le `BugReport` **+ une issue GitHub** ;
    **repli** sur l'envoi direct si le chat est indispo. (2) **Triage/classification**
    (`claude-triage.yml`) → labels `domaine:*`/`sévérité:*` + `à-valider`, puis **stop** (pas
    de fix auto). (3) **Validation humaine** : le label `claude:fix` autorise le dev. (4)
    **Dev sur runner self-hosted** (`claude-fix.yml`, `runs-on: [self-hosted, murgatchat]`) →
    Claude code, pousse, ouvre la **PR** (`Fixes #N`) et **notifie le salon d'équipe** via
    `POST /support/notify`. (5) **Revue** : humaine d'abord, label `revue-ia` →
    `claude-review.yml` (consultatif, **jamais de merge**). Serveur : `anthropic.js`,
    `routes/support.js`, `notify.js`, `github.js`, modèle Prisma `SupportConversation`.
    Front : `BugReportModal` conversationnel. **Toutes les intégrations sont optionnelles**
    (dégradation propre sans clés/tokens). 189/189 tests serveur. _C'est cette chaîne qui
    avait transformé un signalement de **test** en issue #82 (refermée)._ + fix CI `claude-fix`
    (#89 : injection du `.env` depuis un emplacement persistant hors workspace).

Release **0.6.5** publiée (installeur signé + `latest.json` ; pipeline `release.yml` verte) —
**première transition d'auto-update** : les installs per-user en 0.6.4 se mettent à jour seules.

## Itération 2026-06-24 → 06-29 — composer, autocomplétions, PWA & installeur (0.6.6 → 0.7.1)

63. **Glisser-déposer de fichiers + afficher/masquer le mot de passe (0.6.6)** — drag-drop de
    fichiers sur la zone de chat (#91) ; sur le login, bouton **afficher/masquer le mot de
    passe** + **exemples en placeholder** (« Claude Murgat », « claudem ») pour casser le
    réflexe « Prénom Nom » dans le nom d'utilisateur (#99, web **et** mobile). Trombone des PJ
    en **SVG** (Clippy) visible sur toutes les plateformes (#102). Sécurité : le texte
    utilisateur n'est plus transformé en @mention GitHub (#103).
64. **Signalement de bug plus lisible (0.6.7)** — indicateur **« l'assistant réfléchit »**
    pendant le chat de support (#114) ; mascotte **Clippy** restaurée/reconnaissable sur le
    bouton PJ (#98/#113) ; la popup de signalement explique son fonctionnement (#118). Process :
    salon support-dev réservé aux admins (#116), triage écrit dans le **corps de l'issue**
    plutôt qu'en labels (#120).
65. **Transfert de message, notifs par salon, raccourci installeur (0.7.0)** — **transfert**
    d'un message vers une autre conversation (issue #124 / PR #129) ; **niveaux de notification
    par salon** — tout / mentions / muet (issue #128 / PR #130) ; installeur : le hook NSIS
    **rafraîchit le raccourci Start Menu** à chaque (ré)install et supprime le raccourci périmé
    de l'**autre contexte** (per-user ↔ all-users), pour ne plus lancer une vieille version
    après mise à jour (#131 — Tauri saute la (re)création du raccourci en `/UPDATE`).
66. **Composer : autocomplétions + Entrée tactile ; écran noir PWA (0.7.1)** — **autocomplétion
    des mentions « @ »** (issue #135 / PR #140) et des **emojis « :nom »** (issue #138 / PR
    #141) dans le composer ; sur **tactile**, *Entrée* revient à la ligne, l'envoi passe par le
    bouton « Envoyer » (issue #133 / PR #134) ; **navigation clavier** dans les résultats de
    recherche (issue #94 / PR #139). Fix **#95** (PR #137) : plus d'écran noir au bouton retour
    PWA au démarrage à froid — la garde d'historique s'arme désormais sur l'**entrée de
    lancement** (`!history.state?.chatPane`, robuste à `history.length`) au lieu du fragile
    `≤ 1` qui ne s'armait jamais hors d'un PWA strictement à 1 entrée. Tests : endpoint e2e
    **`POST /test/reset`** (gated `E2E_TEST_MODE`, jamais en prod) pour des specs isolées — fin
    de la contention sur le bootstrap admin unique de la DB partagée.

Releases **0.6.6 → 0.7.1** publiées (pipeline `release.yml` verte, installeur **signé** +
`latest.json` à chaque tag) — l'auto-update desktop enchaîne les versions sans réinstall.

## Itération 2026-06-30 — mentions interactives, brouillon, drag-drop Desktop (0.7.2)

67. **Correctifs front + Desktop (0.7.2)** — les **mentions** s'affichent comme **tags
    interactifs** une fois le message envoyé (issue #143 / PR #146) ; fin de la **fuite de
    brouillon** de saisie entre conversations — le texte non envoyé reste attaché à sa
    conversation au lieu de suivre l'utilisateur d'un salon à l'autre (issue #144 / PR #148) ;
    **drag-drop de fichiers réparé sur le Desktop Tauri** (issue #147 / PR #149). Outillage :
    test de charge k6 remis à niveau — flux d'invitation (l'inscription invitation-only
    cassait l'ancien `setup()`) + reset DB + couverture du niveau de notif par salon (PR #150).

Release **0.7.2** publiée (pipeline `release.yml` verte, installeur signé + `latest.json`).

## Itération 2026-06-30 (bis) — correctif urgent pagination des messages (0.7.3)

68. **Pagination par curseur des messages (0.7.3, release d'urgence)** — `GET
    /channels/:id/messages` faisait `orderBy createdAt asc` + `take 200` : il
    renvoyait les **200 messages les plus ANCIENS**, si bien que dans un salon de
    >200 messages **les plus récents n'étaient jamais servis** (timeline figée sur
    les 200 premiers). Corrigé en **pagination par curseur** : 200 **plus récents**
    par défaut, `?before=<messageId>` pour les antérieurs ; réponse `{ messages
    (ancien→récent), hasMore, nextCursor }` (curseur Prisma stable via tie-break
    `id`). Web : bouton « Charger les messages plus anciens », position de lecture
    préservée au préfixe (`useLayoutEffect` + `scrollModeRef`), et un nouveau
    message ne colle au bas que si on y est déjà. Test backend (250 messages →
    page de 200 + curseur → 50 antérieurs). Bug handicapant à long terme →
    **release d'urgence** (PR #152).

Release **0.7.3** publiée (pipeline `release.yml` verte, installeur signé + `latest.json`).

## Itération 2026-07-01 → 07-03 — CI durcie, migrations, non-lus & correctifs (0.7.4)

69. **CI « plus poussée » : lint + SAST + DAST (0.7.4)** — trois jobs **bloquants**
    ajoutés à `tests.yml` : **ESLint** (web+server, flat config v9 — épinglé, plugin-react
    ≤ 9.7), **Semgrep** (SAST, gate sur sévérité ERROR, SARIF en artefact) et **OWASP ZAP**
    (DAST baseline contre le stack e2e, triage `.zap/rules.tsv`). Findings de sécurité
    corrigés au passage : `authTagLength` GCM explicite (crypto), **conteneurs non-root**
    (serveur user `node` + web `nginx-unprivileged` sur `:8080`), **en-têtes de sécurité**
    (Helmet côté API + nginx). Actions GitHub **épinglées au SHA de commit** + **Dependabot**
    (hebdo, cooldown 7 j) ; warnings ESLint `react-hooks/exhaustive-deps` résolus.
    (PR #157, #158, bumps #159–163)

70. **Migrations Prisma versionnées (0.7.4)** — fin du risqué `prisma db push
    --accept-data-loss` au démarrage : `prisma migrate deploy` + **baseline automatique**
    d'une base héritée de `db push` (adoption sans perte de données, sans étape manuelle).
    (PR #155)

71. **Correctifs de signalements utilisateurs (0.7.4)** — (1) **inscription** : un nom
    d'utilisateur avec espace affichait `[object Object]` → **messages d'erreur clairs**
    (helper front robuste + messages FR côté back). (2) **Brouillons conservés par
    conversation** (texte **et** pièces jointes), restaurés au retour, sans fuite entre
    salons (issue #165). (3) **Clic sur une notification** (OS + toast in-app) → ouvre la
    conversation et remonte la fenêtre (issue #169). (PR #156, #167, #171)

72. **Non-lus : indicateur barre des tâches + marquer non-lu (0.7.4)** — badge de non-lus
    sur l'icône : **PWA** = compteur natif (`navigator.setAppBadge`), **Desktop Tauri** =
    **point rouge** en overlay natif Windows (`setOverlayIcon`), complétant le point du tray
    (issue #170). **Marquer une conversation comme non lue** par appui long (issue #164).
    (PR #171, #168)

73. **Docs (0.7.4)** — README purgé (pistes déjà livrées, pivot PWA, retrait iOS-natif/APK)
    + section CI corrigée ; **TESTING.md** aligné sur les 5 jobs CI + compte de tests à jour.
    (PR #154, #166)

> ⚠️ **Déploiement 0.7.4 (à faire une seule fois)** : les conteneurs passant en non-root,
> chowner les volumes prod existants — `docker compose run --rm --user root server chown -R
> node:node /data` — puis `docker compose up -d --build`. Les migrations Prisma adoptent la
> base héritée de `db push` automatiquement au 1er déploiement (zéro perte ; un `pg_dump`
> par précaution reste conseillé).

Release **0.7.4** publiée (pipeline `release.yml` verte, installeur signé + `latest.json`).

## Itération 2026-07-06 → 07-09 — aperçu bureautique, correctifs desktop/TSE & UX de conversation (0.7.5)

74. **Aperçu intégré des fichiers bureautiques (0.7.5)** — clic sur une pièce jointe
    `.docx` / `.xlsx` / `.csv` / texte → rendu **100 % côté client** dans la visionneuse
    (mammoth, read-excel-file, DOMPurify, **lazy-loadés** → bundle initial inchangé) :
    grille type tableur (csv/xlsx, onglets de feuilles), page Word (docx), largeur 75 %.
    **PDF réparé** (« a refusé de se connecter ») en le framant depuis un **blob
    same-origin** (contourne le `X-Frame-Options` du back, adresse serveur choisie au
    runtime) + CSP nginx `frame-src blob:`. Web **et** desktop ; anciens `.doc`/`.xls` →
    repli téléchargement. Aucune dépendance à risque (exceljs écarté). (issues #174, #176 ; PR #175, #177)

75. **Clic sur notification desktop → conversation (0.7.5)** — pour une app Win32 non
    packagée, l'événement d'activation in-process ne remonte pas : on bascule sur
    l'**activation par protocole** `murgatchat://channel/<id>` (toast construite via
    windows-rs, URI captée par single-instance → ouverture du bon salon). ⚠ non vérifié
    en runtime (Smart App Control bloque l'app non signée). (issue #169 ; PR #173)

76. **TSE : purge du résidu de démarrage auto (0.7.5)** — une vieille build relancée à
    chaque login affichait une fausse « nouvelle version ». Cause : un `chat-desktop.exe`
    **brut** (pas un raccourci) déposé dans le **dossier Démarrage** all-users (l'autre
    mécanisme d'autostart, les clés `Run` étaient vides). L'installeur nettoie désormais ce
    résidu (deux contextes) et le migre en raccourci sur l'install courante. (PR #178)

77. **Messages directs : tri par récence + non-lus visibles (0.7.5)** — liste des DM
    **triée par activité la plus récente** (façon SMS, ce qui fait aussi remonter les
    non-lus), et repère « non lu » renforcé : **pastille rouge** (slackred) + halo, bien
    plus visible que le seul gras. (issues #179, #180 ; PR #181)

78. **Ouverture d'une conversation : 1er message non lu (0.7.5)** — on se cale sur le
    **premier message non lu** (séparateur « Nouveaux messages »), à défaut en bas ;
    **auto-chargement** des messages plus anciens au scroll près du haut ; et correction
    du scroll qui ne descendait pas jusqu'au dernier message (images de PJ chargées après
    coup, laissant la vue 1-6 messages trop haut). Front **+ back** (`GET messages` renvoie
    `firstUnreadId`, calculé avant le marquage lu). (issue #179 ; PR #182)

79. **Mentions surlignées dans le champ de saisie (0.7.5)** — les `@pseudo` sont mises en
    valeur pendant la frappe (calque de surlignage sous le textarea à texte transparent,
    même style aubergine que le fil), au lieu d'apparaître comme du texte normal. (issue #183 ; PR #184)

Release **0.7.5** publiée (pipeline `release.yml`, installeur desktop signé + `latest.json`).

## Itération 2026-07-21 — modales mobile, clic notification web, upload 50 Mo (0.7.6)

80. **Modales plein écran plus fiables sur mobile (0.7.6)** — le bouton de validation en
    pied des modales (« Créer le groupe », « Démarrer »…) passait **sous la barre du
    navigateur mobile** dès que la liste était longue, donc inatteignable, et la liste ne
    défilait pas jusqu'à lui. Cause : les 11 modales plein écran étaient dimensionnées en
    `h-full` (100 % du viewport de mise en page) ; elles passent à **`h-dvh`** (hauteur du
    viewport réellement visible) → le pied reste toujours à l'écran. Aucun impact desktop
    (surchargé à ≥ 640 px). (PR #192)

81. **Clic sur notification web → conversation (0.7.6)** — sur le web (Windows, Chrome/Edge),
    cliquer une notification **depuis le Centre de notifications** n'ouvrait rien. La notif de
    premier plan était un `new Notification()` **non-persistant** dont le `onclick` n'est
    délivré que sur le toast « vivant » (perdu dès qu'il bascule dans le centre de notifs).
    Elle passe désormais par la **notification persistante du service worker** (handler
    `notificationclick` déjà utilisé par le web push → refocus fenêtre + deep-link
    `?channel=<id>`). (issue #190 ; PR #193)

82. **Pièces jointes jusqu'à 50 Mo, configurables (0.7.6)** — limite d'upload portée de 25 à
    **50 Mo** et réglable via **`MAX_UPLOAD_MB`** dans le `.env` (miroir sur le cap GIF). Un
    dépassement renvoie un **413 JSON explicite** (« Fichier trop volumineux (max N Mo) ») au
    lieu de la page d'erreur HTML par défaut — ce qui corrige aussi le crash **`Unexpected
    token '<'`** du desktop Tauri (le client tolère désormais toute réponse non-JSON, même
    d'un reverse-proxy). ⚠ en prod, relever aussi `client_max_body_size` (nginx) à ≥ 50 Mo. (PR #194)

Release **0.7.6** publiée (pipeline `release.yml`, installeur desktop signé + `latest.json`).

## Itération 2026-07-27 — modernisation du socle, TypeScript intégral & 1.0.0

83. **Runtime et dépendances rattrapés (1.0.0)** — **Node 20 → 24 LTS** : la 20 était en
    fin de vie depuis le 2026-04-30, donc sans correctif de sécurité (calendrier officiel
    consulté ; la 22 n'aurait été qu'un demi-pas, la 26 n'est pas encore LTS). Dans la
    foulée : **React 18 → 19**, **Tailwind 3 → 4**, **Vite 5 → 8** (Rolldown remplace
    Rollup), **Express 4 → 5**, **Prisma 5 → 6**, **zod 3 → 4**, **ESLint 9 → 10**,
    **Vitest 2 → 4**, plus multer 2, nodemailer 9, bcryptjs 3, react-markdown 10 et cinq
    actions GitHub. Vulnérabilités de production **5 → 3**.
    ⚠ Motif récurrent rencontré **cinq fois** : Dependabot **sépare des paquets
    indissociables** (zod ×3 emplacements, `prisma`+`@prisma/client`, `eslint`+`@eslint/js`,
    `react`+`react-dom`) — aucune de ces PR ne peut passer seule, il faut une PR groupée.
    Le groupage a d'ailleurs été corrigé pour sortir les majors des lots (#210).

84. **Typage : les trois phases livrées (1.0.0)** — (1) **contrats zod partagés** aux
    frontières : le client valide ce qu'il reçoit, le serveur ce qu'il émet, depuis un
    mini-package `shared/` autonome (#197, #201). (2) **TypeScript en analyseur** —
    `noEmit`, opt-in `// @ts-check`, types **inférés** des schémas zod (#202). (3)
    **migration complète** : `shared/` (#243), `server/src` 23 fichiers (#244), `web/src`
    34 fichiers (#245). **Le dépôt est 100 % TypeScript**, et rien n'est compilé — Node 24
    retire les types à la volée, Vite transpile.
    ⚠ Conséquences durables : **extension `.ts`/`.tsx` explicite** dans les imports
    relatifs (Node ne résout pas `.js` → `.ts`), et **aucune construction non effaçable**
    (`enum`, `namespace`, décorateurs). Patron `…Base` strict + `.passthrough()` exporté
    dans les contrats : sans lui, passthrough ajoute une signature d'index et `msg.bodyy`
    passe silencieusement. `eslint-plugin-react` remplacé par `@eslint-react` (l'ancien
    plafonnait à `eslint@^9.7`), ce qui a débloqué ESLint 10 côté web (#241).

85. **Quatre bugs révélés par l'outillage, pas par les utilisateurs (1.0.0)** — (a)
    **notification et toast en double** : ils étaient déclenchés depuis un updater
    `setChannels` qui ne servait qu'à LIRE la liste ; React peut rejouer un updater
    (#239, démontré avec deux instances et une sonde : 1 message = 1 déclenchement).
    (b) **aperçu PDF cassé au remontage** : URL blob créée en `useMemo` mais révoquée par
    un effet → l'iframe pointait sur une URL morte. (c) **`FilterButton` recréé à chaque
    rendu** (défini dans le corps du composant) : React démontait le sous-arbre au lieu de
    le mettre à jour. (d) **pièce jointe de signalement inopérante** : `api.uploadFile`
    valait `undefined`, `uploadFile` étant un export autonome — **invisible en JavaScript**,
    trouvé par la migration TS.

86. **Sortie d'alpha, SemVer strict et canal de pré-release (1.0.0)** — le projet quitte
    la phase alpha-test ouverte le 2026-05-28 : **tout changement cassant impose désormais
    un incrément MAJEUR**. Le tag est validé contre la grammaire SemVer **avant** tout
    build (le déclencheur `v*` acceptait `v2`, `v1.0`, `vfoo`) — un numéro mal formé
    fausserait la comparaison de versions de l'auto-updater. Nouveau **canal de
    pré-release** (#249) : un tag suffixé (`v1.0.0-rc.1`) publie avec le drapeau
    `prerelease`, que GitHub exclut de `/releases/latest`, donc **invisible des postes
    installés** ; le suffixe reste sur le tag seul, les fichiers de version gardant un
    semver propre. C'est ce canal qui a validé **`tauri-action` 1.0.0** (#186) : la 1.0
    écrit désormais des URLs d'**API** dans `latest.json`, ce qui aurait pu casser
    l'auto-update — vérifié non cassant, `tauri-plugin-updater` envoyant
    `Accept: application/octet-stream` par défaut. ⚠ Ne jamais définir un `headers.Accept`
    personnalisé dans la config updater.

⚠ **Pièges de CI à ne pas re-découvrir** : sans parseur TypeScript, **ESLint IGNORE
silencieusement les `.ts`/`.tsx`** — mesuré à 39 fichiers analysés dont 0 `.ts`, le gate
serait passé **à vide** (corrigé par `typescript-eslint`, à vérifier au nombre de fichiers
analysés après tout renommage). Et `requireAuth` annoté avec le `Request` par défaut
d'Express **fige les paramètres de route** pour toutes les routes qui le montent
(`req.params.id` → `string | string[]`) : il doit rester **générique** sur ce paramètre.

Release **1.0.0** publiée (validée d'abord en pré-release `v1.0.0-rc.1`, invisible des
postes, puis taguée proprement ; installeur signé + `latest.json`, auto-update live).

## Itération 2026-08-25 — Prisma 7, groupage des dépendances & 1.0.1

87. **Prisma 6 → 7 (1.0.1)** — la 7 retire `datasource.url` de `schema.prisma` (`P1012`) et
    impose un **adaptateur de driver** au client : l'adresse de connexion vit désormais dans
    `server/prisma.config.ts` pour la CLI et dans `@prisma/adapter-pg` pour l'exécution, les
    deux lisant la même `DATABASE_URL` — rien ne change côté déploiement. ⚠ Trois pièges,
    tous non évidents : (a) dans la config il faut lire `process.env` **directement**, le
    helper `env()` évaluant avidement et faisant échouer `prisma generate`, qui n'a pourtant
    besoin d'aucune connexion ; (b) le hook **`postinstall` de `@prisma/client` a disparu**,
    donc `npm ci` ne génère plus les types — c'est ce qui a fait rougir le job de lint, et
    tout job qui typecheck doit appeler `prisma generate` explicitement ; (c) le **`.env`
    n'est plus chargé automatiquement**, rechargé via `process.loadEnvFile` pour que le
    workflow `prisma migrate dev` du README survive. Vérifié **avant tout push** : 212/212
    tests, image Docker construite puis démarrée contre une base vierge **et** contre une base
    héritée de `db push` — le chemin d'upgrade en production. À noter, la 7 ajoute un
    garde-fou « agent IA » sur `db push --force-reset`, `db push --accept-data-loss` et
    `migrate reset` ; **`migrate deploy` n'est pas concerné**, le démarrage du conteneur de
    production est intact (#259).

88. **Groupage Dependabot repensé (1.0.1)** — le dépôt n'utilisant pas les workspaces npm (ça
    casserait le build tauri), **sept paquets sont dupliqués** entre les trois `package.json`.
    Avec une entrée Dependabot par répertoire ils ne pouvaient pas être groupés, et ils
    **dérivaient** : `socket.io-client` était désaligné, `globals` arrivait en deux PR
    séparées. Les trois entrées npm fusionnent donc en une seule via **`directories`** (au
    pluriel), seul moyen qu'un groupe s'étende à plusieurs manifestes, complétée par des
    groupes par ensemble couplé (`prisma`, `zod`, `socket.io`, `react`, `eslint`, `vite`…)
    qui acceptent **volontairement les majors** — séparer deux paquets indissociables donne
    deux PR rouges dont aucune n'est mergeable, ce qui venait d'arriver à `prisma` /
    `@prisma/client`. ⚠ Deux pièges découverts à la dure, dans un fichier qui échoue en
    **silence** : un motif **`@scope/*` ne matche pas** (les paquets scopés doivent être
    écrits en entier), et un groupe **`dependency-type` rafle les paquets avant les groupes
    par motif** quel que soit l'ordre de déclaration — d'où des **`exclude-patterns`**
    obligatoires sur les attrape-tout. Il a fallu trois PR pour y arriver (#264, #270, #273) ;
    résultat vérifié sur un scan complet, les sept dupliqués sont alignés. Dans la foulée,
    **`rust-cache` ré-épinglée sur la release `v2.9.2`** (#285) : elle pointait sur un commit
    sans tag, donc Dependabot suivait la **branche** et proposait le HEAD de `master` — du
    code non publié, dans la chaîne qui signe l'installeur desktop.

89. **Modales qui se fermaient « toutes seules » (1.0.1, #191)** — un événement `click` ne se
    déclenche pas sur la cible du relâchement mais sur l'**ancêtre commun** du `mousedown` et
    du `mouseup`. Le motif des douze modales — `onClick={onClose}` sur le fond,
    `stopPropagation()` sur le panneau — s'y laissait piéger : sélectionner le texte d'un
    champ en glissant hors du panneau donnait pour cible le fond, et la modale se fermait.
    Le hook **`useOverlayDismiss`** exige désormais que l'appui **et** le relâchement aient
    tous deux eu lieu sur le fond. ⚠ L'issue avait été close comme **non reproductible**,
    pour deux raisons cumulées : le geste doit sortir du panneau (retaper un nom ne suffit
    pas), et le passage des modales en `h-dvh` était tombé le jour même, supprimant tout fond
    visible **sur mobile** et y rendant le bug impossible — alors que le signalement portait
    sur desktop, où rien n'avait changé. Correctif appliqué aux douze modales, vérifié au
    navigateur par de vrais glissers de souris, fermeture volontaire au clic sur le fond
    testée séparément (#291).

Release **1.0.1** — patch au sens strict de SemVer : un correctif visible (#191), une
migration d'infrastructure sans changement d'interface (Prisma 7) et une trentaine de
dépendances relevées, aucune fonctionnalité nouvelle.

## Itération 2026-09-02 — maintenance des dépendances (1.0.2)

90. **1.0.2, patch de pure maintenance** — quatre relevés de dépendances fusionnés
    d'un bloc, tous verts sur les cinq jobs de `tests.yml` (backend, e2e, lint, SAST,
    DAST) : `dompurify` 3.4.13 → 3.4.14 (web, *production* — c'est l'assainisseur qui
    filtre le HTML des messages, donc le seul des quatre à toucher du code exécuté
    chez l'utilisateur), `vite` 8.2.1 → 8.2.2 et `@vitejs/plugin-react` 6.0.5 → 6.1.0
    (groupés : le plugin suit le cœur de Vite, cf. entrée 88), `vitest` 4.1.10 → 4.1.11
    (serveur, dev) et l'action `anthropics/claude-code-action` 1.0.192 → 1.0.198 (CI).
    Aucune interface ne bouge, aucune migration : **CORRECTIF** au sens du tableau
    SemVer du README, ni mineur ni majeur. L'intérêt de journaliser une release aussi
    mince est de garder la trace que le canal desktop a bien été re-livré — l'auto-updater
    compare `latest.json` au numéro embarqué, donc une version non taguée n'existe pas
    pour les postes installés.


## Itération 2026-09-03 — expert Claude supervision & barre latérale repliable (1.1.0)

91. **Section CLAUDE = expert de l'application supervision (1.1.0)** — chaque
    utilisateur ouvre sa conversation privée avec un Claude expert du projet
    supervision (Symfony/api_robot/Modbus, hébergé ailleurs). Le canal est un vrai
    Channel `kind="claude"` {utilisateur, bot claude} : on hérite de message:new,
    non-lus, notifications + web push, recherche et ChannelView. Le cerveau tourne
    sur une VM dédiée (Agent SDK, Opus 5) en **lecture seule stricte** sur la
    supervision (ssh docker RO, MariaDB SELECT-only, code miroité). Pont
    **asynchrone** (un tour dure des minutes) : message:send → POST /turn (202) →
    réponse par webhook /claude/callback à secret partagé ; feature off sans les
    trois variables CLAUDE_HELPER_*. Détail hors dépôt dans le dossier
    `claude-helper/`.
92. **Progression de l'expert en direct** — au lieu du seul « Claude est en train
    d'écrire… », l'étape en cours s'affiche (« Lecture des logs… »,
    « Interrogation de la base… ») via l'event socket `claude:progress`, best-effort
    et éphémère.
93. **Sections de la barre latérale repliables** — chaque en-tête (SALONS,
    MESSAGES DIRECTS, CLAUDE) se replie via un chevron, état mémorisé par appareil.


## Itération 2026-09-03 (soir) — auth abonnement & robustesse expert (1.2.0)

94. **Bascule possible sur l'abonnement Claude (OAuth)** — les crédits API du
    compte étant épuisés (« Credit balance is too low ») alors que l'abonnement
    Max fonctionne, l'expert (SDK, via le login OAuth de sa VM) comme le support
    in-app (`anthropic.ts`, nouveau mode `Authorization: Bearer` + beta
    `oauth-2025-04-20`, activé par `ANTHROPIC_OAUTH_TOKEN`) peuvent porter leur
    coût sur l'abonnement. ⚠ Rate-limité et partagé avec Claude Code — à réserver
    à un usage modéré.
95. **Messages d'erreur clairs + retry (expert)** — les échecs sont classés
    (credit_low/auth/timeout/sdk_error) avec un message actionnable côté chat au
    lieu d'un « sdk_error » opaque ; le crash de reprise de session est rejoué
    une fois.


## Itération 2026-09-04 — le support in-app sur l'abonnement, pour de vrai (1.2.1)

96. **Relais du triage à la VM claude-helper (1.2.1)** — le mode « jeton OAuth
    d'abonnement sur l'API Messages brute » livré en 1.2.0 (#304) ne marchait
    pas : 429 permanent et « nu » (sans en-têtes `anthropic-ratelimit-*` ni
    `retry-after`), constaté pendant qu'un tour de l'expert via le SDK réussissait
    au même instant sur le même abonnement. C'est un throttle de **politique** :
    l'abonnement Claude n'est utilisable qu'à travers le harnais Claude Code /
    Agent SDK, jamais par appel API direct. Le support retombait donc toujours
    sur le signalement direct (#310). Corrigé (#311) : `anthropic.ts` relaie le
    tour à `POST /support-turn` du service claude-helper (`SUPPORT_RELAY_URL` +
    `CLAUDE_HELPER_TOKEN`), qui l'exécute via le SDK avec `submit_ticket` en MCP
    in-process, workspace vide et `settingSources: []` (rien de l'expert), outils
    fichiers/shell interdits, sans état. `ANTHROPIC_OAUTH_TOKEN` retiré. Docs du
    service complétées (#312).


## Itération 2026-09-18 — second expert Claude : Murgat Management (PR #339)

98. **La section CLAUDE devient multi-experts** — un canal `kind="claude"` par
    utilisateur **et par expert** (colonne `Channel.expert`, migration additive :
    l'existant est rattaché à `supervision`), registre `server/src/experts.ts`
    filtré par `CLAUDE_EXPERTS` (défaut `supervision` → rien ne change sans la
    variable), `GET /claude/experts`, clé transmise au helper dans `POST /turn`.
    Barre latérale : un bouton par expert ouvert et pas encore consulté ; l'en-tête
    de la conversation affiche la description du canal (= l'expert consulté). Les
    clients antérieurs (desktop non mis à jour) continuent d'ouvrir l'expert
    supervision sans rien changer.
99. **Expert « Murgat Management »** — basé sur la **refonte** (`clean_v3`) telle
    que déployée sur la stack de **test** `172.16.1.203` ; la production réelle
    n'est pas touchée et l'expert n'y a aucun accès (son CLAUDE.md lui impose de le
    dire). Même modèle que la supervision : compte `claude` en lecture seule sur
    .203 (sudo docker RO, ACL sur le dépôt déployé, secrets/certificats/dumps
    exclus, `mm-keycloak-log` pour le journal des refus de jetons), MySQL 8.4
    SELECT-only, miroir tar-over-ssh toutes les 30 min + `DEPLOYED.txt` (SHA servi,
    derniers commits), sonde HTTPS `bin/http`. Un seul service `claude-helper`,
    un workspace par expert (`WORKSPACE` / `WORKSPACE_<CLÉ>`, clé inconnue = 400),
    `runtime/` du dépôt découpé par expert. Premier tour réel : réponse juste en
    16 s (SHA déployé concordant, conteneurs, fichiers non suivis, dernier refus
    Keycloak).


## Itération 2026-09-04 — maintenance des dépendances (1.2.2)

97. **Release de maintenance (1.2.2)** — quatrième PR de dépendances passées
    d'un coup : ESLint `10.8.1 → 10.9.1` (server + web, #309), Prisma
    `7.9.1 → 7.10.0` (`@prisma/client`, `@prisma/adapter-pg`, `prisma`, #307),
    `@types/react-dom` `19.2.4 → 19.2.5` (web, #308) et l'action CI
    `claude-code-action` `1.0.198 → 1.0.208` (workflows, #306). Aucune fonctionnalité
    ni changement de comportement : environnements de dev, tooling et outillage CI
    uniquement. Lockfiles npm vérifiés cohérents après fusion des quatre PR (versions
    des lock alignées sur les `package.json`), malgré le reformatage propre à la npm
    locale 11. Versions portées à 1.2.2 dans les cinq fichiers du gate (package.json,
    package-lock.json, Cargo.toml, Cargo.lock, tauri.conf.json) + PROGRESS.md.


## Itération 2026-10-06 — synchro du fil de discussion (1.3.1)

100. **Le fil se resynchronise et n'affiche plus une autre conversation** — deux
     bugs remontés sur la PWA, même code React côté desktop Tauri, corrigés dans
     `ChannelView` et `App` (aucun changement serveur) :
     - **message reçu non affiché** : arrivé *pendant* le chargement d'une
       conversation, il était écrasé par la réponse HTTP (lue en base avant lui) —
       les évènements temps réel reçus pendant un chargement sont désormais
       rejoués sur la page renvoyée ; et après une **coupure du socket** (PWA en
       arrière-plan, écran verrouillé, veille, changement de réseau), rien ne
       rattrapait les messages manqués — le fil **et** la liste des conversations
       (non-lus, aperçus) sont maintenant resynchronisés à chaque (re)connexion du
       socket et à chaque retour au premier plan (`visibilitychange`). La page la
       plus récente fait foi sur sa fenêtre ; l'historique déjà chargé au-dessus
       est gardé s'il la rejoint ;
     - **fil de la conversation précédente** : la liste n'était pas vidée au
       changement de conversation (ancien fil affiché pendant le chargement,
       indéfiniment si la requête échouait), et une page « plus anciens » encore
       en vol se greffait sur la conversation suivante. Le fil porte désormais le
       salon auquel il appartient et n'est rendu que pour lui (« Chargement… »,
       erreur + « Réessayer ») ; le curseur des plus anciens est dérivé du plus
       ancien message affiché et une page périmée est ignorée.

     Test e2e de régression `e2e/tests/sync.spec.js` (4 scénarios rendus
     déterministes : réponse retenue ou en échec via `page.route`, socket coupé
     depuis la page) — rouges sur 1.3.0, verts avec le correctif. Reste connu, non
     traité : le serveur branche ses écouteurs socket après un `await`
     (`server/src/socket.ts`), donc un message envoyé pile à la reconnexion peut
     se perdre.


## Itération 2026-10-06 (suite) — dépendances & release desktop réparée (1.3.2)

101. **La release desktop était cassée depuis la 1.3.0** — le job `desktop` de
     `release.yml` échouait : `tauri build` refuse de construire si un paquet npm
     `@tauri-apps/*` et sa crate Rust n'ont pas le même majeur.mineur, et
     Dependabot avait relevé le côté npm seul (updater 2.11.0 vs crate 2.10.1,
     notification 2.4.0 vs 2.3.3). Il ne gère pas l'écosystème `cargo` et la CI
     des PR ne construit pas l'app desktop : rien ne le signalait avant le tag.
     Résultat : `v1.3.0` et `v1.3.1` restées en **brouillon**, postes desktop
     figés en 1.2.3 (le web/PWA, lui, était bien déployé). Correctifs : crates
     alignées dans `Cargo.lock` (`cargo update --precise`, via l'image Docker
     `rust:1-slim`, Rust n'étant pas installé sur pc-rouge) et nouveau contrôle
     `web/scripts/check-tauri-versions.cjs`, lancé par `npm run lint` du web
     (donc par le job `lint` de la CI ; brancher une étape dans `tests.yml`
     demanderait un jeton avec le scope `workflow`) — une PR Dependabot Tauri
     échoue désormais tant que `Cargo.lock` n'est pas aligné.
102. **Maintenance des dépendances (sept PR Dependabot)** — fusionnées une à une,
     CI verte, rebasées par Dependabot quand un lockfile entrait en conflit :
     multer 2.4.0 (#343), **nodemailer 10.0.12** (#345 ; seul changement cassant :
     Node ≥ 20, images en Node 24), claude-code-action 1.0.234 (#347),
     `@types/node` / supertest / vitest (#348), ESLint 10.11 / typescript-eslint
     8.71 / `@eslint-react` 5.22 (#354, qui remplace #349), Vite 8.3.1 (#350) et
     **la pile Tauri 2.12** (#353 : api, cli et les cinq plugins, qui remplace
     #351) avec ses crates alignées dans la même PR — tauri 2.12.1, tauri-build
     2.7.1, autostart 2.6.0, notification 2.5.1, opener 2.6.0, process 2.4.0,
     updater 2.13.1 ; `cargo check` de l'app desktop OK (Linux, Docker). Versions
     portées à 1.3.2 dans les cinq fichiers.
103. **Plus de déconnexion quand le serveur est injoignable au démarrage**
     (signalé sur le TSE) — au lancement, l'app vérifie le jeton via `GET
     /auth/me` et l'effaçait au **moindre** échec. L'app desktop, lancée à
     l'ouverture de session sur le TSE (souvent avant que le réseau ou le proxy
     soient prêts), déconnectait ainsi l'utilisateur, obligé de se reconnecter ;
     même chose pour une PWA ouverte hors ligne ou pendant un redémarrage du
     serveur. Même règle que l'app mobile (#42) : seul un 401/403 déconnecte ;
     sinon le jeton est gardé, l'écran de connexion affiche « Serveur
     injoignable » (+ « Réessayer maintenant ») et la reprise est retentée en
     arrière-plan (2 s → 30 s, et aussitôt au retour du réseau). Test e2e
     `e2e/tests/session.spec.js`. Piste restante si le TSE déconnecte encore :
     un profil qui ne conserve pas `%LOCALAPPDATA%` (stockage WebView2) — signe
     distinctif : l'adresse du serveur est elle aussi à ressaisir.


## Itération 2026-10-06 (fin) — dépendances compatibles (1.3.3)

104. **Release de maintenance (1.3.3)** — mises à jour dans les plages semver,
     pas encore proposées par Dependabot. Serveur : nodemailer 10.0.15, socket.io
     4.8.4 et l'outillage (ESLint 10.12, vitest 5.0.3, supertest, typescript-eslint,
     types). Web : DOMPurify 3.4.16, socket.io-client 4.8.4, emoji-picker-react,
     mammoth 1.13, Vite 8.3.3, `@eslint-react` 5.24 et la pile Tauri (api/cli
     2.12.1, autostart et opener 2.7, notification 2.5.1, updater 2.13.1) avec les
     crates `tauri-plugin-autostart` / `tauri-plugin-opener` 2.7.0 alignées — via la
     commande Docker que donne `check:tauri`. À savoir : autostart 2.7 passe à
     `auto-launch` 0.6, même clé `Run` et même nom d'entrée (démarrages auto
     existants conservés), mais une activation depuis une app **élevée** écrirait
     dans HKLM (toutes les sessions du TSE). Laissés de côté :
     `@vitejs/plugin-react` 6.1.2 (dépendances paires optionnelles tirant Babel 8,
     conflit ERESOLVE) et les majeures (TypeScript 7, Prisma 8 RC,
     vite-plugin-pwa 2, `@types/node` 26). Ménage : brouillons `v1.3.0`/`v1.3.1` et
     pré-release `v1.3.2-rc.1` supprimés (tags conservés), ancienne copie du
     `.env` de prod retirée.


## Itération 2026-10-07 — comptes désactivés/supprimés & accès aux salons privés (1.4.0)

105. **Un compte désactivé ne peut plus utiliser le chat** (signalé : il continuait
     à envoyer et recevoir des messages) — seul `requireAuth` (HTTP) relisait le
     statut en base. La poignée de main Socket.IO ne vérifiait que la signature du
     JWT (30 j) et les sockets déjà ouvertes n'étaient jamais revérifiées ; le
     téléchargement des pièces jointes (`?token=`) non plus. Désormais une seule
     fonction `authenticate()` (`server/src/auth.ts`) sert les trois accès, et la
     désactivation coupe sur-le-champ les sessions ouvertes (`revokeUserSessions` :
     évènement `session:revoked` puis déconnexion ; statut relu aussi après
     l'entrée dans la room `user:` pour ne pas rater une reconnexion simultanée).
     Le compte désactivé ne reçoit plus de notification ni de push (qui portait
     l'extrait du message), et ses messages programmés restent en attente (ils
     partent s'il est réactivé). Côté web/desktop : retour à l'écran de connexion
     avec « Session fermée » ; un refus « unauthorized » à la reconnexion
     (compte désactivé pendant une coupure, jeton expiré) déconnecte aussi, tout
     autre refus du serveur est retenté (socket.io ne retente pas seul).
106. **Suppression définitive d'un utilisateur** — bouton « Supprimer
     définitivement » dans Administration → Utilisateurs, proposé seulement pour
     un compte **déjà désactivé** (deux gestes pour une action irréversible, imposé
     aussi par le serveur : `409 must_disable_first`) ; mêmes droits que la
     désactivation (propriétaire requis pour un admin, propriétaire intouchable).
     `DELETE /auth/users/:id` → `server/src/userPurge.ts` : compte, messages,
     réactions, fichiers chiffrés sur disque, DM à deux, notes personnelles et
     conversations d'expert supprimés ; les réponses des autres à ses messages
     sont conservées (sans la citation), un DM de groupe garde ses survivants, les
     rapports de bug restent (auteur à `null`) et ses invitations passent à l'admin
     qui supprime (liens déjà envoyés toujours valides). Les autres clients sont
     mis à jour en direct (`channel:removed`, `channel:members`, `user:deleted`).
     Le compte technique « Claude » (bot des experts) est protégé et retiré de la
     liste d'administration. **Migration** `20261007000000_attachment_uploader_nullable` :
     `Attachment.uploadedBy` était `NOT NULL` alors que sa clé étrangère est
     `ON DELETE SET NULL` — toute suppression d'un utilisateur ayant envoyé un
     fichier échouait. Tests : 9 backend (244 au total) + e2e
     `e2e/tests/admin-users.spec.js`. L'app Android native (gelée depuis le pivot
     PWA) n'a pas le bouton, mais les refus côté serveur s'y appliquent.
107. **Salons privés : aucun accès sans en être membre** — audit de tous les
     chemins vers un salon. Faille principale : l'évènement Socket.IO
     `channel:join` faisait entrer n'importe quel compte connecté dans la room d'un
     salon privé ou d'un DM dont il connaissait l'id — il en recevait tout le trafic
     en direct (messages, réactions, saisie, liste des membres). Corrigé :
     `channel:join` vérifie l'appartenance en base, l'indicateur de saisie n'est
     relayé que depuis une room du salon, et les appartenances sont relues après
     chaque entrée en room (un retrait concurrent ne laisse plus de socket
     abonnée). Un membre retiré (`removeMember`, commun au départ et à l'exclusion)
     quitte la room aussitôt, ne peut plus modifier ni supprimer ses anciens
     messages, perd ses messages programmés dans le salon (et le dispatcher
     abandonne ceux d'un auteur qui n'est plus membre), et n'a plus accès aux
     pièces jointes du salon — même les siennes. Le salon `support-dev` (réservé
     aux admins) est retiré sur-le-champ à un admin rétrogradé, et sa
     réconciliation coupe aussi les sockets. Recherche, lecture des messages et
     réactions vérifiaient déjà l'appartenance. 8 tests backend (252 au total),
     tous rouges sur l'ancien code (vérifié en réintroduisant l'ancien
     comportement).


## Itération 2026-10-08 — « Mes notes » épinglée en tête de la barre latérale (1.4.1)

108. **« Mes notes » épinglée en tête de la barre latérale** (#362, demande
     d'ergonomie remontée depuis l'app, traitée par le pipeline `claude-fix` —
     PR #363). La conversation avec soi-même (self-DM) était rangée parmi les
     messages directs et triée par activité comme un DM ordinaire. `Sidebar.tsx`
     l'identifie désormais à part — DM dont le seul membre est le lecteur, la
     règle qui lui donnait déjà son icône 📝 dans `DmItem` —, la retire de la
     liste « Messages directs » et l'affiche épinglée en première position,
     au-dessus de « Salons », avec le même `DmItem` (badge non-lu, état actif,
     menu contextuel). Comme avant, l'entrée n'apparaît qu'une fois « Mes notes »
     ouverte au moins une fois. Un seul canal peut correspondre : `POST
     /channels/dm` réutilise le self-DM existant, un DM ne se quitte pas et la
     purge d'un compte supprime les DM à deux (cf. 106). Front seul, sans
     migration ; nouveau test e2e `e2e/tests/self-notes.spec.js` (14 tests e2e).
     Incident CI : le job e2e est resté bloqué sur `npx playwright install
     --with-deps chromium` (23 s d'habitude) — `tests.yml` ne fixe aucun
     `timeout-minutes`, il aurait attendu 6 h ; annulé puis relancé, vert.


## Itération 2026-10-08 (soir) — téléchargement direct des pièces jointes (1.4.2)

109. **Bouton « Télécharger » à côté de chaque pièce jointe** (#366, demande
     d'ergonomie remontée depuis la PWA Android, traitée par le pipeline
     `claude-fix` — PR #367). Télécharger un fichier imposait d'ouvrir d'abord
     l'aperçu (`AttachmentModal`), seul endroit qui portait le bouton. Chaque
     pièce jointe du fil (composant `Attachments` de `ChannelView.tsx`) a
     désormais son bouton ⬇ — en surimpression dans le coin d'une image, à droite
     du pavé d'un fichier — qui télécharge sans ouvrir l'aperçu
     (`stopPropagation`). La logique quitte la modale pour un helper partagé
     `downloadAttachment` (`api.ts`), utilisé par les deux boutons : URL
     `&download=1` (le serveur répond `Content-Disposition: attachment`) et,
     sous Tauri, passage par l'ouvreur système, la webview avalant la navigation
     http(s) (#43). Front seul, sans migration ; le parcours e2e
     `journey.spec.js` envoie une pièce jointe et vérifie que le bouton déclenche
     le téléchargement sans passer par l'aperçu. La PR n'ayant pas de « Fixes
     #366 », l'issue est close par la PR de release.
110. **`timeout-minutes` sur chaque job de `tests.yml`** (#365) — suite de
     l'incident de la 108 : 15 min pour e2e et DAST (stack Docker), 10 min pour
     backend, lint et SAST, soit environ 5× leur durée habituelle. Ces limites
     valent aussi quand `release.yml` appelle ce workflow.


## Itération 2026-10-09 — salons gérables par leur créateur & experts Sonnet (1.4.3)

111. **Le créateur d'un salon peut le renommer/modifier ou le supprimer** (PWA +
     desktop) — colonne `createdById` (migration), `PATCH`/`DELETE /channels/:id`
     réservés au créateur ou à un admin, menu contextuel dans la barre latérale
     (appui long PWA / clic droit desktop) + bouton « Modifier » dans l'en-tête,
     événement `channel:updated`, modale `EditChannelModal`. Côté helper Claude,
     les experts passent sur **Sonnet** (`EXPERT_MODEL`, défaut `sonnet`) avec un
     style de réponse court et structuré, `maxTurns` 30. Le bump de version avait
     aussi touché la dépendance `regenerate` du lock (remise en 1.4.2) : **un bump
     ne modifie que les entrées du paquet racine**, jamais un remplacement global.

## Itération 2026-10-15 — pièces jointes lisibles sur mobile (1.4.4)

112. **Nom de fichier long qui masquait le bouton « Télécharger »** (#370, PR #372,
     pipeline `claude-fix`) — `min-w-0` manquant : la troncature ne s'appliquait
     jamais et, à 360 px, le nom recouvrait le bouton voisin.
113. **Icône selon le type de fichier** (#371, PR #373) — helper `fileIcon()`
     (`web/src/fileIcon.ts`) : PDF, Word, tableur, présentation, archive, audio,
     vidéo, texte, repli générique ; MIME d'abord, extension en repli.
114. **Bouton « Télécharger » en overlay, rendu responsive** (PR #375) — le bouton
     du #366 était posé *à côté* de la pièce jointe : il prenait une largeur que
     l'écran n'avait pas, et le glyphe ⬇ se rendait très inégalement (fine flèche,
     emoji carré bleu iOS/Android). Il devient un bouton rond **posé sur** la
     vignette ou **dans** la carte, toujours visible, avec une icône SVG partagée
     (`DownloadIcon.tsx`). Vraie cause du « l'interface casse » : la vignette
     d'image était bornée à 320 px sans `max-w-full`, plus large que la colonne
     du message sur un mobile de 360 px → tout le fil défilait horizontalement.
     Vignettes bornées à la largeur du message (`object-scale-down`, jamais
     agrandies), légende nom + taille au survol (souris), cartes de fichiers
     pleine largeur sur mobile avec pastille teintée par type (`tone`) et ligne
     « PDF · 1.2 Mo ». Nouveau spec `attachments-mobile.spec.js` (360×705) ;
     il utilise `bypassCSP` car l'API e2e est en `http://` et la CSP nginx
     n'autorise que `https:` en `img-src` — **aucune image ne se charge en e2e
     sans ce contournement** (la prod, en https, n'est pas concernée).
115. **Barre d'outils du composer qui débordait à 320 px** (PR #374) — sous `sm`,
     « Fichier » et « Planifier » n'affichent que leur icône (`aria-label`
     conservant le mot visible), `shrink-0` sur « Envoyer » ; spec
     `composer-mobile.spec.js`. Desktop inchangé.
116. **CI `claude-fix` : checkout résilient sur le runner persistant** — le
     checkout échouait en `EACCES` sur des artefacts laissés en root ; checkout
     git manuel à la place.

## Itération 2026-10-15 — pushs PWA à l'heure, longs messages notifiés (1.4.5)

117. **Pushs PWA en retard de plusieurs minutes, ou seulement au déverrouillage**
     (PR #377) — pas les en-têtes Web Push (`Urgency: high` + `TTL` depuis la
     1.3.0) mais le **gating de présence** de `notifyMembers` : un `away` perdu
     quand l'OS gèle la PWA la laissait « présente » 150 s (`AWAY_AFTER_MS`) et le
     push de chaque message de cet intervalle était **sauté** ; une reconnexion en
     arrière-plan valait présence ; l'état envoyé dès `connect` pouvait se perdre
     (écouteurs posés après un `await`). Désormais les clients web déclarent
     `presenceProbe` et répondent à `presence:probe` : avant de retenir un push, le
     serveur sonde les sockets récentes (visible → retenu ; caché ou muet 4 s →
     push, différé hors de l'accusé de l'émetteur, socket muette marquée inactive).
     Seul `activity` marque une socket active. Web Push en parallèle avec
     `timeout` 10 s (`WEB_PUSH_OPTIONS`), Expo et web en parallèle, et le service
     worker affiche la notification avant tout `postMessage`. Les clients sans
     `presenceProbe` gardent l'ancien comportement. Les tests attendent les pushs
     différés avec `settleDeferredPushes()`.
118. **Long message sans aucune notification** (PR #378) — le corps complet partait
     dans la charge utile Web Push et Expo ; au-delà de 4 Ko (FCM 413, APNs,
     Expo `MessageTooBig`) l'envoi échouait, seulement journalisé. Typiquement les
     réponses de l'expert Claude. `pushExcerpt` (`server/src/socket.ts`) ne pousse
     qu'un extrait : 500 caractères « … » compris, 2 000 octets JSON au plus,
     découpe par point de code (jamais une paire de substitution coupée). La
     détection de mention lit toujours le corps complet. Test de bout en bout qui
     mesure le Web Push réellement chiffré.

## Itération 2026-10-16 — notifications push vers tous les appareils (1.4.6)

119. **Notif push non reçue sur le téléphone quand on est actif sur un autre
     appareil** (PR #387) — la détection de présence retenait les pushs de TOUS
     les appareils de l'utilisateur dès qu'une socket web/desktop était visible
     (« app sous les yeux sur le poste »). À la demande, ce comportement est
     retiré : un message concernant un membre est désormais poussé vers chacun de
     ses appareils, y compris celui qu'il regarde (contrepartie : notif système en
     plus de l'affichage in-app sur l'appareil actif). Suppression du sous-système
     de présence côté serveur et client (`webActivity`/`webPresence`, sonde
     `presence:probe`, pushs différés, heartbeat `activity`/`away`, drapeau de
     handshake `presenceProbe`). Seuls DnD, le niveau du salon (`none`/`mentions`),
     un compte désactivé et l'exclusion de l'auteur suppriment encore le push.
     Tests et TESTING.md mis à jour.

## Itération 2026-10-16 — déconnexion, scroll à l'ouverture, runner claude-fix (1.4.7)

120. **Notifs d'un compte déconnecté encore reçues sur l'appareil** (PR #390) —
     `onLogout` n'attendait pas `unsubscribePush()` : `setToken(null)` passait
     avant que la fonction n'atteigne, après son `await` local, le
     `if (getToken())`, et le `DELETE /web-push/subscribe` était sauté.
     L'abonnement restait lié à l'ancien compte, que le serveur continuait de
     pousser vers l'appareil. `onLogout` attend désormais le désabonnement (borné
     à 3 s). Les abonnements déjà orphelins se ré-attribuent à la reconnexion
     (upsert par endpoint) ou sont purgés au premier envoi en 410.
121. **Conversation ouverte au milieu au lieu du dernier message** (PR #391,
     issue #389) — le re-calage en bas sur le `load` des images était posé une
     seule fois au montage ; ChannelView restant monté (« Sélectionnez une
     conversation ») sans fil au démarrage, il ne s'attachait jamais — cas
     courant sur la PWA mobile —, et chaque vignette (80 → 256 px) repoussait le
     dernier message. Rejoué à chaque conversation, plus un ResizeObserver (fil +
     messages) ; seul un défilement de l'utilisateur décolle la vue du bas ; plus
     de chargement auto des anciens messages tant qu'on colle au bas. Test e2e
     `open-scroll-bottom` (démarrage à froid, images servies en retard) : rouge
     sur l'ancien code (704 px au-dessus du bas), vert avec le correctif.
122. **Label `claude:fix` sans effet** (PR #392) — disque plein sur le runner
     self-hosted : le runner a planté pendant `docker compose up -d --build`
     (« No space left on device » dans son `_diag`), sans log ni trace dans
     l'issue. Persistant, il empilait à chaque run les images orphelines et le
     cache de build. Nouvelle étape avant le build : purge (images orphelines,
     cache de build > 3 jours, puis tout le cache si besoin) et marge exigée
     (`RUNNER_MIN_FREE_GB`, 10 Go), sinon échec expliqué dans l'issue ; purge
     post-run. Prompt corrigé : « TypeScript ESM » (et non « pas de TypeScript »).

## Itération 2026-10-21 — « Supprimer pour moi » (1.4.8)

123. **Supprimer le message d'un autre** (PR #396) — on ne pouvait supprimer que
     ses propres messages. Sur le message d'un autre membre (DM, DM de groupe,
     salon, expert Claude), une action **« Supprimer pour moi »** (avec
     confirmation) le masque pour soi seul, sur tous ses appareils ; il reste
     intact pour son auteur et les autres membres. Son propre message garde la
     suppression pour tous. Nouvelle table `HiddenMessage (userId, messageId)`
     (migration additive, cascade avec le message ou le compte) et route
     `POST /channels/messages/:id/hide` (membres seulement, idempotente), qui
     émet `message:hidden` aux seuls appareils de l'appelant. Les messages
     masqués sont écartés de l'historique (et de son curseur), du premier non-lu,
     du non-lu de la barre latérale, de « marquer non lu » et de la recherche ;
     une réponse à un message masqué perd sa citation. App RN `mobile/` non
     touchée (non distribuée, la PWA en bénéficie). 7 tests backend + spec e2e
     `delete-for-me`.
124. **Runner `claude:fix` : caches Bun et npm** (PR #395) — le garde-fou de #392
     ne purgeait que Docker, alors que le cache de paquets de Bun
     (`claude-code-action` fait un `bun install` à chaque run) atteignait 6 Go sur
     un disque de 32 Go partagé. Cache Bun vidé au-delà de 2 Go
     (`BUN_CACHE_MAX_GB`), et sans condition avec le cache npm quand la marge
     manque ; suppression bornée à un sous-chemin fixe de `$HOME` ; marge par
     défaut ramenée à 5 Go.

## Itération 2026-10-21 (suite) — planification distincte de l'envoi (1.4.9)

125. **Message envoyé au lieu d'être planifié** (PR #398, issue #394) — à
     l'ouverture du panneau de planification, le bouton de confirmation
     « Planifier » était vert et aligné à droite, identique au bouton « Envoyer »
     de la barre juste en dessous et empilé pile au-dessus : un clic un peu bas
     envoyait le message tout de suite (au moins 3 fois signalé). Il est
     désormais bleu (`bg-slackblue`), libellé « Planifier l'envoi » avec l'icône
     d'horloge, et collé au sélecteur de date à gauche. Nouveau spec e2e
     `composer-schedule` ; `composer-mobile` (320 px) toujours vert.

## Itération 2026-10-21 (suite) — notifications de messages déjà lus (1.4.10)

126. **Notifications de messages lus depuis longtemps sur le PC** (PR #400) —
     depuis le push vers tous les appareils (1.4.6), Android livrait au
     déverrouillage (Doze) les pushs de messages déjà lus sur le PC, et rien
     n'effaçait jamais une notification lue ailleurs. Un « push de lecture »
     silencieux est exclu (Safari/iOS révoque l'abonnement après ~3, Chrome
     affiche « mis à jour en arrière-plan »). Chaque Web Push porte donc un
     jeton de lecture signé (`server/src/pushReadToken.ts`) ; à son arrivée, le
     service worker interroge `POST /auth/web-push/read-state`, ferme les
     notifications lues et n'affiche ni ne fait vibrer un message déjà lu, sans
     jamais laisser zéro notification visible (logique pure
     `shared/pushTriage.ts` ; au pire une notification silencieuse). Safari/iOS :
     affichage immédiat, nettoyage ensuite. L'app ferme aussi les notifications
     des conversations lues (ouverture, resynchro — notifications antérieures à
     la requête seulement —, lecture sur un autre appareil). Spec e2e
     `push-read-state` : vrais évènements push injectés par CDP
     (`ServiceWorker.deliverPushMessage`), sur le Chromium complet.

## Itération 2026-10-26 — onglet Stockage, photos compressées, dépendances (1.5.0)

127. **Photos compressées avant l'envoi** (PR #411, issue #410, pipeline
     `claude:fix`) — sur la PWA iOS, joindre une photo de la pellicule (~4 Mo,
     4032×3024) faisait attendre l'aperçu dans le composer : le fichier partait
     brut. `web/src/imageCompress.ts` borne la plus grande dimension à 1600 px
     (JPEG/WebP qualité 0,82, PNG ré-encodé en PNG, orientation EXIF
     appliquée) ; GIF/SVG, échec de décodage (HEIC…) ou résultat pas plus
     léger gardent le fichier d'origine. Spec e2e `image-compress`.
128. **Onglet « Stockage » de l'administration** (PR #413) — « X disponibles
     sur Y » pour le disque qui porte `UPLOAD_DIR` (barre fichiers du chat /
     système et autres données / disponible), fichiers du chat par type (types
     de `fileIcon`, du plus lourd au plus léger) et les 10 plus gros fichiers.
     `GET /uploads/storage` (admins) : `statfs`, volume groupé par MIME et
     extension ; le nom d'un fichier posté dans une conversation privée dont
     l'admin n'est pas membre, ou jamais envoyé, n'est pas renvoyé. Au passage,
     la modale d'administration ne déborde plus de l'écran sur mobile (texte
     long sur une ligne). Tests : 2 backend + spec e2e `admin-storage`.
129. **Dépendances** — 8 PR Dependabot mergées une par une, chacune rebasée et
     en CI verte : claude-code-action 1.0.251, zod 4.6.7, React 19.3.1,
     @types/node / Vitest 5.0.5 / PostCSS, ESLint 10.13 + typescript-eslint +
     @eslint-react 5.28 (#412, qui remplace #405), express 5.3.0 (correctifs CVE
     de `qs` et `proxy-addr`) + nodemailer 10.1.1 + DOMPurify 3.4.17,
     emoji-picker-react **5.0.0** (le sélecteur affiche les emoji natifs du
     système au lieu des images Apple ; vérifié à la main, aucun e2e ne l'ouvre)
     et le groupe Tauri (#406) : plugins notification 2.7 et updater 2.14 côté
     npm, `Cargo.lock` aligné à la main (`check:tauri`), build Windows signé
     validé par `desktop-installer` avant le merge.

## Itération 2026-10-28 — non-lus des sections repliées (1.5.1)

130. **Pastille de non-lus sur une section repliée** (PR #415) — replier une
     section de la barre latérale (Salons, Messages directs, Claude) cachait
     les pastilles « Non lu » de ses conversations : un nouveau message y
     passait inaperçu. Repliée, la section affiche à droite de son en-tête le
     nombre de conversations non lues, dans la teinte et à l'aplomb des
     pastilles des lignes ; l'infobulle le précise (« Déplier Salons
     (2 conversations non lues) »). Dépliée, rien ne change ; comme les
     pastilles, le compte ignore la conversation affichée. Web, PWA et
     desktop. Spec e2e `sidebar-sections`.

## Itération 2026-10-28 (suite) — alerte disque presque plein (1.5.2)

131. **Alerte disque presque plein** (PR #417) — toutes les heures (même
     cadence que la purge des pièces jointes), le serveur mesure le disque qui
     porte `UPLOAD_DIR` (`statfs`). Au franchissement de 90 %, puis de 95 %, il
     poste dans `support-dev` le taux d'occupation, la place restante et un
     renvoi vers Administration → Stockage. Une alerte par palier, réarmée
     2 points en dessous ; le palier signalé vit en mémoire (un redémarrage
     répète l'alerte du palier en cours). Test unitaire `diskAlert`.

## Itération 2026-10-29 — démarrage PWA sur réseau instable (1.5.3)

132. **Démarrage de la PWA sur réseau instable** (PR #419) — au lancement sur
     mobile, l'app rouvre la dernière conversation. Liste des salons lente :
     elle s'affichait vide (« Aucun salon ») puis l'écran basculait sur la
     conversation ; l'écran « Chargement… » tient désormais jusqu'à son
     arrivée. Première requête en échec : seule elle rouvrait la conversation,
     la resynchro du socket remplissait la liste sans la rouvrir ; c'est
     maintenant la première liste qui aboutit, une fois par connexion (changer
     « Ne pas déranger » depuis la liste ne saute plus dans la conversation).
     Ouverture depuis une notification : le lien profond passe avant les
     étapes réseau du service worker. Spec e2e `cold-start-network`.

## Itération 2026-10-29 (suite) — salons gérés par leurs membres (1.6.0)

133. **Un groupe de discussion devient un salon privé, géré par ses membres** (PR #421) —
     on ne pouvait ni quitter un groupe (DM à plusieurs), ni le modifier, ni y ajouter
     quelqu'un : chaque changement de participants faisait créer un nouveau groupe et les
     listes s'encombraient. Modèle Slack, décidé avec le propriétaire : la section Salons
     regroupe salons publics et privés, Messages directs ne garde que les conversations à deux
     (+ « Mes notes »). Règles (`server/src/routes/channels.ts`, miroir client
     `web/src/channelRules.ts`) : **tout membre** ajoute, retire, renomme, décrit et quitte ;
     **seul un admin** supprime un salon ou change sa visibilité (le créateur perd la
     suppression qu'il avait depuis la 1.4.3) ; « Général » ne se modifie que par un admin et
     ne se quitte ni ne se supprime ; un **salon privé n'existe que pour ses membres, admins
     compris** (404 — d'où l'abandon d'un onglet d'administration qui les aurait listés) ; le
     dernier membre qui quitte un salon privé le supprime avec ses fichiers (le bot ne compte
     pas ; `support-dev` garde son historique). Les personnes ajoutées voient tout
     l'historique (avertissement avant l'ajout). **Migration `20261029000000_private_salons`** :
     `Message.kind`, `Membership.hiddenAt`, et conversion des DM à trois personnes ou plus en
     salons privés nommés d'après leurs membres (80 caractères au plus) — messages, fichiers,
     membres et non-lus conservés ; DM à deux, notes et conversations d'expert intouchés.
     ⚠️ **Conversion à sens unique : `pg_dump` avant le déploiement** (aucune sauvegarde de la
     base n'existait sur le serveur de prod). Clients antérieurs : `POST /channels/dm` à
     plusieurs crée ou rouvre un salon privé ; `GET /users` et les ajouts écartent le bot et les
     comptes désactivés.
134. **Créer et gérer comme dans Slack** — « + » à côté de Salons (Créer un salon en trois
     étapes : nom, visibilité, personnes avec « Ignorer pour l'instant » ; Parcourir les
     salons publics, suppression par un admin) et de Messages directs (Nouveau message : une
     personne = DM, plusieurs = salon privé au nom proposé, le salon déjà formé avec ces
     personnes est proposé plutôt qu'un double). La recherche (« Rechercher… ») ne sert plus à
     créer, garde ses raccourcis et montre aussi les salons partagés avec une personne. Panneau
     **« Détails »** (bouton Détails, lien « N membres », menu contextuel) : nom, description,
     visibilité, membres, quitter, supprimer — remplace les fenêtres Modifier et Membres. Menu
     contextuel : Détails, Quitter, Supprimer (admins), **Masquer** une conversation directe
     (elle revient au prochain message ; masquer la marque lue). Salons triés par nom.
135. **Trace des changements** — messages de service dans le salon (« Charles a ajouté Bob au
     salon », « Bob a quitté le salon », renommage, visibilité, arrivée) : diffusés sur
     `message:system`, jamais notifiés, ni non lus, ni aperçu, ni cherchables, ni modifiables,
     ni réactions, ni réponses. Toasts « X vous a ajouté » / « X vous a retiré du salon »
     (`channel:created.addedBy`, `channel:removed.reason/by`).
136. **Relecture critique avant la PR** (deux relecteurs, serveur et client) : neuf points
     corrigés et couverts par des tests — salon privé où ne restait que le bot jamais
     supprimé, retraits croisés simultanés, historique de `support-dev` effacé au départ de son
     dernier membre, `channel:unread` d'un non-membre qui trahissait l'existence d'un salon
     privé, non-lu caché bloqué dans le badge après un masquage, « Général » qui passait devant
     la conversation directe dans la recherche, conversation masquée qui redisparaissait, non-lus
     parasites sur les clients antérieurs (d'où `message:system`), salon fantôme après une
     coupure. Tests : 314 backend (`channel-manage` réécrit, `socket/salons`), 31 e2e
     (`salons-manage`, six parcours) ; migration vérifiée sur une base jetable.

## Itération 2026-10-29 (fin) — admins du salon (1.6.1)

137. **Chaque salon a ses admins** (PR #423) — en 1.6.0, seuls les admins du chat changeaient
     la visibilité d'un salon ou le supprimaient : pour protéger un salon resté public (public
     par défaut depuis toujours), ses membres devaient y faire entrer un admin du chat, qui
     lisait alors tout l'historique. Modèle Slack (gestionnaires de canal), décidé avec le
     propriétaire : le **créateur est admin du salon** ; un admin du salon (ou du chat) change
     la visibilité — rendre public un salon privé se confirme —, supprime le salon, nomme ou
     retire des admins (`PATCH /channels/:id/members/:userId { role }`) et peut seul exclure un
     admin ; tout membre ajoute, retire un simple membre, renomme et quitte. Un salon garde
     **toujours un admin** tant qu'il y reste quelqu'un : au départ du dernier, le plus ancien
     membre actif prend le relais (message de service) ; retirer le rôle au dernier est refusé
     (`409 last_admin`). Pas de rôles hors des salons gérés (DM, conversations d'expert,
     « Général », `support-dev`). `Membership.role`, migration additive
     `20261029150000_salon_admins` ; attribution silencieuse au démarrage du serveur
     (`ensureSalonAdmins` : le créateur, sinon le plus ancien membre actif) ; `adminIds` dans
     les salons et dans `channel:members`. Rôles et relais passent par une transaction courte
     qui verrouille la ligne du salon (départs simultanés). Un salon privé reste invisible des
     non-membres, admins du chat compris.
138. **Côté appli** — badge « Admin » dans « Détails » › « Membres », boutons « Nommer admin » /
     « Retirer admin », droits recalculés en direct quand on est nommé, confirmation « Rendre ce
     salon public ? Tout le monde pourra le trouver et lire tout son historique. »,
     « Vous serez admin de ce salon. » à la création, avertissement quand le seul admin s'en va ;
     le bot n'est jamais proposé comme admin ; le panneau « Détails » tient enfin sur mobile
     (débordement horizontal hérité de la 1.6.0).
139. **Relecture critique avant la release** (deux relecteurs, un correcteur) : un vrai trou
     corrigé — renommer un salon en `support-dev` neutralisait les gardes et laissait un simple
     membre évincer les admins puis prendre leur place ; ce nom est désormais réservé
     (`409 reserved_name`). Sept autres points corrigés (créateur désactivé à la reprise des
     salons existants, bot compté au départ du dernier membre, reprise diffusée aux clients déjà
     connectés, tests de concurrence…). Reste ouvert : désactiver le compte du seul admin d'un
     salon ne transmet pas le rôle (seuls le départ, le retrait et la suppression définitive le
     font). Tests : 341 backend, 34 e2e (`salons-manage` : 9 parcours) ; migration appliquée sur
     une base neuve. Numérotée 1.6.1 à la demande du propriétaire.

## Itération 2026-10-30 — admin du salon désactivé (1.6.2)

140. **Un compte désactivé n'est plus admin du salon** (PR #433) — reste ouvert de la 1.6.1 : le
     seul admin d'un salon, une fois son compte désactivé, gardait le rôle, et plus personne
     dans le salon ne pouvait changer sa visibilité, le supprimer ni nommer un admin (la
     reprise du démarrage préférait même un créateur désactivé). Désormais seuls les admins
     **au compte actif** comptent : à la désactivation (`PATCH /auth/users/:id`), là où il était
     le dernier admin actif, le plus ancien membre actif prend le relais (« … est maintenant
     admin du salon ») ; réactivé, il retrouve son rôle — ou reprend un salon resté sans admin
     actif. Un compte désactivé sort d'`adminIds`, ne compte pas comme dernier admin
     (`409 last_admin`), se retire comme un simple membre et ne peut pas être nommé
     (`403 target_disabled`) ; faute de membre actif, personne n'est nommé. Au démarrage,
     `ensureSalonAdmins` reprend en silence les salons qu'une 1.6.1 laissait à un compte
     désactivé. Rien ne remonte à l'admin du chat : un salon privé reste invisible des
     non-membres. Pas de migration.
141. **Côté appli** — badge « Désactivé » dans « Détails » › « Membres » d'un salon (pas dans
     « Général », dont tout le chat est membre — choix du propriétaire), pas de « Nommer admin »
     pour un compte désactivé ; la seule admin qui quitte un salon dont les autres membres sont
     désactivés est prévenue que personne ne prendra le relais.
142. **Relecture indépendante avant la release** — rien de grave ; trois points corrigés : un
     compte désactivé pendant qu'il crée un salon n'en reste plus le seul admin (vérification
     après la création), l'avertissement de départ ne promet plus un relais impossible, et le
     filtre qui écarte le bot ne dépend plus de l'ordre de chargement des modules (`notify.ts`
     chargé le premier, comme dans certains tests : le bot pouvait devenir admin).
143. **Seconde relecture** (PR #434, arrivée après le merge de #433 ; trois angles — invariant et concurrence, confidentialité, client et
     tests —, chaque point soumis à un contradicteur) : rien de grave, quatre points mineurs
     corrigés. Un ajout de membres revérifie lui aussi l'admin du salon après coup (désactivation
     tombée pendant l'ajout). Un admin réactivé pendant le choix d'un successeur — le verrou du
     salon ne couvre pas le statut des comptes — retrouve son rôle sans être annoncé comme
     nouvel admin. Quitter un salon privé dont les autres membres sont désactivés ne promet plus
     qu'« un membre pourra vous ajouter à nouveau ». Un test passait même si le salon était
     supprimé. Les courses sont désormais forcées dans les tests (verrou Postgres sur la ligne
     d'un compte, transaction interceptée), et chaque test échoue sans son correctif. Écarté par
     le contradicteur : un « oracle de temps » sur les salons privés de la personne désactivée
     (rien n'est exposé, la suppression définitive avait déjà ce profil). Limite connue : une
     appli desktop 1.6.1 non encore mise à jour affiche le code brut `target_disabled` si l'on
     nomme admin un compte désactivé. Tests : 350 backend, 38 e2e (`salons-manage` : 13 parcours).
144. **Dépendances** (Dependabot, #425–#432) : Prisma 7.10.1 (client, adaptateur pg, CLI), multer
     2.5, nodemailer 10.2.1, emoji-picker-react 5.1, Vite 8.3.5 (serveur), ESLint
     (typescript-eslint 8.72, plugin React), CLI Tauri 2.12.4, et trois actions de CI
     (claude-code-action, setup-python, rust-cache). Aucun changement fonctionnel attendu.
145. **Release 1.6.2 restée en brouillon, job `publish` fiabilisé** (PR #435) — le job `publish`
     de `release.yml` (softprops/action-gh-release v3.0.3) a échoué deux fois sur « Unexpected
     error fetching GitHub release … HttpError » : face à un brouillon, l'action réécrit d'abord
     toute la release (tag_name, name, body, prerelease…) avant de la publier, et GitHub a
     répondu 500 à cette réécriture, comme à `gh release edit --draft=false --prerelease=false
     --latest` ; un PATCH `draft=false` seul est passé (publication manuelle, installeur et
     `latest.json` vérifiés avant). Le job envoie désormais ce PATCH minimal lui-même (trois
     essais contre les 5xx passagers), vérifie avant publication que le drapeau `prerelease`
     du brouillon correspond au tag, puis que `/releases/latest` pointe sur la release —
     jamais sur une pré-release. Relancer le job est sans risque. Éprouvé au prochain tag.

## Itération 2026-11-02 — coller une liste à puces (1.6.3)

146. **Une liste collée garde sa mise en forme** — une liste à puces copiée depuis une réponse
     de Claude, un Google Docs, Word ou un mail arrivait à plat dans le composer, sans puces ni
     retraits, et perdait son gras et son code : Chromium (donc aussi WebView2, l'appli de
     bureau) ne met pas les puces dans le texte brut du presse-papier, c'est le CSS qui les
     dessine. Au collage, le composer relit la version HTML et la traduit en Markdown
     (`web/src/pasteMarkdown.ts`) : listes imbriquées et numérotées — y compris les fausses
     listes de Word et d'Outlook (paragraphes `mso-list`, libellés « c) » ou « Article 2 - »
     gardés) et les sous-listes de Google Docs rangées à côté des `<li>` —, gras, italique,
     barré, code, liens, titres, citations, blocs de code et tableaux (au moins 2×2 ; un tableau
     de mise en page, comme une signature de mail, ne garde que son texte). La mise en forme
     est portée par chaque morceau de texte, puis écrite au rendu : un mot que Google Docs
     coupe en deux reste d'un seul tenant, et un marqueur collé à une lettre laisse sortir la
     ponctuation pour rester valide. Le `display` du style copié est respecté (blocs, lignes
     flex), le texte des boutons et des images (alt) est gardé comme dans le texte brut. Collé
     en milieu de ligne, un bloc reçoit les lignes vides qu'il lui faut. Le collage reste
     natif quand le HTML n'apporte aucune mise en forme, quand le résultat tient sur une ligne
     (quelques mots copiés dans un titre ou un élément de liste), quand on ne colle que du code
     (VS Code, `<pre>` nu, diff GitHub : il arrive tel quel), quand le texte brut est déjà du
     Markdown (bouton « Copier » d'une IA), dans un bloc ``` en cours de saisie et au
     Ctrl+Maj+V (Firefox compris). L'insertion passe par `execCommand("insertText")` : Ctrl+Z
     annule le collage d'un coup ; au-delà de ~140 lignes, insertion directe (sans annulation
     native), `execCommand` gelant l'onglet (2,6 s pour 1 500 lignes). Même traitement dans la
     modification d'un message et d'un message planifié ; les sous-listes s'affichent en puces
     creuses, puis carrées.
147. **Relecture indépendante** (une passe, 18 points reproduits, dont deux sérieux : gros
     collage qui gelait l'onglet, code de VS Code abîmé — retrait perdu, `*` ajoutés) : tous
     corrigés par la refonte ci-dessus. Tests : e2e `paste-markdown` (5 parcours : vrai
     Ctrl+C / Ctrl+V d'une réponse rendue puis envoi, sources Word, Google Docs, Gmail, tableaux
     et code, modification d'un message, 25 cas limites dont 12 issus de la relecture qui
     échouaient avant, collage en milieu de texte, blocs de code ouverts, Markdown déjà écrit,
     3 000 éléments collés en moins d'une seconde) ; le premier parcours échoue sans le
     correctif.
148. **Seconde relecture** (vérification des 18 correctifs et recherche de nouveaux défauts
     sous trois angles — rendu Markdown, copies réelles, intégration —, arrêtée avant ses
     derniers contre-examens et triée à la main) : les défauts confirmés sont corrigés.
     - Un bloc de code contenant `# commentaire`, des accents graves ou `**` faisait coller
       toute la réponse en brut (le titre `#` devenait un H1) : le texte brut n'est plus pris
       pour du Markdown source que si ses marqueurs sont absents du texte de la page.
     - Gras, italique et barré s'écrivent en pile, le plus durable à l'extérieur
       (`*Voir **(annexe)**, page 3*`, et non `*Voir* ***(annexe)****…` que le rendu
       appariait mal) ; le code garde son gras ; les bords sont jugés comme le rendu
       (micromark : un emoji compte comme une lettre) ; barré et gras collés à une lettre
       gardent le barré ; un `\`, `*` ou `` ` `` du texte collé à un marqueur est échappé.
     - Paragraphe tronqué en CSS (`-webkit-box`) plus découpé ; pastilles de source d'une IA
       (`inline-flex`) gardées dans la phrase ; `<code>` d'une ligne flex en ligne.
     - Tableaux : un drapeau ou un badge (sous des en-têtes `<th>`) n'en fait plus une mise en
       page, des paragraphes dans une cellule non plus ; une seule ligne copiée reste une ligne.
     - Bloc de code GitHub ou Sphinx copié seul (`<pre>` sans `<code>`, langue sur le parent) :
       de nouveau entouré de ```, avec sa langue ; SyntaxHighlighter (Confluence) : un seul bloc,
       sans numéros ni barre ; l'étiquette « python » et le bouton « Copier » posés dans le
       même `<pre>` ne sont plus dans le code.
     - Les boutons ne sont écartés que par leur libellé d'outil (« Copier », « Copy code »…) :
       les questions d'une FAQ près d'un bloc de code restent.
     - Liens : affiché sans `https://` (« exemple.fr »), il reste un lien ; `!` juste avant un
       lien est échappé (sinon c'est une image). Deux listes du même type à la suite gardent
       leur numérotation (`1)`, `*`). Formules KaTeX et MathML : source TeX (`$E = mc^2$`) ou,
       dans une vraie copie Chromium qui ne la garde pas, texte linéaire (`a/b`, `c^2`), en
       code. Un `<details>` fermé ne donne que son titre ; la description d'image générée par
       Office est ignorée ; une ligne commençant par du code à accents graves n'est plus
       échappée à tort.
     Tests : 20 cas limites et une vraie copie d'une réponse au bloc de code commenté ajoutés
     à `paste-markdown` (tous échouent sur la version précédente).

## Itération 2026-11-03 — appui long, nom de salon long, alerte disque du TSE (1.6.4)

149. **Menu d'un message par appui long** (#439, PR #440) — la barre d'actions d'un message
     (Réagir, Répondre, Transférer, Modifier, Supprimer) n'apparaissait qu'au survol : au
     tactile (PWA iOS/Android), Modifier et Transférer étaient inaccessibles. Un appui long (ou
     un clic droit) la révèle, un tap à côté la ferme ; `useLongPress` sort de la Sidebar
     (`hooks/useLongPress.ts`) et le menu natif de WebKit est neutralisé sur pointeur grossier.
     Le premier clic après un appui long n'est plus avalé. Test e2e tactile `message-actions-mobile`.
150. **Nom de salon très long sur mobile** (#438, PR #441) — la liste des conversations, sans
     `min-w-0`, prenait la largeur complète d'un nom long (ancien groupe nommé d'après ses
     membres, jusqu'à 80 caractères) : la page défilait horizontalement (544 px sur un écran de
     390). `min-w-0` sur le conteneur de la Sidebar et l'`aside`. Test e2e
     `sidebar-mobile-overflow` (gabarit iPhone), rouge sans le correctif.
151. **Alerte disque du serveur TSE** (PR #442) — le script fourni pour le TSE affichait une
     `MessageBox`, invisible sous une tâche planifiée et répétée à chaque passage. Le serveur du
     chat reçoit désormais l'état d'un disque distant par `POST /support/disk-alert` (secret
     `SUPPORT_NOTIFY_TOKEN`, chiffres et non texte libre : il compose lui-même le message) et
     poste dans support-dev (« ⚠️ Disque C: du serveur TSE01 occupé à 91 % : il reste 42,3 Go
     sur 500,0 Go. »). `ops/alerte-disque.ps1`, en tâche horaire sous SYSTEM : paliers 50, 20
     puis 10 Go libres, une alerte par palier et par disque, réarmée 5 Go au-dessus ; envoi raté
     rejoué au passage suivant ; `-Test` pour vérifier l'installation ; compatible Windows
     PowerShell 5.1 (TLS 1.2, UTF-8 avec BOM). Installation dans `ops/README.md` : dossier
     `ProgramData\MurgaChat` fermé aux utilisateurs du TSE (il porte le jeton). Contrôle du
     secret et diffusion factorisés avec `/support/notify`. 3 tests backend (353).
     Paliers relevés à 100, 70 puis 50 Go libres à l'installation sur le TSE (le premier
     prévient plus tôt).

## Itération 2026-11-06 — accusés de lecture (1.6.5)

152. **Accusés de lecture** (PR #445) — rien ne disait qui avait vu un message. Sous le dernier
     message qu'un membre a eu à l'écran, son avatar (5 au plus, puis « +N »), avec les noms au
     survol ; au survol d'un message (appui long sur mobile), « Vu par … » sous la barre
     d'actions, sans « pas encore vu ». « Vu » = affiché, fenêtre active : le client signale le
     message le plus récent visible au rendu du fil, au défilement (300 ms au plus) et au retour
     sur la fenêtre (`channel:read { channelId, messageId }`) ; le serveur relit son horodatage
     dans ce salon, avance `lastReadAt` et la nouvelle colonne `Membership.seenAt` sans jamais
     reculer, puis diffuse `channel:seen` dans la room du salon (ses seuls membres).
     `GET /channels/:id/messages` renvoie les positions vues (`reads`) au chargement initial.
     `seenAt` est distincte de `lastReadAt`, que « Marquer comme lu / non lu » et le masquage
     d'une conversation directe déplacent sans rien afficher ; migration additive, vide au
     déploiement (rien n'est déduit de l'historique). Personne n'apparaît sous ses propres
     messages ni sous ceux d'avant son arrivée dans le salon. Effet voulu sur la reprise :
     l'ouverture ne marque plus tout lu, la lecture avance avec l'affichage, et rouvrir une
     conversation quittée en cours de route reprend au premier message jamais affiché
     (« Nouveaux messages ») ; le badge d'un autre appareil ne s'efface qu'une fois la
     conversation lue jusqu'en bas. Sans `messageId` (client antérieur, « Marquer comme lu »),
     lecture complète comme avant. 6 tests backend (359), e2e `read-receipts` (message direct,
     salon à trois, lecture partielle et reprise).

## Itération 2026-11-06 — « Vu par » au survol des avatars (1.6.6)

153. **« Vu par » au survol des avatars seulement** (PR #452) — retour sur la 1.6.5 : le survol
     d'un message (ou l'appui long sur mobile) affichait aussi « Vu par … » sous sa barre
     d'actions. Il ne montre plus que cette barre ; les noms se lisent au survol des avatars
     posés sous le message. Au tactile, sans survol (le `hover` de Tailwind 4 ne s'applique
     qu'aux pointeurs qui survolent), les noms n'étaient visibles que par cet appui long :
     toucher les avatars les affiche désormais, toucher ailleurs les masque. E2E
     `read-receipts` : survol du message sans « Vu par », parcours sur téléphone (50 e2e).

## Itération 2026-11-06 — « Mes notes » d'office, failles des dépendances (1.6.7)

154. **« Mes notes » affichée d'office** (PR #454) — la conversation avec soi-même, épinglée en
     tête de la barre latérale depuis la 1.4.1, n'existait qu'une fois ouverte par la recherche
     ou « Nouveau message » : un compte qui ne l'avait jamais ouverte ne la voyait pas. Le
     serveur la crée à l'inscription, juste après l'ajout à « Général », et rattrape au démarrage
     les comptes qui ne l'ont pas encore (bot `claude` exclu, sans effet au démarrage suivant ;
     un client déjà connecté la reçoit par `channel:created`). Rien ne change côté clients.
     Tests : 361 backend, e2e `self-notes` (visible dès la création du compte, sans doublon).
155. **Failles des dépendances serveur et web** (PR #455) — `npm audit` signalait des failles
     hautes dans des dépendances indirectes du serveur, atteignables sans être connecté
     (`express.json()` et la poignée de main engine.io passent avant toute authentification) :
     ws 8.21.3, engine.io 6.6.11, socket.io-parser 4.2.7, body-parser 2.4.0, fast-uri 3.1.9.
     Côté web : socket.io-parser 4.2.7, engine.io-client 6.6.7, @xmldom/xmldom 0.8.15 (aperçu
     des `.docx`). `npm audit fix --package-lock-only` sans `--force` : seuls les lockfiles
     changent, `npm audit --omit=dev` ne trouve plus rien en production. Restent des failles de
     l'outillage de dev seul (eslint, workbox), que `--force` corrigerait en rétrogradant
     eslint 10 → 9 : laissées volontairement.
156. **Dépendances** (Dependabot, #446–#450) : typescript-eslint 8.72.1, @eslint-react 5.28.8,
     nodemailer 10.3.1, emoji-picker-react 5.1.4, read-excel-file 9.3.14, postcss 8.5.32,
     claude-code-action 1.0.264, et plugins Tauri notification 2.8 / updater 2.14.1 avec crates
     alignées dans `Cargo.lock` (installeur Windows construit avant le merge). Aucun changement
     fonctionnel attendu.

## Itération 2026-11-09 — « Copier » au clic droit, point rouge du tray, pipeline `claude:fix` (1.6.8)

157. **Pipeline `claude:fix` : PR vérifiée avant d'être annoncée** (PR #463) — les PR #440 et #460 sont
     arrivées rouges sur l'e2e sans que rien ne le signale : le job se terminait à l'ouverture de
     la PR, et pour #460 Claude n'avait lancé que 3 tests e2e sur 51. Claude rejoue désormais
     toute la suite avant de pousser (`.github/scripts/e2e-local.sh` : stack isolée, Playwright à
     la version du lockfile, aucun fichier root laissé dans le workspace). Le job attend ensuite
     le verdict de `tests.yml` (`.github/scripts/wait-pr-ci.sh`), relance Claude sur les logs si
     la CI est rouge (deux réparations au plus, sur la même branche) et ne prévient le chat qu'à
     la fin, en signalant une CI encore rouge ou sans verdict. Environ 5 minutes de plus par run
     sur le runner ; `timeout-minutes` passe de 60 à 120. Aucun changement applicatif.
158. **« Copier » au clic droit sur un message** (#457, PR #460) — le clic droit neutralise le
     menu natif du navigateur au profit de la barre d'actions (#439), qui ne proposait aucune
     copie. Bouton « Copier » (API Clipboard, repli `execCommand` en contexte non sécurisé, retour
     « Copié ✓ »), masqué pour un message sans texte et disponible aussi à l'appui long. Test e2e
     `message-copy`. Le test `read-receipts` survole désormais le bord gauche du message : à
     1000 px de large, la barre élargie recouvrait le centre de la ligne.
159. **Point rouge du tray fiable** (#458, PR #461) — sur desktop Windows et TSE, le point du tray
     dépendait du seul événement socket `notification`, filtré par le niveau de notification et
     « Ne pas déranger », et perdu à une reconnexion. Il suit maintenant le compteur de non-lus,
     comme l'icône de la barre des tâches, et s'efface dès qu'un salon est lu. Comportement propre
     au build Tauri : pas de test automatisé.
160. **Diagnostic desktop étiqueté « web »** (#459, PR #462) — la détection passait par
     `window.__TAURI__`, absent en Tauri v2 sans `withGlobalTauri`. Elle utilise maintenant
     `__TAURI_INTERNALS__`, comme `isTauri()`. Même correction sur le `platform` annoncé au socket.

## Itération 2026-11-10 — le clic droit sur un message (1.6.9)

161. **Clic droit sur un message : un vrai menu** (#457, PR #465) — la 1.6.8 annonçait « Copier » au
     clic droit, mais le clic droit ne faisait qu'épingler la barre déjà visible au survol, et
     bloquait le menu du navigateur même sur du texte sélectionné. Le test e2e de #460 ne pouvait
     pas échouer. Le menu d'actions s'ouvre désormais à l'endroit du curseur, avec « Copier ». Le
     menu du navigateur reste disponible sur du texte sélectionné et dans le champ de modification.
     L'appui long ne change pas.
162. **Clic droit et copie sur une sélection de plusieurs messages** (#457, PR #466) — seul le message
     où la sélection commençait gardait le menu du navigateur : sur les autres, le clic droit
     restait bloqué. Tout message touché par la sélection le garde maintenant, quel que soit le
     sens du glissé, comme les liens et les médias à la souris. Le texte copié n'embarque plus
     l'interface (barre d'actions, heure masquée des messages groupés, initiales d'avatar,
     réactions, accusés de lecture, séparateur « Nouveaux messages »). Les tests e2e `message-copy`
     font de vrais glissés de souris : `selectText()` ne pouvait révéler aucun de ces défauts.

## Itération 2026-11-10 (suite) — notifications Android et Windows (1.6.10)

163. **Pushs Android sans attente réseau, lecture au retour du tray** (PR #468) — depuis #400, le
     service worker demandait au serveur si le message était lu avant d'afficher chaque push, soit
     jusqu'à 2,5 s d'attente au réveil d'un téléphone. Un push de moins de 30 s n'attend plus que
     300 ms ; un push retenu en route (Doze) vérifie toujours d'abord. Le serveur journalise le
     délai réel (`delivered after`). Sur Windows, la lecture n'était pas signalée au retour du tray
     (`desktop:presence` sans écouteur) : la conversation rouvrait sur son premier non lu. Les toasts
     ont maintenant un tag : une entrée par conversation, retirée une fois lue. Rien pour la
     conversation ouverte au premier plan de l'appareil, et une seule alerte si le socket et le push
     arrivent ensemble. Pas encore vérifié sur un vrai téléphone ni sur un vrai Windows.
164. **Point du tray pour la conversation ouverte sans le focus** (PR #469) — un message reçu dans la
     conversation restée ouverte, fenêtre dans le tray ou sans le focus, n'allumait ni le point du
     tray ni le compteur de la PWA : le salon était lu d'office dès qu'il était ouvert. Il faut
     maintenant aussi que la fenêtre soit active, et le non-lu local s'efface au retour. Testé avec
     un faux runtime Tauri : le rendu réel du point reste à vérifier sous Windows.

## Itération 2026-11-10 (suite) — une seule installation sur le TSE (1.6.11)

165. **Une installation par serveur, plus une par session** (PR #471) — en `installMode: "both"`, un
     compte standard n'a pas d'UAC : l'installeur et l'auto-updater passaient sans rien dire en « pour
     moi » et créaient une copie dans `%LOCALAPPDATA%\Programs\Chat`, sans toucher à Program Files.
     L'installeur refuse désormais cette copie quand une installation machine existe : il retire la
     copie privée, repointe son démarrage auto et relance la copie commune, sauf si celle-ci est plus
     ancienne. Un admin met à jour la copie commune, et un compte standard qui l'utilise n'a plus de
     bannière (`can_self_update`). Build Windows réel validé, scénarios testés sous Wine avec un compte
     standard simulé : l'UAC et les sessions RDS restent à vérifier sur le vrai TSE. À noter : une
     désinstallation « pour tous » laisse son entrée HKLM (`PREUNINSTALL` finit en
     `SetShellVarContext current`).

## Itération 2026-11-17 — le logo de Murgat Chat (1.6.12)

166. **Le logo de Murgat Chat remplace le « # »** — le logo de l'entreprise (poissons et vagues)
     dans une bulle de discussion, dessiné par l'équipe, vectorisé (potrace) depuis ses fichiers.
     Dans l'onglet du navigateur : `web/public/favicon.ico`, un rendu par taille (16, 32 et
     48 px) pour que le navigateur prenne celui de l'écran au lieu de rétrécir un seul dessin ; à
     16 px le trait est très légèrement épaissi, sinon les six vagues ne font qu'une trame grise.
     La bulle y est pleine (blanche) pour se voir aussi sur un onglet sombre. Dans la barre
     latérale : le logo blanc (40 px) à gauche de « Chat Workspace », intégré au bundle
     (`web/src/brand/`, import `?inline`) pour s'afficher hors ligne et dans l'appli de bureau.
     Restent au « # » : l'icône de la PWA installée, l'appli de bureau Windows, l'appli mobile et
     l'écran de connexion. Test : e2e `branding.spec.js`.

## Itération 2026-11-18 — « Murgat Chat » en tête de la barre latérale (1.6.13)

167. **Le titre de la barre latérale devient « Murgat Chat »** — à droite du logo, « Chat
     Workspace » laisse la place au nom de l'application, celui de l'onglet du navigateur et de
     la PWA installée ; même titre en tête de la liste des conversations de l'appli mobile.
     Test : e2e `branding.spec.js`.

## Itération 2026-11-18 (suite) — les logos de l'équipe partout (1.6.14)

168. **Les logos dessinés par l'équipe remplacent le « # » et le premier tracé** — quatre
     versions vectorielles (pleine ou en contour, blanche ou noire), rangées dans
     `web/src/brand/sources/`. Onglet : le kit « plein noir » (`favicon.svg`, bulle noire sur un
     onglet clair, blanche en mode sombre ; `favicon.ico` 16 / 32 / 48 px pour Safari). Barre
     latérale et en-tête de l'écran de connexion : le logo « vide blanc ». Appli Windows (`web/src-tauri/icons/`) et PWA (icônes du
     manifest, icône adaptative Android, icône iOS de 180 px) : le logo « plein blanc » sur une
     tuile aubergine (`sources/icone-appli.svg`), un peu plus grand en 16 et 24 px ; le badge
     des notifications Android est la bulle seule. Dans `icon.ico`, l'entrée 32 px vient en
     premier : Tauri prend la première entrée comme icône de fenêtre et de zone de
     notification (l'ancien .ico n'avait qu'une image de 16 px). L'appli native
     (`mobile/`) suit au point 169. Test : e2e `branding.spec.js`.

## Itération 2026-11-18 (fin) — l'appli Android native aux couleurs de Murgat Chat

169. **Les logos dans l'appli native, et l'APK de retour dans les releases** — l'appli
     React Native (`mobile/`, Expo 51) est gelée côté fonctionnalités depuis le pivot PWA,
     mais encore installée chez certains. Elle n'avait aucune icône (celle d'Expo par défaut).
     `mobile/assets/` : icône de l'appli, icône adaptative Android (bulle « plein blanc » dans
     la zone sûre, fond aubergine, servant aussi d'icône monochrome pour les thèmes
     d'Android 13), écran de démarrage, petite icône des notifications (blanche, teinte
     aubergine) ; logo « vide blanc » dans l'en-tête de la liste des conversations (36 dp) et
     au-dessus de la carte de connexion (56 dp). Build : `.github/workflows/android.yml` (Node
     20, JDK 17, prebuild + Gradle), sur les PR qui touchent `mobile/`, à la main, et dans
     `release.yml` APRÈS `publish` — un échec Android ne retient jamais l'installeur Windows.
     Contrôles : aucun serveur figé, icône adaptative présente, **même certificat que l'APK
     0.6.1** (sinon elle ne s'installe pas par-dessus). versionCode = MAJ×10000 + MIN×100 + PAT
     (1.6.14 → 10614, au-dessus de 601).

## Itération 2026-11-18 (soir) — l'onglet sans fond

170. **Le logo de l'onglet, sans fond** — le kit « plein noir » posait une tuile blanche en mode
     clair et une bulle pleine blanche en mode sombre ; à 16 px, ses vagues évidées se fondaient
     en gris. L'onglet prend maintenant le logo « vide » (traits seuls, sans fond) : traits
     noirs (`#1D1D1D`) sur un onglet clair, blancs en mode sombre, logo agrandi à 98 % du
     carré. `favicon.ico` (Safari) : les mêmes traits noirs, 16 / 32 / 48 px. Test : e2e
     `branding.spec.js` (pas de `<rect>` dans le SVG).

## Itération 2026-11-18 (nuit) — maintenance des dépendances (1.6.15)

171. **Six PR Dependabot, aucun changement fonctionnel** — web-push 3.6.7 → 4.0.0 :
     la 4.0.0 est un module ESM sans export par défaut, le serveur ne démarrait plus
     (`import * as webpush` dans `server/src/webpush.ts`, mocks de test posés au
     chargement du module car l'espace de noms ESM est scellé) ; nodemailer 10.5.0 ;
     Vite 8.3.8 (serveur et web) ; plugins Tauri notification 2.8.1 et opener 2.7.3 ;
     typescript-eslint 8.72.2 ; claude-code-action 1.0.271 (#487–#492).

## Itération 2026-11-19 — l'appli desktop sous Linux (1.6.16)

172. **Paquets Linux, mis à jour dans l'app** — chaque release porte en plus de
     l'installeur Windows un `.deb` (Debian 12+, Ubuntu 22.04+, Mint 21+), un `.rpm`
     (Fedora 37+) et une `.AppImage` (toute autre distribution), x86_64. Job `linux` de
     `release.yml` sur `ubuntu-22.04` (glibc 2.35 = minimum requis), **après** `desktop` :
     tauri-action complète `latest.json` en le relisant puis en le remplaçant, deux jobs
     en parallèle pourraient s'écraser. Chaque paquet a sa clé (`linux-x86_64-deb`,
     `-rpm`, `-appimage`) ; le bundler inscrit le type de paquet dans le binaire, donc un
     poste `.deb` se met à jour par `.deb` (pkexec dpkg -i, mot de passe admin), `.rpm`
     par rpm -U, l'AppImage se remplace elle-même. `publish` vérifie avant de publier
     que `latest.json` annonce la version, signée, pour Windows et les trois paquets.
     Les dépendances du tray (ayatana-appindicator) sont déclarées par le bundler.
     **Notifications** : jusqu'ici `notify_desktop` ne faisait rien hors Windows.
     `web/src-tauri/src/linux_notifications.rs` parle au serveur de notifications
     freedesktop par D-Bus (zbus, déjà dans l'arbre) : une seule connexion, une
     notification par conversation remplacée à chaque message, fermée une fois lue, clic
     → fenêtre + conversation (comme le toast Windows). Testé contre un faux serveur
     D-Bus. GNOME sans l'extension AppIndicator n'affiche pas le tray : relancer Chat
     ramène la fenêtre (single-instance). `desktop-installer.yml` construit aussi Linux
     (`-f platform=linux|windows|all`).

173. **« Tout télécharger »** (issue #479, #496, #566) — un message à plusieurs pièces
     jointes affiche sous elles un bouton « Tout télécharger (N) ». Depuis #566, au lieu
     d'enregistrer chaque fichier séparément (une boîte de dialogue par fichier,
     fastidieux), `downloadAllAttachments` (`web/src/api.ts`) récupère les fichiers et les
     regroupe dans une seule archive zip (`jszip`, importé en chunk paresseux ; déjà dans
     l'arbre via `mammoth`), téléchargée en un unique clic. Repli automatique sur l'ancien
     comportement fichier-par-fichier si la compression échoue. Test : e2e
     `attachments-download-all.spec.js`.

## Itération 2026-11-19 (suite) — une release en quelques minutes, l'APK qui se met à jour (1.6.17)

174. **Release plus rapide** — la 1.6.16 a pris 30 min (22 jusqu'à la publication) :
     tests → Windows → Linux → publication → APK, en série, et les deux builds desktop
     **sans cache** (« No cache found ») : un cache écrit par un run de tag n'est lisible
     que par ce tag, et rien n'en écrivait sur main. Désormais `release` crée le
     brouillon tout de suite ; tests, builds desktop (`desktop-build.yml`, matrice
     Windows + Linux) et APK tournent **en parallèle** ; `publish` n'attend que les tests
     et le desktop, et **compose `latest.json` lui-même** (tauri-action :
     `uploadUpdaterJson: false`), ce qui supprime la course entre les deux builds
     (même contenu que tauri-action, vérifié sur les assets de la 1.6.16). Caches Rust
     (`shared-key`), npm et Gradle (`setup-gradle`, `basic`) écrits depuis main :
     `desktop-installer.yml` et `android.yml` tournent au push qui touche le Rust /
     `mobile/`, et le vendredi (lendemain des sorties de Rust stable, avant les 7 jours
     d'inactivité qui effacent un cache) ; les tags ne font que lire (plus d'une minute
     d'écriture inutile à la fin du job Windows). Linux : man-db désactivé pendant
     l'`apt-get install` (≈ 2 min 30 → < 1 min). APK : ARM seulement (armeabi-v7a,
     arm64-v8a ; `mobile/plugins/withArmOnly.js` + `-PreactNativeArchitectures`), x86/x86_64 ne
     servant qu'aux émulateurs : moins de compilation native, APK plus légère à télécharger.
175. **Mise à jour in-app de l'APK** — `android.yml` attache à chaque release, après
     l'APK, `android.json` (`version`, `versionCode`, `url`, `size`, `sha256`, `md5`).
     L'appli (`mobile/src/version.js`) lit `releases/latest/download/android.json` ;
     si l'APK est plus récente, la bannière propose **Installer** : téléchargement dans
     le cache (progression), contrôle MD5, puis installeur d'Android par un intent
     `VIEW` sur une URI `content://` (`expo-intent-launcher` ~11.0.1, permission
     `REQUEST_INSTALL_PACKAGES`, contrôlée dans l'APK par la CI). Android n'accepte
     que la même signature (clé d'upload de la 0.6.1). Seules les URL des releases du
     dépôt sont suivies. Si le serveur annonce une version dont l'APK n'est pas
     encore publiée, la bannière reste informative. Les APK déjà installées
     (≤ 1.6.16) n'ont pas ce code : il faut installer la suivante une fois à la main.

## Itération 2026-11-19 (fin) — CI encore plus courte, serveur par défaut, description du paquet (1.6.18)

176. **CI/CD encore plus courte** — la 1.6.17 a mis 9 min 42 (publication à 9 min 40) :
     Linux attendait un `apt-get install` de 5 min 25 (miroir Ubuntu lent : 42 s la
     fois d'avant), puis l'e2e (5 min 27) devenait le chemin critique. Desktop : paquets
     apt en cache (`awalsh128/cache-apt-pkgs-action`, restaurés sans téléchargement),
     LTO « thin » et unités de compilation par défaut (la passe LTO globale sur un fil
     était l'essentiel d'un build avec dépendances en cache). Tests : backend et e2e
     découpés en 2 jobs chacun (`--shard`, une base / une stack par job), images de la
     stack e2e construites avec le cache de couches GitHub (`docker/bake-action`,
     `docker compose up --no-build`, noms d'image fixés dans `docker-compose.e2e.yml`),
     Chromium de Playwright en cache et plus d'`apt-get` (`--with-deps` retiré : les
     bibliothèques de Chrome sont déjà sur le runner). `tests.yml` tourne aussi sur main,
     pour écrire ces caches. Android : `--build-cache --parallel` (sorties des tâches
     reprises du cache Gradle de main), pas de « lint vital » en release
     (`mobile/plugins/withLeanRelease.js`, qui remplace `withArmOnly.js`).
177. **Serveur par défaut** — les builds desktop et l'APK ne figeaient volontairement
     aucun serveur (champ vide au premier lancement). Ils pré-remplissent maintenant
     `https://serveur-chat.charlesmurgat.com`, toujours modifiable à la connexion :
     `VITE_API_URL` dans `desktop-build.yml` (vérifié dans le bundle), `extra.API_URL`
     dans `mobile/app.json` (vérifié dans l'APK à la place de l'ancien contrôle « API_URL
     vide »). Les installations existantes gardent l'adresse déjà enregistrée.
178. **Description du paquet** — « Client du chat d'entreprise » (Cargo `description`,
     `bundle.shortDescription` / `longDescription`) : description des .deb / .rpm et
     commentaire de l'entrée du menu des applications. Sous Windows, le nom affiché
     reste « Chat » (FileDescription = productName).

## Itération 2026-11-19 (soir) — l'APK connaît sa version (1.6.19)

179. **Bandeau de mise à jour sans fin sur l'APK** — après installation de la 1.6.18 par
     la mise à jour in-app, le bandeau revenait toujours. L'APK 1.6.18 annonçait **0.6.1**
     à l'appli (`assets/app.config` : `version` 0.6.1, `versionCode` 8, ceux de
     `app.json`) : `APP_VERSION` / `ANDROID_VERSION_CODE` n'étaient posées que sur
     l'étape `expo prebuild`, alors qu'expo-constants réévalue `app.config.js` pendant le
     build Gradle pour écrire `assets/app.config`. Le `versionCode` natif (10618) était
     juste, d'où des installations qui réussissaient. Les APK 1.6.14 → 1.6.18 avaient
     toutes ce défaut (rapports de bug compris, qui indiquaient 0.6.1). `android.yml` pose
     maintenant ces variables pour toute la suite du job (`$GITHUB_ENV`) et vérifie dans
     l'APK que `version` et `versionCode` de `assets/app.config` sont ceux de la release.
     Les téléphones en 1.6.18 proposeront la 1.6.19, qui règle le problème une fois
     installée.

## Itération 2026-11-19 (nuit) — appli desktop ouverte, téléphone silencieux

180. **Pas de push au téléphone quand l'appli desktop est ouverte** — à la demande :
     avec l'appli ouverte sur le PC (Windows, Linux Mint, Fedora…), la notification
     s'affichait sur le PC ET sonnait sur le téléphone (APK). Désormais une socket
     `platform: "desktop"` (le client web sous Tauri s'annonçait déjà ainsi) rejoint
     la room `desktop:<userId>` ; `notifyMembers` n'envoie **aucun push** (Expo ni Web
     Push) à un membre qui en a une, et journalise `[push] held for N user(s)`.
     L'événement in-app `notification` part toujours vers toutes ses sockets (c'est lui
     que le desktop affiche). Appli quittée, ou PC en veille / éteint (socket coupée, au
     plus ~45 s de délai de ping), → pushs comme avant. Plus étroit que le gating de
     présence retiré en 1.4.6 (#387) : un onglet web ne retient rien. Contrepartie
     assumée : appli laissée ouverte sur un PC allumé loin de soi = téléphone muet.
     Tests : `server/test/socket/push.test.js`.

## Itération 2026-11-19 (nuit, suite) — l'appli Android s'ouvre sur les conversations récentes

181. **Accueil à onglets dans l'appli Android** (`mobile/`) — « c'est pas super pratique
     de tomber direct sur la liste des salons et utilisateurs » : l'appli s'ouvrait sur
     deux sections fixes (Salons, puis Messages directs, dans l'ordre du serveur, sans
     extrait ni heure). Parmi trois options proposées (une liste « non lus d'abord »,
     des onglets, rouvrir la dernière conversation), l'utilisateur a choisi les onglets :
     barre en bas **Récents / Salons / Directs**, avec le nombre de conversations non
     lues sur chaque onglet. *Récents* (l'onglet d'ouverture) : toutes les conversations
     qui ont un message, « Non lus » en tête puis par activité. *Salons* : ordre
     alphabétique comme sur le web, experts Claude à part, boutons « Créer un salon » et
     « Parcourir ». *Directs* : « Mes notes » épinglée puis par activité, bouton
     « Nouveau message ». Chaque ligne montre l'extrait du dernier message (« Vous : »,
     « Prénom : » dans un salon ou un groupe, Markdown retiré), son heure (« Hier »,
     jour de la semaine, date) et « … est en train d'écrire… ». Le retour d'Android
     ramène à Récents avant de quitter l'appli. Comme sur le web, une conversation
     directe masquée disparaît jusqu'au prochain message (`channel:hidden` écouté).
     Le bandeau de mise à jour n'est plus posé par-dessus les écrans (il cachait la
     barre d'onglets, et déjà le composer) : il les raccourcit. Rangement dans
     `mobile/src/conversations.js` (fonctions pures), lignes dans
     `components/ConversationRow.js`, barre dans `components/HomeTabBar.js` (icônes
     Ionicons de `@expo/vector-icons`, déjà installé par Expo, désormais déclaré).
     Aucun changement serveur. Vérifié : bundle Android (Hermes) et web exportés,
     fonctions de rangement testées, captures de l'export web dans Chromium avec un
     faux serveur ; pas d'émulateur ni de téléphone (gestes, bouton retour, police des
     icônes sur l'APK non vus).

## Itération 2026-11-20 — release 1.6.20

182. **Release 1.6.20** — l'accueil à onglets de l'appli Android (#506, point 181),
     livré aux téléphones par la mise à jour in-app (`android.json` de la release) ;
     côté serveur, pas de push au téléphone quand l'appli desktop est ouverte (#505,
     point 180) ; `POST /support/deploy` accepte deux événements de plus, `arret` et
     `reprise` (champ facultatif `minutes`) : le salon d'équipe est prévenu quand la
     publication automatique des petites apps s'arrête, puis quand elle reprend (#502,
     Timothée) ; Dependabot : read-excel-file 9.3.15 (aperçu Excel du web) et
     @eslint-react/eslint-plugin 5.30.2 (#503/#504).

## Itération 2026-11-24 — les sondages dans les salons (1.6.21)

183. **Sondages dans les salons** (web, PWA, appli Windows, appli Android) — « une personne
     pose une question, choisit choix multiple ou pas, et si d'autres peuvent ajouter une
     réponse ». Bouton « Sondage » du composer, dans les salons seulement (ni message direct,
     ni « Mes notes », ni expert Claude) : question (300 caractères), 2 à 20 réponses (100
     caractères, doublons refusés sans tenir compte de la casse), « Plusieurs réponses
     possibles », « Les membres peuvent ajouter des réponses » (l'auteur le peut toujours).
     Dans le fil, une carte remplace le texte : chaque réponse avec sa barre, son nombre de
     voix, son pourcentage et qui a voté ; un clic vote (choix unique : un second clic retire
     le vote ; multiple : coche ou décoche). Clôture par l'auteur, un admin du salon ou un
     admin du chat membre du salon : plus de vote ni d'ajout, résultats conservés.
     Serveur : modèles `Poll` / `PollOption` / `PollVote` (migration `20261124000000_polls`,
     additive), routes `server/src/routes/polls.ts` (`POST /polls`, `PUT /polls/:id/votes` qui
     remplace la sélection de l'appelant, `POST /polls/:id/options`, `POST /polls/:id/close`),
     verrou de ligne sur le sondage (double clic, ajouts simultanés, vote après clôture).
     Le sondage est porté par un message ordinaire : notifié, non lu, cherchable (question et
     réponses dans `searchableBody`), supprimé avec lui, jamais modifiable ; question et
     réponses chiffrées au repos comme les messages. Son texte de repli (« 📊 Sondage :
     <question> ») sert aux notifications, à l'aperçu, aux citations et aux clients antérieurs.
     Temps réel : `poll:update` vers la room du salon, donc aux seuls membres (un salon privé
     reste invisible à l'admin du chat). Contrat partagé : `PollSchema`, `message.poll`
     (null hors sondage). Appli Android (`mobile/`) : même carte et même création, appui long
     sur une réponse pour la liste complète des votants. Tests : `server/test/http/polls.test.js`
     (14), `poll:update` dans `test/socket/realtime.test.js`, e2e `polls.spec.js` (3).

## Itération 2026-11-27 — maintenance des dépendances (1.6.22)

184. **Release 1.6.22** — `POST /support/deploy` accepte un champ facultatif `detail` : la
     raison exacte d'un échec (sortie du vérificateur, erreur de construction…), en texte
     brut ramené à une ligne, 400 caractères au plus ; le message d'échec l'affiche sous la
     forme « Raison : … », avant les liens (#517, Timothée). Dependabot, fusionnées dans
     l'ordre workflow → lockfiles : claude-code-action 1.0.283 (#512) ; eslint 10.15,
     typescript-eslint 8.73, @eslint-react/eslint-plugin 5.30.5 (#513) ; @tauri-apps/api
     2.12.5 et @tauri-apps/cli 2.12.6, même major.minor que les crates (#514) ; nodemailer
     10.6 côté serveur, dompurify 3.4.18 et read-excel-file 9.3.19 côté web (#515) ; vitest
     5.1.1 et postcss 8.5.33 (#516, rebasée après #513 qui touchait les mêmes lockfiles).

## Itération 2026-11-27 (suite) — faille d'effect dans la CLI Prisma

185. **`effect` 3.22.5 forcé côté serveur** (`overrides` de `server/package.json`) — l'audit
     npm signalait 3 failles « high » (GHSA-7589-6fvf-x4pw : ReDoS dans la regex compilée de
     `Schema.TemplateLiteral`, corrigée en 3.22.1). `effect` 3.20.0 vient de `@prisma/config`
     (CLI Prisma), qui l'épingle à la version exacte jusque dans Prisma 7.10.1. Cette CLI est
     bien dans l'image de prod : `@prisma/client` la déclare en peer, et
     `scripts/db-migrate.js` lance `prisma migrate deploy` à chaque démarrage. Seul notre
     `prisma.config.ts` y passe, donc pas d'entrée non fiable, mais l'audit doit rester à 0.
     `npm audit fix --force` aurait rétrogradé Prisma en 6.12 ; l'override reste dans la
     branche 3 d'effect, sans changement de major. Vérifié : audit serveur à 0 (prod et dev),
     image construite, `db-migrate.js` sur base vide puis second passage, `prisma validate`.
     À retirer quand une version de Prisma embarquera elle-même effect ≥ 3.22.1.

## Itération 2026-11-27 (fin) — un tray qui suit la fenêtre (Windows, Linux)

186. **Menu du tray contextuel** (`web/src-tauri/src/tray.rs`) — « sur Linux Mint le menu
     affiche Afficher Chat et Masquer la fenêtre, que le chat soit affiché ou non ». Le menu
     n'a plus qu'une entrée, « Ouvrir Chat » (fenêtre cachée ou réduite) ou « Masquer Chat »
     (affichée), puis « N conversations non lues » (« Aucun message non lu », grisé, à 0 ;
     clic → fenêtre), puis « Quitter Chat ». Sous Linux l'icône AppIndicator n'envoie aucun
     clic et rien ne signale l'ouverture du menu : il est recalé à chaque changement d'état
     de la fenêtre (affichage, masquage, réduction, focus, Resized), et 250 ms après chaque
     show/hide, que GTK n'applique que plus tard dans sa boucle. Même raison pour un défaut
     Linux : `set_focus` juste après `show()` était ignoré (fenêtre encore cachée), la
     fenêtre revenait derrière les autres ; le focus est redemandé une fois affichée, et
     « Ouvrir » restaure aussi une fenêtre réduite. Windows : le clic gauche masque la
     fenêtre seulement si elle est au premier plan (le clic sur l'icône lui retire le focus :
     perdu depuis moins de 800 ms, elle compte encore), la ramène sinon ; le second clic d'un
     double-clic est ignoré ; l'infobulle dit « Chat — 3 conversations non lues ».
     `set_tray_badge` reçoit le nombre (`count`) et ne touche l'icône que quand le point
     apparaît ou disparaît : sous Linux chaque changement d'icône réécrit un PNG et recharge
     l'indicateur, et le front l'appelait à chaque mise à jour des salons. Clic de
     notification, seconde instance et fermeture passent par les mêmes `show_main_window` /
     `hide_main_window`. Backend KSNI de tray-icon (vrai clic gauche sous Linux) écarté :
     sans StatusNotifierWatcher il fait échouer le démarrage, là où AppIndicator se replie.

## Itération 2026-11-27 (soir) — release 1.6.23

187. **Release 1.6.23** — le menu du tray qui suit la fenêtre, Windows et Linux (#522,
     point 186) ; « salon » devient « groupe » dans les textes de l'interface web et dans les
     messages de service du serveur, les identifiants de code, routes et schéma gardant
     `salon`/`channel`, l'appli Android pas encore (#508/#520) ; nom de groupe obligatoire :
     `POST /channels` rogne le nom avant `.min(1)` et refuse un nom réduit à des espaces, et
     `NameGroupModal` impose au créateur d'un groupe resté sans nom de le nommer à son
     ouverture (#509/#521) ; effect 3.22.5 forcé sous la CLI Prisma (#519, point 185).
     Aucune migration.

## Itération 2026-12-01 — release 1.6.24 (liens cliquables sur Android)

188. **Release 1.6.24** — appli Android seulement (#524). Une URL collée telle quelle dans un
     message restait du texte brut dans l'APK : `react-native-markdown-display` utilise par
     défaut markdown-it sans `linkify`, et il fallait passer par « Modifier » pour copier le
     lien. `MessageMarkdown` active `linkify`, limité comme remark-gfm sur le web à
     `http(s)://`, `www.` et aux e-mails : les noms sans préfixe (« README.md », « app.py »,
     .md et .py étant des TLD) ne deviennent pas des liens. Le menu d'un message (appui long
     ou ⋯) gagne « 📋 Copier le texte », comme « Copier » sur le web, avec un toast Android :
     on peut enfin copier le message d'un autre. Ni serveur ni web modifiés, aucune migration.

## Itération 2026-12-01 (suite) — release 1.6.25 (conversation ouverte en bas sur Android)

189. **Release 1.6.25** — appli Android seulement (#526). Une conversation s'ouvrait en haut
     du fil dans l'APK : `ChannelScreen` chargeait la `FlatList` dans l'ordre chronologique
     puis lançait un `scrollToEnd` animé au `requestAnimationFrame` suivant, avant que la
     liste (virtualisée, 10 messages rendus d'abord) ait mesuré son contenu ; il s'arrêtait
     en haut ou au milieu. La liste est désormais `inverted` et alimentée du plus récent au
     plus ancien : l'offset 0 est le bas, la conversation s'ouvre d'office sur les derniers
     messages. Un nouveau message ramène en bas (`scrollToOffset(0)`), plus une suppression
     ni une modification ; le séparateur de jour se décide par rapport au message précédent
     dans le temps (plus de variable `lastDay` partagée entre les appels de `renderItem`) ;
     le saut vers une citation suit les index de la liste inversée. Ni serveur ni web
     modifiés, aucune migration.

## Itération 2026-12-01 (fin) — release 1.6.26 (APK lisible sur un réseau lent)

190. **Release 1.6.26** — appli Android seulement (#528). Sur une mauvaise connexion, une
     conversation affichait « Premier message dans cette conversation » pendant son chargement
     (et pour toujours si la requête échouait : promesse sans `catch`), un message envoyé
     disparaissait sans rien montrer jusqu'à la réponse du serveur, et rien ne signalait une
     coupure ni les messages manqués pendant celle-ci.
     - **Conversation** : squelette (après 150 ms), « Messages indisponibles » + Réessayer,
       état vide illustré une fois chargée ; cache mémoire (`messageCache.js`, 20 fils, vidé à
       la déconnexion) pour une réouverture instantanée avec « Mise à jour… » ; rechargement à
       chaque reconnexion (`syncTick`, sur `io.on("reconnect")` dans `ChatContext`) ; délai de
       25 s au lieu de 10 pour les listes de messages et de conversations.
     - **Envoi** : message local « Envoi… » remplacé par celui du serveur (accusé ou
       `message:new`, sans doublon), « Non envoyé » + Réessayer / Supprimer après 20 s
       (`socket.timeout`, qui retire aussi le paquet de la file) ; toasts pour un message
       planifié et pour les échecs de modification, suppression, réaction, annulation.
     - **Connexion** : `ConnectionBanner` sous les écrans, après 1,5 s de coupure, puis
       « Connexion rétablie ». Écrans et bandeaux sont désormais dans une colonne explicite.
     - **Accueil et listes** : squelette, erreur + Réessayer, tirer pour recharger ;
       Parcourir / Nouveau message / Ajouter des membres via `useRemote.js`.
     - **Transitions** : `slide_from_right`, feuilles d'actions qui montent, toast animé,
       surlignage à l'appui long, fondus (`Feedback.js`).
     Ni serveur ni web modifiés, aucune migration.

## Itération 2026-12-03 — la fenêtre desktop vient devant sous Linux

191. **Premier plan sous Linux (X11)** (`web/src-tauri/src/tray.rs`, `bring_to_front`) —
     « sur Linux Mint, quand j'appuie sur N conversations non lues, la fenêtre ne s'affiche
     pas au premier plan ». `set_focus` de Tauri (tao) appelle `gtk_window_present_with_time`
     avec GDK_CURRENT_TIME, que GTK remplace sous X11 par l'heure du dernier clic ou de la
     dernière frappe dans Chat. Le clic dans le menu du tray (dessiné par le panneau
     Cinnamon) ou sur une notification ne compte pas : dès qu'on a cliqué ailleurs depuis,
     le gestionnaire de fenêtres prend `_NET_ACTIVE_WINDOW` pour un vol de focus et se
     contente de faire clignoter la fenêtre dans la barre des tâches. La fenêtre est
     maintenant présentée avec l'heure actuelle du serveur X (`gdk_x11_get_server_time`,
     crate `gdkx11`) ; cachée, elle s'affiche avec cette heure et prend le focus. Vaut pour
     toutes les entrées qui ramènent la fenêtre : « Ouvrir Chat », « N conversations non
     lues », clic de notification, seconde instance. Hors X11 (Wayland), comportement
     inchangé ; Windows inchangé. `gtk` et `gdkx11` (0.18, déjà dans l'arbre via tao)
     ajoutés aux dépendances Linux.

## Itération 2026-12-03 (suite) — release 1.6.27 (fenêtre au premier plan sous Linux)

192. **Release 1.6.27** — appli desktop Linux seulement (#530, point 191) : « N conversations
     non lues », « Ouvrir Chat » et le clic sur une notification ramènent la fenêtre au
     premier plan avec le focus, même après un clic dans une autre appli. Ni serveur ni web
     modifiés, aucune migration : pas de redéploiement de la prod, les postes Linux reçoivent
     la mise à jour par l'updater intégré au prochain lancement.

## Itération 2026-12-03 (fin) — ajouter et retirer les membres d'un groupe au même endroit

194. **Membres d'un groupe en une seule liste** (`web/src/components/ChannelMembersTab.tsx`,
     `ChannelDetailsModal.tsx`, `App.tsx`) — « dans la liste des membres d'un groupe je veux
     pouvoir voir facilement et rapidement les membres inclus dans le groupe et les
     ajouter/sortir rapidement de la même manière ». L'onglet « Membres » des détails d'un
     groupe porte maintenant une recherche et deux sections : « Dans le groupe (N) », avec
     « Retirer » et les rôles d'admin comme avant, puis « Ajouter au groupe », l'annuaire sans
     les membres, avec « + Ajouter » en un clic. La recherche filtre les deux sections. Une
     personne change de section dès que le serveur a répondu : un retrait par erreur se
     rattrape d'un clic. On peut enchaîner les clics : les actions passent l'une après
     l'autre, pour que deux réponses arrivées dans le désordre n'effacent pas un ajout. Le
     bouton « + Membres » de l'en-tête ouvre cet onglet avec le curseur dans la recherche.
     La fenêtre d'ajout séparée (`AddMembersModal`) disparaît ; l'étape « Ajouter des
     personnes » de la création d'un groupe ne change pas. Les droits ne changent pas
     (`channelRules.ts`) : « Général » montre la liste sans section d'ajout ni « Retirer »,
     un simple membre ajoute et retire les membres mais pas un admin, et un bouton interdit
     ne s'affiche pas. L'annuaire (`GET /users`) renvoie au plus 50 comptes : au-delà, une
     ligne invite à préciser la recherche. Test e2e : vue, recherche, ajout, retrait (avec
     les notifications de la personne concernée), droits d'un simple membre et de
     « Général » (`e2e/tests/salons-manage.spec.js`). Web seulement ; serveur et appli
     Android inchangés, aucune migration.

## Itération 2026-12-04 — dépendances et failles de ws / engine.io

195. **6 PR Dependabot fusionnées** (#533–#538) : claude-code-action 1.0.290 (#533) ;
     @types/react 19.3.3 (#534) ; typescript-eslint 8.74 et @eslint-react/eslint-plugin
     5.30.6 (#535) ; vite 8.4.0 (#536) ; nodemailer 10.6.1 côté serveur, dompurify 3.5.0 et
     read-excel-file 9.3.20 côté web (#537) ; @types/node 24.19.4 et vitest 5.1.2 (#538).
     #536 et #538 ont été rebasées pour que main soit l'arbre testé par la CI. Les
     changements de comportement de DOMPurify 3.5.0 (`IN_PLACE`, `CUSTOM_ELEMENT_HANDLING`)
     ne concernent pas notre seul appel (aperçu Word d'`AttachmentModal`).
196. **Failles de ws, engine.io et cross-spawn corrigées** (`overrides` de
     `server/package.json` et `web/package.json`, lockfiles). Ces dépendances indirectes sont
     invisibles pour Dependabot (alertes désactivées) ; l'audit npm de prod les relevait déjà
     avant le point 195 :
     - côté serveur : engine.io 6.6.11 (GHSA-v775-f652-7rv6, déni de service sur une erreur
       d'upgrade), ws 8.21.3 (GHSA-37g9-w4hg-h9qr, mémoire épuisée par des pongs
       automatiques) et socket.io-adapter qui en dépend. Ce sont des failles « high »,
       atteignables par le socket du chat sans être connecté ;
     - cross-spawn 7.0.6 : faille « critical », mais seulement sous Windows.

     `npm audit fix` sans `--force` monte engine.io en 6.6.13, socket.io-adapter en 2.5.9 et
     cross-spawn en 7.1.2. Mais engine.io-client, même dans sa dernière version 6.6.8,
     épingle `ws ~8.21.0`, côté serveur (client des tests) comme côté web. Un override
     `"ws": "^8.23.0"` dans les deux `package.json` fait donc passer tout l'arbre à ws
     8.23.1. Dans le navigateur, engine.io-client utilise le WebSocket natif et non ws. Côté
     web, terser passe aussi en 5.51.4 (dev).

     Vérifié : audit à 0 côté serveur (prod et dev) et côté web (prod). Il reste côté web les
     4 failles modérées de dev de glob / minimatch, que seul `--force` corrigerait en
     rétrogradant l'outillage. À retirer quand engine.io-client acceptera ws ≥ 8.23.

## Itération 2026-12-04 (suite) — release 1.6.28

197. **Release 1.6.28** — serveur et web, aucune migration. Contenu : membres d'un groupe
     dans une seule liste (#532, point 194), failles de ws / engine.io / cross-spawn (#539,
     point 196) et dépendances relevées (#533–#538, point 195). La prod passe de 1.6.23 à
     1.6.28 : les 1.6.24 à 1.6.26 ne touchaient que l'APK, la 1.6.27 que l'appli desktop.

## Itération 2026-12-07 — conversation bloquée sur « Chargement… » (app de bureau)

198. **Plus de conversation bloquée sur « Chargement… »** — signalé sur l'app de bureau
     (Windows, Linux, et le TSE) : après une veille, au retour du tray, au clic sur une
     notification ou au démarrage, la conversation restait vide (« Chargement… », ou « Failed
     to fetch » au « Réessayer » sur le TSE) et ne se mettait plus à jour ; elle revenait en
     changeant de conversation. Aucune perte de données. Causes : aucune lecture n'avait de délai
     (une connexion morte laissait `fetch` en attente sans fin), l'erreur « Réessayer »
     n'apparaissait que sur un échec, jamais sur une attente, et sous Tauri rien ne relançait le
     chargement (`visibilitychange` ne s'y déclenche jamais ; seul `desktop:presence` signale le
     retour de la fenêtre) ; un `setUser` (ne pas déranger, profil) pendant une coupure recréait
     le socket, ce qui vidait le fil. Correctif (web, donc navigateur, PWA et bureau) :
     `web/src/api.ts` — délai sur les GET (25 s pour le fil, la liste des conversations et la
     recherche, 60 s pour l'onglet Stockage, 15 s sinon ; corps compris, tracé dans les journaux
     des signalements), les écritures n'en ont pas ; `ChannelView` — à l'ouverture, nouvel essai
     automatique (2 s → 30 s) après un échec, rechargement au retour de la fenêtre
     (`desktop:presence` visible et active) et au retour du réseau (`online`) ; `App` — le socket
     ne dépend plus que de l'identifiant de l'utilisateur, et la barre latérale se resynchronise
     aussi sur `desktop:presence` et `online`. Tests : 3 cas e2e dans `sync.spec.js`, qui
     échouent sur le code d'avant. Le TSE ne l'aura qu'après mise à jour de l'installation
     commune par un admin (les comptes standard ne se mettent pas à jour eux-mêmes).

## Itération 2026-12-07 (suite) — release 1.6.29

199. **Release 1.6.29** — web uniquement (donc navigateur, PWA et app de bureau), aucune
     migration, serveur inchangé. Contenu : plus de conversation bloquée sur « Chargement… »
     (#541, point 198). Sur le TSE, un admin doit installer la 1.6.29 : les comptes standard
     ne se mettent pas à jour eux-mêmes.

## Itération 2026-12-07 — connexion Keycloak (SSO)

En bref, pour les utilisateurs : on se connecte au chat avec son **compte Charles Murgat**
(Keycloak), comme aux autres applis de l'entreprise — bouton « Se connecter avec Keycloak »
sur le web, la PWA et l'app de bureau. Un compte existant se relie à Keycloak en un clic
depuis le bandeau « Le chat passe à la connexion Keycloak » et garde tout son historique.
Quand tout le monde est passé, un admin coupe la connexion par mot de passe depuis
l'administration. Rien ne change tant que Keycloak n'est pas configuré sur le serveur.

200. **Serveur courtier OIDC** — le serveur est le seul client de Keycloak (client
     confidentiel, code d'autorisation + PKCE S256, jetons vérifiés par JWKS) : `GET
     /auth/sso/config`, `POST /auth/sso/start`, `GET /auth/sso/callback`, `POST
     /auth/sso/exchange` (code de résultat à usage unique, échangé avec un secret resté chez
     le client), `GET /auth/sso/directory` et `PUT /auth/sso/settings` (admin). Comptes
     rapprochés par l'identifiant Keycloak, puis par e-mail vérifié ; création à la première
     connexion ; les rôles `admin-apps` / `murgatchat:admin` donnent l'admin ; dernière
     connexion et méthode (mot de passe / Keycloak) suivies par compte — une connexion
     Keycloak n'est comptée qu'à l'échange du code, quand une session s'ouvre (pas pour une
     connexion annulée ou abandonnée). « Relier mon compte Keycloak » (`link: true`, jeton de
     la session exigé) ne mène qu'au compte de la session : adresse Keycloak différente →
     `email_mismatch`, sans second compte ni bascule ; compte Keycloak relié ailleurs →
     `conflict`. Web : un retour sur une connexion terminée ou expirée (retour arrière vers
     Keycloak) revient au chat (`sso_error=expired`). Une invitation en attente passe à
     « Inscrit » à la première connexion Keycloak ; les invitations sont refusées une fois le
     mot de passe coupé. Activé par les cinq variables `KEYCLOAK_*` (vides = comportement
     inchangé). Tests : `server/test/http/sso.test.js` et `server/test/unit/sso.test.js`
     contre un faux Keycloak sans dépendance (`tools/fake-oidc/fake-oidc.mjs`).
201. **Écran de connexion** — « Se connecter avec Keycloak » sous « Compte Charles Murgat »,
     puis « ou avec un mot de passe » ; une fois le mot de passe coupé, l'écran se réduit au
     bouton Keycloak, avec « Pas de compte Keycloak ? Demandez-le à l'informatique. », et un
     ancien lien d'invitation ou de réinitialisation dit pourquoi le formulaire a disparu.
     Web et PWA : aller-retour par Keycloak, la connexion en cours est gardée dans le
     stockage local (`chat_sso_pending:<loginId>`, une heure au plus) pour qu'un retour
     arrivé dans un autre onglet (lien e-mail de Keycloak) aboutisse aussi ; venu d'un autre
     navigateur, un message demande de recommencer ; l'adresse est nettoyée au retour.
     Erreurs en français (connexion annulée, e-mail non vérifié, compte désactivé, conflit,
     adresse différente…). App de bureau : le bandeau de mise à jour s'affiche aussi sur
     l'écran de connexion (une app déconnectée doit pouvoir se mettre à jour).
202. **App de bureau** — la connexion s'ouvre dans le navigateur du poste ; l'app attend
     « Connexion en cours dans votre navigateur… » (bouton « Annuler ») et reçoit le retour sur
     une page locale `http://127.0.0.1:<port>/sso` ouverte le temps de la connexion (15 min au
     plus), puis revient au premier plan. Avant de renvoyer vers l'app, le serveur demande
     de confirmer dans le navigateur : « Connecter l'application Chat de bureau en tant que
     … ? » (parade à une connexion lancée par un autre utilisateur du TSE). Rust :
     `sso_loopback.rs` (bibliothèque standard seule, testée avec `rustc --test` ; n'accepte
     que le retour de la connexion attendue, 5 s au plus par requête) et `sso.rs` (commandes
     `sso_loopback_start` / `sso_loopback_expect` / `sso_loopback_cancel`, évènement
     `sso:callback` ; `expect` et `cancel` ne touchent qu'à l'écoute du port de leur
     connexion). Une connexion annulée pendant ses dernières étapes (✕ du bandeau pendant
     l'ouverture du navigateur) s'arrête sur-le-champ, sans attendre 15 min ni réafficher
     « La connexion a expiré ».
203. **Bandeau « Le chat passe à la connexion Keycloak »** — pour un compte pas encore relié
     ou connecté par mot de passe : « Relier mon compte Keycloak », « Pas de compte Keycloak ?
     Demandez-le à l'informatique. » ; masquable 7 jours. Ne fait jamais changer de compte :
     adresse Keycloak différente → « L'adresse de votre compte Keycloak ne correspond pas à
     celle de votre compte du chat… » et la session reste ; l'app de bureau passe le
     nouveau jeton au socket (une session reliée ne se ferme pas à l'expiration de l'ancien
     jeton) ; un message d'échec ne réapparaît pas sur l'écran de connexion après une
     déconnexion.
204. **Onglet « Keycloak » de l'administration** — chaque compte du chat face à l'annuaire
     Keycloak (relié, dans Keycloak mais pas encore relié, e-mail non vérifié, désactivé dans
     Keycloak, absent), filtre « À traiter », « Actualiser », « Exporter les absents (CSV) »
     pour l'informatique, raison affichée quand l'annuaire est inaccessible, et l'interrupteur
     « Connexion par mot de passe » (confirmation avant de couper, qui rappelle le TSE et
     l'APK et compte, parmi les comptes actifs, ceux qui perdront l'accès par raison —
     absent, adresse non vérifiée, désactivé dans Keycloak — ou prévient quand l'annuaire
     n'a pas pu être vérifié). L'export CSV ne liste que les comptes actifs. Badge
     « Keycloak » dans la liste des utilisateurs ; le profil ne propose plus de changer un
     mot de passe inexistant ou inutilisable ; « Supprimer définitivement » prévient que la
     personne reviendrait par Keycloak avec un nouveau compte (la désactivation, elle, garde
     l'accès fermé) ; « Inviter un utilisateur » explique, mot de passe coupé, que les
     comptes viennent de Keycloak.
205. **e2e et docs** — service `oidc-e2e` (faux Keycloak, port 9001) dans
     `docker-compose.e2e.yml`, attendu par la CI ; `e2e/tests/sso.spec.js` (11 parcours, dont
     l'app de bureau avec un faux `__TAURI_INTERNALS__`). [docs/keycloak.md](docs/keycloak.md) :
     fiche pour l'administrateur Keycloak, variables de prod, déroulé de la bascule (dont les
     apps de bureau déconnectées à prévenir avant de couper le mot de passe) et réparation
     d'un compte dont l'adresse diffère entre le chat et Keycloak.
     **À vérifier à la main** : la page locale de l'app de bureau sous Windows (dont le TSE)
     et Linux, l'APK (retour `com.charlesmurgat.chat://sso`, appli Android : point 206).


## Itération 2026-12-08 — Keycloak dans l'appli Android, release 1.6.30

206. **Appli Android : connexion Keycloak** (#544, arrivée sur `main` par #545 — la #544,
     empilée sur la #543, avait été mergée dans la branche de celle-ci) — schéma
     `com.charlesmurgat.chat` ; « Se connecter avec Keycloak » sur l'écran de connexion (seul
     bouton quand le mot de passe est coupé), la page Keycloak s'ouvre dans le navigateur et
     revient dans l'appli (aussi au démarrage à froid) ; bandeau « Relier mon compte
     Keycloak » qui ne relie que le compte ouvert et ne change jamais de compte
     (`email_mismatch` affiché sur place) ; changement de mot de passe masqué pour un compte
     sans mot de passe ; config Keycloak redemandée après un échec réseau. Pas de lanceur de
     tests côté mobile : vérifié par des tests Node jetables sur le vrai code et
     `expo export -p android`. **À vérifier sur un vrai téléphone** : TESTING.md, section
     mobile.
207. **Release 1.6.30** — serveur (migrations `20261207000000_keycloak_sso` et
     `20261208000000_sso_link_intent`), web, app de bureau et APK. Rien ne change pour les
     utilisateurs tant que les variables `KEYCLOAK_*` ne sont pas toutes renseignées dans le
     `.env` de prod ([docs/keycloak.md](docs/keycloak.md)). Client `murgatchat` créé dans
     Keycloak le 2026-12-08. Sur le TSE, un admin doit installer la 1.6.30.

## Itération 2026-12-09 — plus aucun e-mail d'accès (boîte mail commune)

Pourquoi : toutes les adresses @charlesmurgat.com arrivent dans **une seule boîte mail**,
lisible par tout le personnel. Tout e-mail qui donne accès à un compte livrait donc ce compte
à n'importe quel collègue : « Mot de passe oublié » permettait de réinitialiser le mot de
passe de n'importe qui, et le premier lecteur d'une invitation pouvait créer le compte sous
l'adresse d'un autre, avec son propre mot de passe (compte ensuite relié par e-mail au vrai
compte Keycloak de la personne). Décision du propriétaire : le chat n'envoie plus aucun
e-mail. Cible : 1.6.31 (montée de version à part).

208. **Plus de « Mot de passe oublié »** — serveur : `POST /auth/forgot-password`,
     `GET /auth/password-reset/:token` et `POST /auth/reset-password` répondent toujours
     `410` (connexion par mot de passe coupée ou non), `error` en français (« « Mot de passe
     oublié » n'existe plus : connectez-vous avec Keycloak ou contactez l'administrateur du
     chat. ») et `code: "password_reset_removed"`, et ne touchent plus à rien ; table `PasswordReset` supprimée (migration
     `20261209100000_drop_password_reset`, jetons en attente compris). Web, PWA, app de
     bureau et appli Android : plus de lien « Mot de passe oublié ? » ni d'écrans de
     demande et de nouveau mot de passe ; sous le formulaire, « Mot de passe oublié ?
     Connectez-vous avec Keycloak. Pas de compte Keycloak ? Demandez-le à l'informatique. »
     (ou « Mot de passe oublié ? Contactez l'administrateur du chat. » sans Keycloak) ; un
     ancien lien `/?reset=…` ouvre l'écran de connexion habituel. Recours : « Se connecter
     avec Keycloak » ; mot de passe Keycloak perdu : l'informatique le réinitialise dans la
     console Keycloak, de vive voix, jamais par e-mail ([docs/keycloak.md](docs/keycloak.md),
     qui demande aussi *User registration*, *Verify email* et *Forgot password* coupés dans
     le royaume, l'adresse e-mail modifiable par un admin seulement et *Email verified*
     coché à la main : sinon un collègue ferait passer pour vérifiée l'adresse d'un autre et
     serait relié à son compte du chat). Sans Keycloak : l'administrateur du serveur pose un
     mot de passe temporaire, donné de vive voix (`docker compose exec server node
     scripts/set-password.js <e-mail ou identifiant>`, README « Auth & sécurité »). Anciens
     clients (app de bureau 1.6.30 dont le TSE, anciens APK, PWA en cache) : « Envoyer le
     lien » affiche la phrase de `error` (en rouge sous le formulaire sur le web et l'app de
     bureau, alerte « Erreur » sur Android) au lieu de « un e-mail vient d'être envoyé » ;
     un code saisi dans « J'ai déjà un code » n'est jamais validé (« Impossible de vérifier
     — vérifiez l'adresse du serveur. », bouton grisé).
209. **Invitations jamais envoyées par e-mail** — `POST /auth/invitations` crée toujours
     l'invitation (7 jours) et renvoie `{ invitation, token, link }`, sans `emailSent` ;
     l'inscription avec le code est inchangée. « Inviter un utilisateur » (web, bureau,
     Android) affiche le lien et le code avec « Copier le lien » / « Copier le code » et dit
     que rien n'a été envoyé : l'admin les donne lui-même à la personne (en main propre, par
     SMS…), sans les transférer par e-mail (sans `APP_URL`, pas de lien : l'avertissement
     parle du code seul). Les invitations encore en attente à la mise à jour, elles, ont été
     envoyées par e-mail (boîte commune) : la migration `20261209100000_drop_password_reset`
     les fait expirer (« Expirée » dans la liste, inscription refusée).
210. **Plus d'envoi d'e-mail du tout** — `server/src/mail.ts` et `nodemailer` (+ ses types)
     retirés ; `docker-compose.yml` sans `SMTP_*` / `MAIL_FROM` ni service Mailpit
     (`mail`) ; tests serveur sans Mailpit ; `.env.example`, README, TESTING et
     docs/keycloak.md à jour (une ligne pour les admins Keycloak : mot de passe temporaire
     donné de vive voix, jamais « Send email » / « Execute actions »). Au déploiement :
     `docker compose up -d --remove-orphans` retire l'ancien conteneur Mailpit (ports
     1025 / 8025) ; les variables `SMTP_*` / `MAIL_FROM` du `.env` de prod sont ignorées et
     peuvent être retirées. **Au déploiement de la 1.6.31** : (1) vérifier d'abord que
     Keycloak est bien actif en prod (`curl …/auth/sso/config` → `"enabled":true`, donc
     `KEYCLOAK_CLIENT_SECRET` renseigné) — sinon tout le monde lit « Contactez
     l'administrateur du chat » et le seul recours est `scripts/set-password.js` ; (2) les
     admins refont les invitations encore utiles (expirées par la migration) et les
     remettent en main propre ; (3) faire confirmer à chaque personne inscrite par
     invitation qu'elle a bien créé elle-même son compte (`SELECT email, "acceptedAt" FROM
     "Invitation" WHERE "acceptedAt" IS NOT NULL ORDER BY "acceptedAt" DESC;`). Tests :
     `server/test/http/password-reset-removed.test.js` (routes en 410 avec phrase lisible,
     compte inchangé, plus de table, invitations en attente expirées par la migration),
     `temp-password.test.js` (mot de passe temporaire et commande documentée), invitations
     et `sso.test.js` mis à jour ; e2e `sso.spec.js` (indice sous le formulaire, ancien lien
     `?reset=`) et `journey.spec.js` (invitation : lien, code, « pas d'e-mail », copie ;
     sans lien : l'avertissement parle du code).
211. **Release 1.6.31** (#547) — serveur (migration `20261209100000_drop_password_reset` :
     table `PasswordReset` supprimée, invitations en attente expirées), web, app de bureau et
     APK. Les anciennes versions (TSE en 1.6.30, anciens APK) affichent la phrase de `error`
     si on essaie « Mot de passe oublié ». À demander à l'informatique dans Keycloak :
     *Verify email* et *User registration* coupés, adresse modifiable par un admin seulement
     ([docs/keycloak.md](docs/keycloak.md)).
212. **Release 1.6.32** (#560) — serveur (route `POST /relais/message`, protégée par
     `RELAIS_TOKEN` ; vide = route coupée, `503` ; pas de migration : conversations
     `Channel.kind = "app"`), web, app de bureau et APK (bandeau « lecture seule » à la place
     de la saisie, ni « Répondre » ni « Réagir », pas de transfert vers ces conversations).
     Mise en service : `RELAIS_TOKEN` et `RELAIS_APPS_DOMAIN=apps.charlesmurgat.com` dans le
     `.env` de prod, le même secret en `RELAIS_CHAT_TOKEN` côté plateforme (contrat de la
     route dans le [README](README.md)).

## Itération 2026-12-18 — 13 PR fusionnées, Tauri 2.13, release 1.6.33

213. **11 PR Dependabot fusionnées** (#549–#565) : actions/setup-node 7.2.0 (#549),
     softprops/action-gh-release 3.0.5 (#551), claude-code-action 1.0.296 (#562) ;
     @playwright/test 1.65.2 (#556) ; Tauri 2.13.0, `@tauri-apps/api` / `cli` et crate
     `tauri` (#555) ; dompurify 3.5.1, mammoth 1.13.1, read-excel-file 9.3.25 (#564) ;
     eslint 10.16, typescript-eslint 8.75, @eslint-react/eslint-plugin 5.30.8 (#565) ;
     postcss 8.5.34, @types/node 24.19.5 (#563) ; vite 8.4.2, @vitejs/plugin-react 6.3.1
     (#554) ; globals 17.15 (#553). Tauri 2.13 (tao 0.38, wry 0.58) passe à gtk-rs 0.19 :
     `gtk` et `gdkx11`, dépendances directes de `bring_to_front` (`tray.rs`), suivent, et
     `x11_get_server_time` se prend désormais à la racine de `gdkx11` (module `functions`
     devenu privé). Seule la build Linux le voyait : `desktop-installer.yml`
     (`platform=all`) vert sur Windows et Linux avant le merge. Fusion une par une en
     squash, branche à jour de main et CI verte sur ce head ; #568 rebasée à la main
     (conflit `jszip` / `mammoth` dans `web/package.json`).
214. **Release 1.6.33** — web et app de bureau (Tauri 2.13) ; côté serveur, dépendances de
     développement seulement, aucune migration. Contenu : « Tout télécharger » en une
     archive zip (#568, point 173), indicateur de chargement à l'ouverture des photos
     jointes (#567), dépendances (point 213).

## Itération 2026-12-28 — 12 PR fusionnées, release 1.6.34

215. **Groupes non lus en tête** (#582, signalement #570) — la section « Groupes » de la
     barre latérale trie les non lus d'abord, puis par ordre alphabétique
     (`bySalonUnreadThenName`, `Sidebar.tsx`) ; un groupe ouvert est lu et reprend sa place.
216. **11 PR Dependabot fusionnées** (#571–#583) : helmet 9.0.0 (#581 ; ruptures sans effet
     ici : CSP désactivée, Node 24) ; jose 6.3.1, dompurify 3.5.2, emoji-picker-react 5.3.0,
     jszip 3.10.2, read-excel-file 9.3.31 (#583, qui remplace #579) ; `@tauri-apps/cli`
     2.13.1 (#578) ; vite 8.4.4 (#577) ; postcss 8.5.35 (#580) ; @types/react 19.3.4 (#574) ;
     eslint 10.17 et @eslint-react/eslint-plugin 5.30.9 (#575) ; @playwright/test 1.66.0
     (#576) ; setup-gradle 6.5.0 (#573), claude-code-action 1.0.298 (#572),
     action-gh-release 3.0.6 (#571).
217. **Release 1.6.34** — web, app de bureau et serveur (helmet 9, jose) ; aucune migration.
     Contenu : points 215 et 216.

218. **Bannière de mise à jour desktop sans relancer l'app** (#585) — `checkDesktopUpdate`
     ne tournait qu'au démarrage : une app laissée dans le tray ne voyait jamais la nouvelle
     version. Vérification aussi au focus et toutes les 15 min, comme sur le web (`App.tsx`).
     Les postes en 1.6.34 ou avant doivent être relancés une dernière fois pour voir la 1.6.35.
219. **Release 1.6.35** — web et app de bureau, aucune migration. Contenu : point 218.

220. **Connecteur MCP distant** (#588) — `POST /mcp` : lister et lire ses messages non lus, y
     répondre et les marquer comme lus depuis le mode vocal de Claude. Un seul compte
     (`MCP_ACCOUNT_EMAIL`), secret `MCP_TOKEN` ; la route répond 503 sans configuration.
221. **Recherche dans la conversation ouverte** (#591) — bouton « Rechercher » dans l'en-tête,
     qui réutilise `GET /search` restreint au salon par `channelId`.
222. **Workflow claude-fix** — Opus 5.6 au lieu d'Opus 4.8 (#592) ; suppression des anciennes
     images Playwright du runner après chaque run (#590).
223. **Release 1.6.36** — web, app de bureau et serveur ; aucune migration.
     Contenu : points 220 à 222.

224. **Téléchargements visibles sous Linux** (#594) — « Tout télécharger » enregistrait bien
     l'archive dans Téléchargements, mais WebKitGTK n'affiche rien (WebView2 a sa bulle).
     `on_download` (`main.rs`) ouvre le dossier, fichier sélectionné, ou notifie si c'est
     impossible ou en échec ; vaut aussi pour les logs de diagnostic et le CSV Keycloak. La
     fenêtre est créée dans `setup` (`create: false`), seul endroit où poser ce gestionnaire.
225. **Release 1.6.37** — app de bureau ; rien de nouveau côté web ni serveur, aucune
     migration. Contenu : point 224.

226. **Progression de « Tout télécharger »** (#596) — une barre remplace le bouton pendant le
     téléchargement (pourcentage des octets reçus, puis « Création de l'archive… »), puis
     « Archive prête », ou l'annonce du repli fichier par fichier. L'état vit hors des
     composants (`web/src/archiveDownloads.ts`) : il survit à un changement de conversation.
     Web, PWA et app de bureau. Test : e2e `attachments-download-all.spec.js`.
227. **Release 1.6.38** — web et app de bureau ; serveur inchangé, aucune migration.
     Contenu : point 226.

> **Releases récentes** (desktop-only depuis le pivot PWA, installeur NSIS attaché à la
> GitHub Release) : **0.6.0** (remontée de bug, preview/téléchargement des PJ, GIF),
> **0.6.1** (#46–48), **0.6.2** (#49–53), **0.6.3** (#54–55), **0.6.4** (#56–59, premier
> installeur **signé** + `latest.json` → point de départ de l'auto-update),
> **0.6.5** (#60–62 : force-kill installeur TSE, fixes UX login/menu/notes, pipeline support
> Claude → issue → PR), **0.6.6** (drag-drop fichiers #91, afficher/masquer mdp + placeholders
> #99, Clippy SVG #102), **0.6.7** (« assistant réfléchit » #114, Clippy #98/#113, popup
> signalement #118), **0.7.0** (transfert message #124, notifs par salon #128, raccourci
> installeur #131), **0.7.1** (mentions #135 + emojis #138, Entrée tactile #133, nav recherche
> #94, écran noir PWA #95), **0.7.2** (mentions interactives #143, fuite de brouillon #144,
> drag-drop Desktop #147), **0.7.3** (correctif urgent : pagination des messages — 200 derniers
> + « charger plus anciens », fin de la timeline figée au-delà de 200 messages),
> **0.7.4** (CI durcie lint/SAST/DAST + conteneurs non-root + actions épinglées SHA/Dependabot,
> migrations Prisma versionnées, brouillons par conversation #165, clic notification → conversation
> #169, badge non-lus PWA compteur + Desktop point rouge #170, marquer une conversation non lue #164),
> **0.7.5** (aperçu intégré Word/Excel/CSV/texte #174 + PDF réparé #176, clic notif desktop par
> protocole #169, purge résidu démarrage TSE #178, DM triés par récence + non-lus visibles #179/#180,
> ouverture sur le 1er non-lu + auto-load des anciens #179, mentions surlignées à la saisie #183),
> **0.7.6** (modales plein écran mobile en `dvh` — bouton de validation visible #192, clic notif
> web via service worker #190/#193, pièces jointes 50 Mo configurable via `MAX_UPLOAD_MB` + fix du
> crash `Unexpected token '<'` du desktop #194),
> **1.0.0** (**sortie d'alpha** + SemVer strict et canal de pré-release ; Node 24 LTS,
> React 19, Tailwind 4, Vite 8, Express 5, Prisma 6, zod 4, ESLint 10, Vitest 4 ;
> **dépôt 100 % TypeScript** — phases 1 à 3 du typage ; 4 bugs révélés par l'outillage :
> notification en double, aperçu PDF, composant recréé au rendu, pièce jointe de
> signalement),
> **1.0.1** (modales qui se fermaient sur un glisser sortant #191/#291, **Prisma 6 → 7**
> — adaptateur de driver + `prisma.config.ts` #259, groupage Dependabot par ensemble
> couplé #264/#270/#273, `rust-cache` ré-épinglée sur une release #285),
> **1.0.2** (maintenance seule : dompurify #295, Vite + plugin-react #294,
> Vitest #296, claude-code-action #293),
> **1.1.0** (section CLAUDE = expert supervision #299/#300 + progression #301, barre latérale repliable #298),
> **1.2.0** (auth abonnement/OAuth pour l'expert & le support #304, messages d'erreur clairs + retry #303),
> **1.2.1** (support in-app relayé au SDK de la VM #311 — l'OAuth brut de la 1.2.0 était une impasse ; docs #312),
> **1.2.2** (maintenance : ESLint #309, Prisma #307, @types/react-dom #308, claude-code-action #306),
> **1.2.3** (logo de l'expert Claude animé pendant la rédaction #314),
> **1.3.0** (recherche par mot-clé dans les conversations #319/#338, second expert Murgat Management #339 — web seulement, release desktop jamais publiée),
> **1.3.1** (synchro du fil : messages reçus pendant l'ouverture ou une coupure du socket, plus jamais le fil d'une autre conversation #352 — web seulement, release desktop jamais publiée),
> **1.3.2** (plus de déconnexion quand le serveur est injoignable au démarrage — TSE ; release desktop réparée : crates Tauri alignées + contrôle en CI ; dépendances #343/#345/#347/#348/#350/#353/#354 dont Tauri 2.12 et nodemailer 10 ; la desktop passe de 1.2.3 à 1.3.2),
> **1.3.3** (maintenance : dépendances compatibles serveur + web, plugins Tauri 2.7 avec crates alignées),
> **1.4.0** (compte désactivé vraiment coupé — sockets, pièces jointes, push, planifiés ; suppression définitive d'un utilisateur depuis l'administration ; aucun accès à un salon privé sans en être membre),
> **1.4.1** (« Mes notes » épinglée en tête de la barre latérale, hors des messages directs #362/#363),
> **1.4.2** (bouton « Télécharger » direct à côté de chaque pièce jointe #366/#367 ; `timeout-minutes` sur les jobs de CI #365),
> **1.4.3** (le créateur d'un salon peut le renommer/modifier ou le supprimer ; experts Claude sur Sonnet),
> **1.4.4** (pièces jointes sur mobile : bouton « Télécharger » en overlay #375, vignettes bornées à la largeur du message, icônes par type #371/#373, nom long tronqué #370/#372 ; composer à 320 px #374),
> **1.4.5** (pushs PWA à l'heure : sonde de présence, connexion ≠ présence, Web Push en parallèle avec timeout #377 ; long message notifié avec un extrait sous 4 Ko #378),
> **1.4.6** (push vers tous les appareils, gating de présence retiré #387),
> **1.4.7** (la déconnexion désabonne l'appareil des pushs #390 ; ouverture sur le dernier message malgré des images lentes #389/#391 ; runner `claude:fix` disque plein #392),
> **1.4.8** (« Supprimer pour moi » #396 ; caches Bun et npm du runner #395),
> **1.4.9** (planification distincte de l'envoi #394/#398),
> **1.4.10** (plus de notifications de messages déjà lus ailleurs #400),
> **1.5.0** (onglet Stockage de l'administration #413 ; photos compressées avant l'envoi #410/#411 ; 8 PR Dependabot),
> **1.5.1** (non-lus des sections repliées #415),
> **1.5.2** (alerte disque presque plein dans `support-dev` #417),
> **1.5.3** (démarrage de la PWA sur réseau instable #419),
> **1.6.0** (salons gérés par leurs membres : groupes devenus salons privés, création et gestion comme dans Slack, masquer une conversation, messages de service #421),
> **1.6.1** (admins du salon : le créateur gère son salon, en nomme d'autres, relais automatique au départ du dernier admin #423),
> **1.6.2** (admin de salon désactivé : relais au plus ancien membre actif, rôle retrouvé à la réactivation, badge « Désactivé » #433/#434 ; dépendances #425–#432),
> **1.6.3** (une liste collée garde ses puces, son gras et son code #436 ; job `publish` de la release fiabilisé #435),
> **1.6.4** (alerte disque du serveur TSE dans support-dev #442 ; menu d'un message par appui long #440 ; nom de salon long sur mobile #441),
> **1.6.5** (accusés de lecture : qui a vu quel message, reprise au premier message non affiché #445 ; paliers de l'alerte disque du TSE #444),
> **1.6.6** (« Vu par » au survol des avatars seulement, au toucher sur mobile #452),
> **1.6.7** (« Mes notes » d'office #454 ; failles de ws, engine.io, socket.io-parser et body-parser #455 ; dépendances #446–#450),
> **1.6.8** (« Copier » dans la barre d'actions #457/#460 ; point rouge du tray piloté par les non-lus #458/#461 ; diagnostic desktop #459/#462 ; pipeline `claude:fix` #463),
> **1.6.9** (clic droit sur un message : menu au curseur, menu du navigateur sur une sélection, un lien ou une image #457/#465/#466),
> **1.6.10** (notifications : pushs Android sans attente réseau, lecture au retour du tray, une entrée par conversation sur Windows #468 ; point du tray de la conversation ouverte sans le focus #469),
> **1.6.11** (une seule installation sur le TSE, plus une par session #471),
> **1.6.12** (le logo de Murgat Chat dans l'onglet et la barre latérale #481 ; dépendances #473–#480),
> **1.6.13** (« Murgat Chat » en tête de la barre latérale #483),
> **1.6.14** (les logos de l'équipe : onglet, barre latérale, connexion, appli Windows, PWA #485 ; Playwright 1.65.1 pour Ubuntu 26.04 #486),
> **1.6.15** (maintenance : web-push 4 en ESM, nodemailer 10.5, Vite 8.3.8, plugins Tauri notification 2.8.1 / opener 2.7.3, typescript-eslint 8.72.2, claude-code-action 1.0.271 #487–#492),
> **1.6.21** (les sondages dans les salons, web, PWA, desktop et Android #510),
> **1.6.22** (maintenance : raison exacte des échecs de déploiement dans les alertes #517 ; nodemailer 10.6, dompurify 3.4.18, read-excel-file 9.3.19, eslint 10.15, Tauri 2.12.5 / 2.12.6, vitest 5.1.1, claude-code-action 1.0.283 #512–#516),
> **1.6.23** (menu du tray qui suit la fenêtre, Windows et Linux #522 ; « salon » devient « groupe » #520 ; nom de groupe obligatoire #521 ; effect 3.22.5 sous la CLI Prisma #519),
> **1.6.24** (appli Android : liens cliquables dans les messages et « Copier le texte » #524),
> **1.6.25** (appli Android : conversation ouverte sur les messages récents #526),
> **1.6.26** (appli Android : chargements, envoi et connexion lisibles sur un réseau lent #528),
> **1.6.27** (appli desktop Linux : fenêtre ramenée au premier plan #530),
> **1.6.28** (membres d'un groupe dans une seule liste #532 ; failles de ws et engine.io #539 ; dépendances #533–#538),
> **1.6.29** (app de bureau : plus de conversation bloquée sur « Chargement… » #541).
