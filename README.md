# Pigeon: the gift exchange draw

*[Version française : LISEZMOI.md](LISEZMOI.md)*

A Secret Santa organizer with no passwords and no ads, in eight languages (French, English, Spanish, Portuguese, German, Italian, Chinese, Japanese):
- the language comes from the `lang` cookie (shared with Potluck across descaps.ca), else from the browser's languages, else French; the language menu at the top switches it;
- one single-use invite link per person, or one sign-up link for the whole group;
- draw rules: spouses, no reciprocity, not the same person as last year, exclusion groups;
- personal exclusions: everyone may name people they would rather not give to, up to half of the other participants and at least 2 (one-way, hidden even from the organizer, who only sees how many there are; locked once the draw is made);
- adding or removing someone after the draw without redoing it (only one person's name changes);
- wish lists: up to 5 links per idea (local bookshops and stores first, if you like), a picture always shown whole, never cropped, a price and details; reserving an idea, hidden from its owner;
- anonymous messages both ways between a person and their secret Santa;
- a clear budget: the organizer says whether the amount includes taxes, and picks their region. Everyone also sees the other amount, as a guide: “$70 before taxes, that is about $80.48 taxes included in Quebec”. The rates are in `shared/budget.ts`;
- successive editions of the same group;
- **a draw made elsewhere** (Pikkado, a hat…): each person says whom they drew, once. Pigeon checks that nobody is drawn twice and says the draw is complete once everyone has answered; the organizer sees who answered, never who drew whom, and can clear an answer made by mistake. If someone drops out, whoever drew them takes the person they had drawn, so the chain stays complete.

Pigeon is free software ([AGPL-3.0](LICENSE)): you may run it yourself or propose improvements. If you put a modified version online, the license asks you to publish its code.

## Layout

| File | Role |
|---|---|
| `public/index.html` | The page (the frame only; the views are drawn by `app.js`) |
| `public/style.css` | The styles |
| `src/ui/*.ts` | The UI code (TypeScript), one module per view (`home`, `groups`, `manage`, `admin`, `join`, `me`) and per tool (`dom`, `api`, `lang`, `budget`, `layout`, `nav`, `sortable`, `wishes`). `main.ts` reads the address and shows the matching view. `npm run build:ui` bundles them with esbuild into `public/app.js` (an ES module, with French inside) and one chunk per other language in `public/chunks/`, loaded only when the page shows that language; both are generated and not in git |
| `functions/api/[[path]].ts` | The API router (Cloudflare Pages Functions) |
| `server/*.ts` | The API code, one module per area: access (`access`), Potluck (`potluck`), groups and managing them (`groups`, `manage`), organizer (`organizer`), draw (`draw`), sign-up (`join`), participant space (`me`), wishes (`wishes`). Table and request types are in `server/types.ts` |
| `descaps-common` (dependency) | The group rules (members, managers and owner, couples, parents, families), the same as in Potluck, and Potluck's database schema (`node_modules/descaps-common/schema.sql`). Its i18n runtime (`descaps-common/i18n`: language choice, ICU messages, dates and amounts through `Intl`) is the only one Pigeon uses, on the server and in the page. Its refusals have their own texts in every language, returned with their key as `code`. It is the npm package of the [descaps-common](https://github.com/jocgir/descaps-common) repository, pinned to a version tag in `package.json`; to change it, change that repository, tag a version, then bump the tag here |
| `shared/draw.ts` | The draw rules, with no database (tested in `test/draw.test.ts`). The draw made elsewhere is described at the top of `server/draw.ts` |
| `locales/server/<lang>.json`, `locales/ui/<lang>.json` | The catalogs, one JSON file per language, flat dotted keys, in ICU MessageFormat (`{name}`, `{n, plural, one {# idée} other {# idées}}`, `{drawn, select, yes {…} other {}}`, `<b>…</b>`). `server/` holds the API errors and the draw notes (`server/i18n.ts` gives `t()`); `ui/` holds the page's texts, the budget wording (`shared/budget.ts`) and the regions' names (`src/ui/lang.ts` gives `tx()` and `h()`). French is the source: its keys are the key types, and it fills any gap. The API answers errors as `{ error, code }`: `error` in the person's language, `code` the stable key |
| `shared/api.ts` | The API response types, shared by the server (which produces them) and the UI (which reads them): tsc checks that both agree |
| `migrations/*.sql` | The D1 database tables, one migration per change, in order. They are tracked in the `pigeon_migrations` table, so the database can be shared with another app |
| `scripts/import-json.mjs` | Imports a group made elsewhere (for example extracted from Pikkado): participants, lists, links and pictures. See the top of the file |
| `wrangler.example.toml` | Template of the Cloudflare configuration. Your `wrangler.toml` (with your database id) is not in git |

## Try it locally

No Cloudflare account needed.

```bash
npm install
cp wrangler.example.toml wrangler.toml
npm run db:local
npm run dev
```

Then open http://localhost:8788.

`npm run dev` bundles the UI once at startup. To rebundle it on every change in `src/ui/`, also run `npm run build:ui -- --watch` in another terminal, then reload the page.

## Tests

```bash
npm test
npm run typecheck
```

- `test/draw.test.ts` checks the draw rules: spouses, exclusion groups, reciprocity, last year, personal exclusions.
- `test/i18n.test.ts` checks the languages: `checkCatalogs` (descaps-common) finds nothing missing, extra or invalid in any catalog, every message formats in every language, plurals, and the choice of language (cookie, browser, French).
- `test/budget.test.ts` checks the budget wording in several languages, including the values saved before the code was in English.
- `test/potluck.test.mjs` checks the login with Potluck: a valid, expired or unknown session, a participant with no invitation, a manager of the group; and managing the group from Pigeon, on Potluck's real schema (descaps-common's `schema.sql`).
- `test/declared.test.mjs` checks the draw made elsewhere: a single answer, nobody drawn twice, an answer cleared by the organizer, someone dropping out, a complete draw.
- `test/api.test.mjs` starts the app on a throwaway local database, then uses it the way a browser does: creating the group, invites, wishes and reservations, the draw, messages, adding and removing people after the draw, a new edition, and the protections (JSON only, at most 10 exchanges an hour from one address).
- `npm run typecheck` checks the TypeScript types: the API (`tsconfig.json`), the tests (`test/tsconfig.json`) and the UI (`src/ui/tsconfig.json`).

