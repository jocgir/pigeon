# Pigeon : la pige de cadeaux

Organisateur de pige (échange de cadeaux) sans mot de passe ni publicité :
- un lien d'invitation à usage unique par personne, ou un lien d'inscription pour tout le groupe ;
- règles de pige : conjoints, pas de réciprocité, pas la même personne que l'an dernier, groupes d'exclusion ;
- exclusions personnelles : chacun peut nommer des personnes à qui il préfère ne pas donner, jusqu'à la moitié des autres participants et au moins 2 (à sens unique, invisible même pour l'organisateur, qui n'en voit que le nombre ; verrouillées après la pige) ;
- ajout ou retrait d'une personne après la pige sans tout refaire (une seule personne change de nom) ;
- listes de souhaits avec liens et prix, réservation d'une idée invisible pour son auteur ;
- messages anonymes dans les deux sens entre le pigé et son père Noël secret ;
- éditions successives du même groupe.

## Structure

| Fichier | Rôle |
|---|---|
| `public/index.html` | Toute l'interface (une seule page) |
| `functions/api/[[path]].js` | L'API, exécutée par Cloudflare Pages Functions |
| `schema.sql` | Les tables de la base D1 |
| `wrangler.toml` | La configuration Cloudflare |

## Essayer en local

```bash
npm install
npm run db:local
npm run dev
```

Puis ouvrez http://localhost:8788.

## Mettre en ligne (gratuit)

Le glisser-déposer du tableau de bord Cloudflare ne prend pas l'API : il faut passer par l'outil `wrangler`, déjà installé dans le projet.

1. Créez un compte gratuit sur https://dash.cloudflare.com (adresse personnelle).
2. Connectez l'outil à votre compte ; une page s'ouvre dans le navigateur pour autoriser :
   ```bash
   npx wrangler login
   ```
3. Créez la base de données, puis copiez l'identifiant `database_id` affiché dans `wrangler.toml` :
   ```bash
   npx wrangler d1 create pigeon
   ```
4. Créez les tables dans la base en ligne :
   ```bash
   npm run db:remote
   ```
5. Publiez le site ; la première fois, wrangler crée le projet « pigeon » et donne son adresse `pigeon-xxx.pages.dev` :
   ```bash
   npm run deploy
   ```
6. Pour une mise à jour, refaites seulement l'étape 5.
7. Domaine personnel : dans le tableau de bord, **Workers & Pages → pigeon → Custom domains**.

Le palier gratuit de Cloudflare (Pages, Functions et D1) suffit largement pour un usage familial.
