# Pigeon : la pige de cadeaux

*[English version: README.md](README.md)*

Organisateur de pige (échange de cadeaux) sans publicité, qui ne demande aucun compte (un lien par personne) et qui sert aussi les comptes communs de descaps.ca, en douze langues (français, anglais, espagnol, portugais, allemand, italien, chinois, japonais, russe, coréen, hindi, créole haïtien) :
- la langue vient du témoin `lang` (partagé avec Potluck sur tout descaps.ca), sinon, pour une personne connectée, de la langue choisie sur son compte (`accounts.lang` dans la base de Potluck, partagée par toutes les applications), sinon des langues du navigateur, sinon l'anglais (`DEFAULT_LANG` de descaps-common) ; le menu des langues en haut la change et, une fois connecté, garde aussi le choix sur le compte (`PUT /api/lang`), pour qu'il suive la personne sur ses autres appareils ; ce menu est celui de descaps-common (`descaps-common/ui`) : chaque langue avec un petit drapeau, et sous un › les régions où certaines sont offertes (français du Canada ou de France, anglais du Canada, des États-Unis ou du Royaume-Uni, espagnol d'Espagne ou du Mexique, portugais du Brésil ou du Portugal), qui changent les dates, les nombres et l'argent mais pas les textes ; le témoin garde la région, le compte seulement la langue ;
- un lien d'invitation à usage unique par personne, ou un lien d'inscription pour tout le groupe ;
- règles de pige : conjoints, pas de réciprocité, pas la même personne que l'an dernier, groupes d'exclusion ;
- exclusions personnelles : chacun peut nommer des personnes à qui il préfère ne pas donner, jusqu'à la moitié des autres participants et au moins 2 (à sens unique, invisible même pour l'organisateur, qui n'en voit que le nombre ; verrouillées après la pige) ;
- ajout ou retrait d'une personne après la pige sans tout refaire (une seule personne change de nom) ;
- listes de souhaits : jusqu'à 5 liens par idée (les librairies et commerces d'ici d'abord, si on veut), une image toujours montrée en entier, jamais rognée, un prix et des précisions ; réservation d'une idée, invisible pour son auteur ;
- **piger dans une liste de Pochette**, l'app des listes de cadeaux de descaps.ca : un participant connecté montre des idées de ses propres listes, ou de celle d'un enfant dont il est parent responsable. Les autres ne voient que les idées choisies, toujours à jour. Une idée a une seule réservation, dans tous les échanges et dans Pochette : prise à un endroit, elle est prise partout, et personne n'apprend par qui ni dans quel groupe ;
- messages anonymes dans les deux sens entre le pigé et son père Noël secret ;
- un budget clair : l'organisateur dit si le montant comprend les taxes, et choisit sa région. Chacun voit aussi l'autre montant, à titre indicatif : « 70 $ avant taxes, soit environ 80,48 $ taxes incluses au Québec ». Les taux sont dans `shared/budget.ts` ;
- éditions successives du même groupe ;
- **couples qui participent ensemble** (pige d'un groupe) : deux conjoints du groupe peuvent être un seul participant, qui donne un cadeau et en reçoit un, au budget habituel (le but : dépenser moins). Ils le choisissent eux-mêmes en arrivant (leur invitation, ou « Je suis … » sur le lien d'inscription, le demande d'abord quand leur conjoint participe seul) ou plus tard dans leur espace (« Nous participons en couple ») ; connectés avec leur compte, ils arrivent dans leur espace, où c'est offert en premier ; l'autre le voit à sa prochaine visite et peut participer de nouveau séparément. L'organisateur peut aussi le faire depuis la liste. Seulement avant la pige, ou, pour une pige faite ailleurs, avant que l'un d'eux ait indiqué sa pige. Les deux prénoms (« Fanny et Guy », dans chaque langue), les deux images et une marque 👫 ; un seul espace pour les deux (la personne pigée, une liste de souhaits où chaque idée peut dire « pour Fanny », « pour Guy » ou les deux, les mêmes messages anonymes) ; qui les pige lit « un cadeau pour le couple, au budget habituel ». Les règles suivent les membres : le couple ne donne à personne à qui l'un d'eux a donné l'an dernier, et ses exclusions personnelles sont celles des deux ;
- **pige faite ailleurs** (Pikkado, chapeau…) : chacun indique la personne qu'il a pigée, une seule fois. Pigeon vérifie que personne n'est pigé deux fois et annonce que la pige est complète quand tout le monde a répondu ; l'organisateur voit qui a répondu, jamais qui a pigé qui, et peut effacer une réponse en cas d'erreur. Si quelqu'un se retire, la personne qui l'avait pigé reprend la personne qu'il avait pigée, pour garder la chaîne complète.

Pigeon est un logiciel libre (licence [AGPL-3.0](LICENSE)) : vous pouvez l'installer chez vous ou proposer des améliorations. Si vous mettez en ligne une version modifiée, la licence vous demande d'en publier le code.

## L'installer sur un téléphone ou une tablette

Pigeon s'installe comme une app, avec son icône, en plein écran, sans magasin d'applications :

- **iPhone, iPad** : ouvrez pigeon.descaps.ca dans Safari, touchez Partager (le carré avec une flèche), puis **Sur l'écran d'accueil**. Depuis iOS 16.4, Chrome, Edge et Firefox l'offrent aussi dans leur menu Partager.
- **Android** : ouvrez-la dans Chrome, ouvrez le menu ⋮, puis **Installer l'application** (ou **Ajouter à l'écran d'accueil**). Chrome peut aussi le proposer dans un bandeau.
- **Ordinateur** : Chrome et Edge montrent un bouton d'installation dans la barre d'adresse.

Connectez-vous une fois dans l'app installée. Sur iPhone et iPad, une app installée garde ses propres témoins, à part de Safari : être connecté dans Safari ne suit pas, et chaque app installée de descaps.ca (Potluck, Pigeon, Popote) le demande une fois. Sur Android, elle partage ceux de Chrome. Le code arrive par courriel : iOS l'offre au-dessus du clavier, ou passez à Mail et revenez, l'app reste à l'étape du code. Sans compte, Pigeon se souvient de vos échanges sur l'appareil ; sur iPhone et iPad, l'app installée ne voit pas ceux retenus dans Safari, et ne peut pas ouvrir un lien personnel (`#me=…`, `#invite=…`) : les liens reçus par courriel s'ouvrent dans Safari, où ils fonctionnent comme avant. Connecté, vous retrouvez vos groupes dans l'app installée aussi.

Quand une nouvelle version est en ligne, l'app affiche « Une nouvelle version est prête » avec un bouton Recharger : rien ne change sous vos doigts. Hors ligne, elle s'ouvre quand même (la dernière version gardée) et le dit ; les données (groupes, listes, messages) ont besoin d'Internet.

Comment ça marche : `scripts/pwa.mjs` contient le nom, les couleurs et le logo ; `public/icons/` les icônes tirées de ce logo (`node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons`, avec Chrome ; versionnées, donc le build n'en a pas besoin). `npm run build` écrit dans `dist/` un manifeste par langue (`manifest.<lang>.webmanifest`, la page choisit le sien), la page hors ligne et le service worker (`sw.js`), versionné par le contenu de ce qu'il garde. Ce worker est celui de descaps-common (`descaps-common/pwa/build`, `descaps-common/ui/pwa`) : il ne garde que la coquille de l'app (la page, `app.js`, `style.css`, les morceaux, les icônes, les polices), jamais rien sous `/api`, jamais une requête autre que GET, jamais une réponse qui pourrait porter la session. `npm run dev` sert `public/`, sans worker : pour l'essayer, `npm run build && npx wrangler pages dev dist`.

## Structure

| Fichier | Rôle |
|---|---|
| `public/index.html` | La page (le cadre seulement ; les vues sont dessinées par `app.js`) |
| `public/style.css` | Les styles |
| `src/ui/*.ts` | Le code de l'interface (TypeScript), un module par vue (`home`, `account`, `groups`, `manage`, `admin`, `join`, `me`) et par outil (`dom`, `api`, `lang`, `menu` (le menu du compte), `budget`, `layout` (le cadre : le logo, qui ouvre les autres apps de descaps.ca, le menu des langues, le pied de page), `nav`, `sortable`, `wishes`). `main.ts` lit l'adresse et affiche la bonne vue. `npm run build:ui` les assemble avec esbuild dans `public/app.js` (un module ES, avec le français, la source, dedans) et un morceau par autre langue dans `public/chunks/`, chargé seulement quand la page montre cette langue ; tous sont générés et ne sont pas dans git |
| `functions/api/[[path]].ts` | Le routeur de l'API (Cloudflare Pages Functions) |
| `server/*.ts` | Le code de l'API, un module par domaine : accès (`access`), comptes : le gestionnaire de connexion de descaps-common sous `/api/auth` et « Mon compte » sous `/api/account` (`accounts`), session et appartenance (`potluck`), groupes (`groups`), « Gérer le groupe » : le `manageApi` de descaps-common sous `/api/groups/:gid/manage`, avec les crochets de Pigeon, et la création d'un groupe (`manage`), organisateur (`organizer`), pige (`draw`), inscription (`join`), espace du participant (`me`), souhaits (`wishes`). Les types des tables et des requêtes sont dans `server/types.ts` |
| `descaps-common` (dépendance) | Les comptes communs (inscription et connexion par mot de passe ou code reçu par courriel, adresses, sessions, appartenance par adresse confirmée, courriels des comptes), les règles des groupes (membres, gestionnaires et propriétaire, couples, parents, familles), les mêmes que dans Potluck, et le schéma de la base de Potluck (`node_modules/descaps-common/schema.sql`). Son moteur de langues (`descaps-common/i18n` : choix de la langue, messages ICU, dates et montants par `Intl`) est le seul qu'utilise Pigeon, au serveur comme dans la page. Ses refus ont leurs propres textes dans chaque langue, renvoyés avec leur clé dans `code`. C'est le paquet npm du dépôt [descaps-common](https://github.com/jocgir/descaps-common), fixé à une étiquette de version dans `package.json` ; pour le changer, on modifie ce dépôt, on étiquette une version, puis on change l'étiquette ici |
| `shared/draw.ts` | Les règles de la pige, sans base de données (testées dans `test/draw.test.ts`). La pige faite ailleurs est décrite en tête de `server/draw.ts` |
| `locales/server/<langue>.json`, `locales/ui/<langue>.json` | Les catalogues, un fichier JSON par langue, clés plates à points, en ICU MessageFormat (`{name}`, `{n, plural, one {# idée} other {# idées}}`, `{drawn, select, yes {…} other {}}`, `<b>…</b>`). `server/` contient les erreurs de l'API et les notes de pige (`server/i18n.ts` donne `t()`) ; `ui/` contient les textes de la page, le texte du budget (`shared/budget.ts`) et les noms des régions (`src/ui/lang.ts` donne `tx()` et `h()`). Le français est la source (`SOURCE_LANG`) : ses clés donnent les types des clés. Une clé manquante dans une langue est remplacée par l'anglais, puis le français. L'API répond aux erreurs par `{ error, code }` : `error` dans la langue de la personne, `code` la clé stable |
| `shared/api.ts` | Les types des réponses de l'API, partagés par le serveur (qui les produit) et l'interface (qui les lit) : tsc vérifie que les deux s'accordent |
| `migrations/*.sql` | Les tables de la base D1, une migration par changement, dans l'ordre. Leur suivi est dans la table `pigeon_migrations`, pour pouvoir partager la base avec une autre app |
| `scripts/import-json.mjs` | Importe un groupe fait ailleurs (par exemple extrait de Pikkado) : participants, listes, liens et images. Voir l'en-tête du fichier. Un couple inscrit comme une seule entrée devient un participant sans membre ; une fois la pige reliée au groupe, l'organisateur le relie aux deux membres (le ⋯ du participant, « Relier à un membre du groupe », puis « Participer ensemble avec … »), même après qu'il a indiqué sa pige |
| `server/joint.ts` | Participer ensemble : réunir deux participants en un (membres, listes, exclusions, réservations), les séparer, et relier un participant aux membres qu'il représente |
| `server/gifts.ts` | Piger dans les listes de Pochette : le seul code qui lit ses tables (`gift_…`, dans la même base), et ce que deviennent les réservations quand la pige est refaite, que quelqu'un part ou que l'échange est supprimé. Quand on demande dans Pochette de libérer une idée prise ici, la personne qui l'a prise répond dans son espace. Sans ces tables, ou avec celles d'avant la migration `0002` de Pochette, Pigeon fonctionne comme avant |
| `server/reservations.ts`, `server/rules.ts` | Réserver et libérer une idée de Pochette. `reservations.ts` est une copie du fichier de Pochette : modifiez-le d'abord là-bas |
| `wrangler.example.toml` | Modèle de la configuration Cloudflare. Votre `wrangler.toml` (avec l'identifiant de votre base) n'est pas dans git |

## Essayer en local

Aucun compte Cloudflare n'est nécessaire.

```bash
npm install
cp wrangler.example.toml wrangler.toml
npm run db:local
npm run dev
```

Puis ouvrez http://localhost:8788.

`npm run dev` assemble l'interface une fois au démarrage. Pour qu'elle se réassemble à chaque modification de `src/ui/`, lancez aussi `npm run build:ui -- --watch` dans un autre terminal, puis rechargez la page.

`npm run dev:gifts` lance Pigeon et [Pochette](https://github.com/jocgir/pochette) (dans `../pochette`, ou là où le dit `POCHETTE_DIR`, avec son `npm install` déjà fait) sur une même base locale, à part de la vôtre, avec des personnes, des listes, des échanges et des demandes de libérer une idée, tous inventés. `PIGEON_PORT` et `POCHETTE_PORT` changent les ports.

## Tests

```bash
npm test
npm run typecheck
npm run lint
```

`npm run lint` vérifie le style du code et les erreurs courantes avec [Biome](https://biomejs.dev) (`biome.json`) ; `npm run format` corrige ce qui peut l'être.

- `test/draw.test.ts` vérifie les règles de la pige : conjoints, groupes d'exclusion, réciprocité, l'an dernier (aussi pour un couple réuni ou séparé depuis), exclusions personnelles.
- `test/joint.test.mjs` vérifie les couples qui participent ensemble, sur le vrai schéma de Potluck : le choisir en arrivant (une invitation et le lien d'inscription, refusé sans conjoint ou trop tard, l'invitation restant alors inutilisée, l'invitation du conjoint ouvrant l'espace du couple), se réunir depuis son espace (espace et liste partagés, l'union de leurs exclusions, les prénoms dans chaque langue, l'ancien lien de celui qui se joint ne fonctionne plus), participer séparément (qui le demande retrouve son propre participant, avec les idées pour lui), l'organisateur qui réunit et sépare (des conjoints seulement), trop tard une fois la pige faite ou indiquée, la personne qui les pige voit les deux prénoms, la pige de l'an dernier suivie par les membres, une pige faite ailleurs, et un couple importé comme une seule entrée relié aux deux membres.
- `test/i18n.test.ts` vérifie les langues : `checkCatalogs` (descaps-common) ne trouve rien de manquant, de trop ou d'invalide dans aucun catalogue, chaque message se formate dans chaque langue, les pluriels, et le choix de la langue (témoin, compte, navigateur, anglais).
- `test/budget.test.ts` vérifie le texte du budget en plusieurs langues, y compris les valeurs enregistrées avant que le code soit en anglais.
- `test/accounts.test.mjs` vérifie les comptes servis par Pigeon, sur le vrai schéma de Potluck (le `schema.sql` de descaps-common), avec les codes affichés en local (`DEV=1`) : inscription par code, connexion par mot de passe, plus aucun code une fois un mot de passe choisi, une réinitialisation qui ne connecte jamais et ferme les sessions, l'ajout et la confirmation d'une adresse, l'appartenance par adresse confirmée seulement, « Mon compte » par le gestionnaire de descaps-common (401 sans session, sa vue, une image ajoutée puis servie sans session, montrée dans la session et parmi les membres du groupe, « Me déconnecter de tous mes appareils »), un ancien compte sans adresse à qui on en demande une, la déconnexion (sur descaps.ca : les deux témoins, celui du domaine et celui de l'hôte, retirés avec `Max-Age=0`, la session effacée, et un autre compte qui se connecte juste après) ; et les liens d'organisateur, de participant et d'invitation, qui fonctionnent sans aucun compte.
- `test/potluck.test.mjs` vérifie les groupes avec la session commune : une session valide, périmée ou inconnue, un participant sans invitation, un gestionnaire du groupe ; la gestion du groupe depuis Pigeon par le `manageApi` de descaps-common (gestionnaires seulement, un membre refusé partout, un membre qui a pris part à une pige gardé inactif, un nouveau nom suivi dans les piges), et la création d'un groupe refusée sans adresse confirmée, sur le vrai schéma de Potluck.
- `test/declared.test.mjs` vérifie la pige faite ailleurs : réponse unique, personne pigée deux fois, réponse effacée par l'organisateur, retrait d'une personne, pige complète.
- `test/api.test.mjs` lance l'app sur une base locale jetable, puis l'utilise comme un navigateur : création du groupe, invitations, souhaits et réservations, pige, messages, ajout et retrait après la pige, nouvelle édition, et les protections (JSON seulement, au plus 10 piges par heure d'une même adresse).
- `test/gifts.test.mjs` vérifie la pige dans les listes de Pochette sur une vraie base locale, avec Pochette elle-même quand elle est dans `../pochette` : une idée prise au même instant depuis deux échanges et Pochette, toutes les réponses à la personne qui reçoit identiques qu'une idée soit prise, demandée ou non, une demande de libérer une idée à laquelle on répond ici ou qui aboutit dans Pochette, et chaque façon de libérer une réservation. `test/gifts-migrations.test.mjs` applique les migrations des deux apps dans les deux ordres, et sur une base déjà utilisée. `test/reservations.test.ts` compare les fichiers copiés de Pochette aux originaux (ignoré quand Pochette n'est pas là, comme sur GitHub).
- `test/pwa.test.mjs` vérifie l'app installable : la taille des icônes, un manifeste par langue au build, et le service worker lancé contre un faux réseau : aucune réponse de `/api` (avec un témoin de session, même avec des en-têtes qui permettent le cache, GET ou non, navigation ou non) n'est jamais gardée ni servie par le worker.
- `npm run typecheck` vérifie les types TypeScript : l'API (`tsconfig.json`), les tests (`test/tsconfig.json`) et l'interface (`src/ui/tsconfig.json`).

Les tests roulent aussi sur GitHub à chaque PR, y compris celles qui viennent d'un fork.

## Mettre en ligne chez vous (gratuit)

Le palier gratuit de Cloudflare (Pages, Functions et D1) suffit largement pour un usage familial.

1. Créez un compte gratuit sur https://dash.cloudflare.com, puis connectez l'outil à votre compte ; une page s'ouvre dans le navigateur pour autoriser :
   ```bash
   npx wrangler login
   ```
2. Copiez le modèle de configuration, et changez au besoin le nom du projet (`name`), qui donne l'adresse `<name>.pages.dev` :
   ```bash
   cp wrangler.example.toml wrangler.toml
   ```
3. Créez la base de données, puis copiez l'identifiant `database_id` affiché dans `wrangler.toml` :
   ```bash
   npx wrangler d1 create pigeon
   ```
4. Créez les tables dans la base en ligne (la commande n'applique que les migrations pas encore faites) :
   ```bash
   npm run db:remote
   ```
5. Publiez le site. `npm run deploy` assemble l'interface, construit `dist/` (une copie de `public/` où `index.html` charge `app.js` et `style.css` avec une empreinte, `?v=…`, pour que chaque mise à jour soit vue tout de suite), puis le met en ligne. La première fois, wrangler crée le projet :
   ```bash
   npm run deploy
   ```
6. Pour une mise à jour, refaites les étapes 4 et 5.
7. Domaine personnel : dans le tableau de bord, **Workers & Pages → (votre projet) → Custom domains**.

## Comptes et groupes, partagés avec Potluck (facultatif)

Tout le monde s'inscrit dans Pigeon même, à l'allure de Pigeon, avec une adresse courriel : un code à 6 chiffres lui est envoyé, et l'entrer crée le compte (l'adresse confirmée) ; à cette étape, la personne peut choisir un mot de passe (au moins 12 caractères, avec une indication de sa solidité), ou continuer à se connecter par code reçu par courriel. Une fois qu'un compte a un mot de passe, il se connecte avec lui et aucun code ne lui est plus envoyé ; « Mot de passe oublié ? » envoie un code qui sert seulement à en choisir un nouveau (il ne connecte jamais) ; « Utiliser une autre adresse » revient à l'adresse, toujours remplie. Le formulaire est celui de descaps-common (`mountSignIn` de `descaps-common/ui/signin`, le même dans toutes les applications, avec ses propres textes dans chaque langue), avec les classes de Pigeon ; un changement de langue garde son étape. Son côté serveur est le `signInApi` de descaps-common, sous `/api/auth` (`/start`, `/code`, `/password`, `/reset`, `/reset/finish`, `/signout`) ; les chemins de connexion d'avant (`/api/account/start`, `/code`, `/signin`, `/signout`, `/reset`, `/reset/finish`) répondent encore, pour une page chargée avant un déploiement. En local (`DEV=1`), les nouveaux mots de passe ne sont pas vérifiés auprès de Have I Been Pwned (`breachCheck: false`), pour que le serveur local et les tests fonctionnent hors ligne ; en production, ils le sont toujours. La page du compte (`#account`) est « Mon compte » de descaps-common (`mountAccountPage` de `descaps-common/ui/account`, la même page dans Potluck, Pigeon et Popote, avec ses propres textes dans chaque langue), dessinée dans le cadre et avec les classes de Pigeon : les adresses (ajouter, confirmer par code, rendre principale, retirer), le mot de passe (le choisir ou le changer, au moins 12 caractères, avec une indication de sa solidité), la langue (son menu fonctionne comme celui de la barre du haut), jusqu'à 6 images de la personne (une par défaut, et « l'image utilisée ici » pour Pigeon) et « Me déconnecter de tous mes appareils » ; dessous, le bouton « Me déconnecter » de Pigeon. Son côté serveur est l'`accountApi` de descaps-common, monté par le routeur pour tout chemin `/api/account/…` qui n'est pas l'un des anciens chemins de connexion ; une image est servie sans session à `/api/account/images/:id` (son identifiant est sa version : gardée en cache pour de bon), et l'ajout d'une image permet un corps de requête jusqu'à 70 000 caractères (20 000 ailleurs).

Là où Pigeon montre l'initiale ronde d'une personne (les membres d'un groupe, la gestion d'un groupe, les participants et les listes d'une pige d'un groupe), il montre plutôt l'image de son compte dans Pigeon quand elle en a une (`memberImageIds` et `imageUrl` de descaps-common) ; le menu du compte de la barre du haut montre celle de la personne connectée (`image` dans `GET /api/session`). Une pige faite avec des liens ne montre que des initiales.

Le logo ouvre les autres apps de descaps.ca, pour tout le monde, connecté ou non (le sélecteur d'apps de descaps-common, `descaps-common/ui/apps` : l'accueil de Pigeon en premier, puis les autres avec leur icône et leur description ; le nom et l'adresse de Popote suivent la langue). Une fois connecté, la barre du haut a un menu du compte (un bouton rond avec l'image du compte, ou une silhouette ; `accountMenu` de descaps-common, le même dans chaque app) : « Mon compte » et « Me déconnecter ». La déconnexion (`POST /api/auth/signout`, le `signOut` de descaps-common) efface les sessions du navigateur et retire `pl_session` pour tout le domaine et pour l'hôte : la personne est déconnectée de toutes les applications. Ce sont les comptes de toutes les applications de descaps.ca ([Potluck](https://github.com/jocgir/potluck), Pigeon, Popote) : le code est celui de descaps-common, les tables sont dans la base de Potluck, et une connexion vaut dans toutes les applications.

**Aucun compte n'est nécessaire pour une pige faite avec des liens** : les liens d'organisateur, de participant, d'invitation et d'inscription fonctionnent exactement comme avant, connecté ou non.

Si votre famille utilise aussi Potluck, les deux apps partagent les groupes. Une fois connecté, Pigeon s'ouvre sur « Mes groupes » : chaque groupe avec ses piges. Les gestionnaires d'un groupe créent une pige en cochant les membres qui y participent. Les couples du groupe ne se pigent pas, et on peut aussi séparer les familles. Il n'y a aucun lien à envoyer : chacun voit ses piges en se connectant.

On gère le groupe dans Pigeon comme dans Potluck (« Gérer le groupe ») : ses membres, leur rôle, les couples, les parents responsables, les sous-groupes et son nom. On crée aussi un groupe depuis « Mes groupes ». Les règles sont celles de Potluck, dans le code commun ([descaps-common](https://github.com/jocgir/descaps-common)) : un groupe a un propriétaire (celui qui l'a créé) et des gestionnaires ; il reste toujours au moins un gestionnaire ; un membre qui a pris part à une pige ou apporté un plat devient inactif au lieu d'être effacé. Un groupe créé dans Pigeon n'a pas de repas : dans Potluck, ses gestionnaires créent le premier en l'ouvrant.

Depuis descaps-common 1.7.0, « Gérer le groupe » (`#manage=…`) est l'écran de descaps-common, le même dans Potluck, Pigeon et Popote (`mountGroupManager` de `descaps-common/ui/group`, avec ses propres textes dans chaque langue), dessiné dans le cadre et les classes de Pigeon ; son côté serveur est le `manageApi` de descaps-common, monté par le routeur sous `/api/groups/:gid/manage` (`GET`, puis `POST /name`, `/members`, `/members/:id`, `/members/:id/remove`, `/families` ; l'ancienne `/api/groupes/:gid/gestion` aussi). Tout changement est réservé aux gestionnaires du groupe. Ce qui reste propre à Pigeon est dans ses crochets (`server/manage.ts`) : un membre qui a pris part à une pige (`people_members`) reste, inactif, quand on le retire ; le nouveau nom d'un membre suit dans les piges (`people_members.name`). Les anciennes routes (`PUT /api/groups/:gid`, `/members…` en `PATCH` et `DELETE`, `PUT /families`) n'existent plus.

- Une personne fait partie d'un groupe quand l'une de ses adresses confirmées est le courriel d'un de ses membres (se connecter ne rend jamais membre de rien). Un ancien compte créé par le lien personnel d'un membre, sans adresse, retrouve encore ses groupes ; Pigeon lui demande d'ajouter une adresse. Créer un groupe demande une adresse confirmée.
- `wrangler.toml` relie la base de Potluck (binding `PL`). Pigeon y crée les comptes, sessions et codes avec le code de descaps-common, y lit et modifie les groupes (avec les règles communes) et la dernière visite des membres, et garde la langue d'une personne connectée sur son compte (`accounts.lang`). **Pigeon ne change jamais le schéma de cette base** : les tables d'identité sont celles de descaps-common, et ses migrations (`node_modules/descaps-common/migrations/`, p. ex. `0002-shared-accounts.sql` pour 1.3.0) sont appliquées par Potluck seulement, avant le déploiement de Pigeon. descaps-common 1.5.0 (« Mon compte », images, mots de passe poivrés) demande son `0003-account-center.sql` sur la base de Potluck (lancé depuis Potluck), puis Potluck, Pigeon et Popote déployés l'un juste après l'autre : tant que les trois ne sont pas en 1.5.0, un mot de passe choisi ou renouvelé dans une application en 1.5.0 est refusé par une application encore en 1.4.x.
- `ACCOUNTS_SECRET`, un secret, le même dans toutes les applications de descaps.ca : `npx wrangler pages secret put ACCOUNTS_SECRET`. Il sert aux empreintes des codes et déchiffre la clé Resend commune à descaps.ca qui envoie les courriels des comptes (enregistrée une fois avec le `scripts/account-mail.ts` de descaps-common). Pigeon met les courriels dans son propre cadre.
- `COOKIE_DOMAIN` (`descaps.ca` dans `wrangler.toml`) : sur ce domaine, le témoin de session (`pl_session`) vaut pour tout le domaine, et une connexion vaut dans toutes les applications. Ailleurs (`pages.dev`, `localhost`), il vaut pour l'hôte seulement.
- `POCHETTE_URL` (facultatif) : l'adresse de Pochette, pour le lien « Ouvrir dans Pochette ». Par défaut https://pochette.descaps.ca.
- En local, mettez `ACCOUNTS_SECRET=nimportequoi` et `DEV=1` dans `.dev.vars` (pas dans git), et créez une fois les tables de Potluck avec `npx wrangler d1 execute PL --local --file node_modules/descaps-common/schema.sql`. Sans clé de courriel enregistrée, aucun courriel ne part : le code s'affiche sur la page.
- Une pige est reliée à un groupe par `groups.pl_group`, et chaque participant (une place dans la pige) à un ou plusieurs membres par `people_members` (`migrations/0005_people_members.sql`, qui remplace `people.member_id`) : un pour qui participe seul, deux pour un couple qui participe ensemble. Il n'y a pas d'indicateur « couple » : le même code pour tout le monde. `edition_members` garde les membres de chaque participant à la fin d'une édition (« édition suivante »), pour que « pas la même personne que l'an dernier » suive les personnes quand un couple se réunit ou se sépare ; `wishes.for_member` dit pour qui est une idée d'une liste partagée.
- Sans comptes, supprimez le bloc `PL` : Pigeon fonctionne avec ses liens personnels.

## Déployer

Les couples qui participent ensemble (`migrations/0005_people_members.sql`) changent la base de Pigeon : appliquer la migration (`npm run db:remote`) juste avant de déployer (`npm run deploy`), car le code d'avant lit `people.member_id`, qu'elle retire. La base de Potluck ne change pas.

Le passage à descaps-common 1.7.0 (« Gérer le groupe ») ne demande aucune migration, ni dans la base de Pigeon ni dans celle de Potluck. La version v1.7.0 de descaps-common doit d'abord être étiquetée ; ensuite, rafraîchir `package-lock.json` (`npm install`) et déployer (`npm run deploy`). Potluck, Pigeon et Popote peuvent être déployés dans n'importe quel ordre.

## Protections

- Toute écriture (toute méthode sauf `GET` et `HEAD`) doit être envoyée en `content-type: application/json`, sinon l'API répond 415 (`request.jsonExpected`) : le formulaire d'un autre site ne peut pas écrire sans requête CORS préalable. Les images importées voyagent dans le JSON, en adresses `data:`.
- Créer une pige avec des liens (`POST /api/exchanges`, ou l'ancien `POST /api/groups` avec un `organizer`) ne demande aucun identifiant : une même adresse (`cf-connecting-ip`) en crée donc au plus 10 par heure, puis reçoit 429 (`exchange.tooMany`). Les compteurs sont dans la table `pigeon_throttle` (`migrations/0004_throttle.sql`).

## Les adresses d'avant

L'API et les adresses des pages sont en anglais (`/api/exchanges`, `/api/groups/:id/manage`, `#group=`, `#new=`, `#manage=`). Les anciennes, en français, fonctionnent toujours (`/api/groupes/:id/gestion`, `#groupe=`, `#nouvelle=`, `#gerer=`…), comme les liens déjà envoyés (`#me=`, `#admin=`, `#invite=`, `#join=`, `#g=`) et les données gardées par le navigateur (clé `pigeon` du `localStorage`).

## Déploiement automatique

Chaque fusion dans `main` est déployée par GitHub Actions (la tâche `deploy` de `.github/workflows/tests.yml`) une fois les tests réussis. `npm run deploy` fonctionne toujours à la main. Le dépôt a besoin de ces secrets Actions : `CLOUDFLARE_API_TOKEN` (permissions : Cloudflare Pages Edit et D1 Read) et `CLOUDFLARE_ACCOUNT_ID`, plus `WRANGLER_TOML`, le contenu de votre `wrangler.toml` : après avoir modifié ce fichier, lancez `gh secret set WRANGLER_TOML < wrangler.toml`.

Les migrations restent manuelles : une fusion qui en apporte une n’est pas déployée tant qu’elle n’est pas appliquée (`npm run db:remote`) ; relancez ensuite la tâche échouée.

## Contribuer

Faites un fork, une branche, puis une PR. Avant de l'envoyer, `npm test`, `npm run typecheck` et `npm run lint` doivent passer. N'ajoutez jamais de vraies données (noms, listes, courriels) dans le dépôt, même dans les tests : `test/` n'utilise que des données fictives. Un nouveau texte a une clé dans chaque catalogue de son côté (`locales/server/` ou `locales/ui/`), le français d'abord ; `npm test` dit ce qui manque.

### Ajouter une langue

1. Ajoutez-la à descaps-common (`LANGS`, `LANG_NAMES`, sa locale, et ses catalogues là-bas), publiez une version et changez l'étiquette dans `package.json`.
2. Ajoutez `locales/server/<langue>.json` et `locales/ui/<langue>.json` (copiez `fr.json` et traduisez les valeurs ; gardez les `{arguments}`, les formes plural et select et les balises `<b>`), importez celui du serveur dans `server/i18n.ts` et `test/catalogs.ts`, et ajoutez celui de l'interface à `LOADERS` dans `src/ui/lang.ts`.
3. `npm test` vérifie les nouveaux catalogues ; le menu des langues affiche la langue de lui-même.