The tests also run on GitHub for every PR, including those from forks.

## Run it on your own Cloudflare account (free)

Cloudflare's free tier (Pages, Functions and D1) is plenty for family use.

1. Create a free account at https://dash.cloudflare.com, then connect the tool to it; a browser page opens to authorize it:
   ```bash
   npx wrangler login
   ```
2. Copy the configuration template, and change the project name (`name`) if you like; it gives the address `<name>.pages.dev`:
   ```bash
   cp wrangler.example.toml wrangler.toml
   ```
3. Create the database, then copy the `database_id` it prints into `wrangler.toml`:
   ```bash
   npx wrangler d1 create pigeon
   ```
4. Create the tables in the online database (the command only applies the migrations not yet done):
   ```bash
   npm run db:remote
   ```
5. Publish the site. `npm run deploy` bundles the UI, builds `dist/` (a copy of `public/` where `index.html` loads `app.js` and `style.css` with a content hash, `?v=…`, so every update is seen right away), then puts it online. The first time, wrangler creates the project:
   ```bash
   npm run deploy
   ```
6. For an update, redo steps 4 and 5.
7. Custom domain: in the dashboard, **Workers & Pages → (your project) → Custom domains**.

## One login with Potluck (optional)

If your family also uses [Potluck](https://github.com/jocgir/potluck), the two apps share accounts and groups. Once logged in, Pigeon opens on “My groups”: each group with its exchanges. A group's managers create an exchange by ticking the members who take part. The group's couples never draw each other, and families can be kept apart too. There is no link to send: everyone sees their exchanges by logging in.

The group is managed in Pigeon just as in Potluck (“Manage the group”): its members, their role, couples, responsible parents, families and its name. A group can also be created from “My groups”. The rules are Potluck's, in the shared code ([descaps-common](https://github.com/jocgir/descaps-common)): a group has an owner (who created it) and managers; at least one manager always remains; a member who took part in an exchange or brought a dish becomes inactive instead of being erased. A group created in Pigeon has no meal: in Potluck, its managers create the first one when they open it.

- `wrangler.toml` binds Potluck's database (`PL`). Pigeon reads its sessions and accounts there, and reads and changes the groups (with the shared rules) and the members' last login. `POTLUCK_URL` says where to log in.
- Potluck must set `COOKIE_DOMAIN`: its session cookie then covers the whole domain, and both apps must be on that domain.
- An exchange is linked to a Potluck group by `groups.pl_group`, and each participant to a member by `people.member_id` (`migrations/0003_potluck_members.sql`).
- On arrival, the page checks once, without showing anything, whether the person is already logged in to Potluck. If not, the “Log in” button goes through Potluck's login page, which brings them back to Pigeon.
- Without Potluck, remove the `PL` block and `POTLUCK_URL`: Pigeon works with its personal links.

## Protections

- Every write (any method but `GET` and `HEAD`) must be sent as `content-type: application/json`, or the API answers 415 (`request.jsonExpected`): another site's form cannot write without a CORS preflight. Imported pictures travel inside the JSON, as `data:` addresses.
- Creating an exchange with links (`POST /api/exchanges`, or the older `POST /api/groups` with an `organizer`) needs no credential, so one address (`cf-connecting-ip`) creates at most 10 an hour, then gets 429 (`exchange.tooMany`). The counters are in the `pigeon_throttle` table (`migrations/0004_throttle.sql`).

## Addresses from before

The API and the page addresses are in English (`/api/exchanges`, `/api/groups/:id/manage`, `#group=`, `#new=`, `#manage=`). The former French ones still work (`/api/groupes/:id/gestion`, `#groupe=`, `#nouvelle=`, `#gerer=`…), like the links already sent (`#me=`, `#admin=`, `#invite=`, `#join=`, `#g=`) and the data the browser kept (`localStorage` key `pigeon`).

## Contributing

Fork, branch, then open a PR. Before sending it, `npm test` and `npm run typecheck` must pass. Never add real data (names, lists, emails) to the repository, not even in tests: `test/` only uses made-up data. A new text gets a key in every catalog of its side (`locales/server/` or `locales/ui/`), French first; `npm test` says what is missing.

### Adding a language

1. Add it to descaps-common (`LANGS`, `LANG_NAMES`, its locale, and its catalogs there), release a version and bump the tag in `package.json`.
2. Add `locales/server/<lang>.json` and `locales/ui/<lang>.json` (copy `fr.json` and translate the values; keep the `{arguments}`, the plural and select forms and the `<b>` tags), import the server one in `server/i18n.ts` and `test/catalogs.ts`, and add the UI one to `LOADERS` in `src/ui/lang.ts`.
3. `npm test` checks the new catalogs; the language menu lists the language by itself.
