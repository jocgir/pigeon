# Pigeon: the gift exchange draw

*[Version française : LISEZMOI.md](LISEZMOI.md)*

A Secret Santa organizer with no ads, that needs no account (one link per person), and that also serves descaps.ca's shared accounts, in twelve languages (French, English, Spanish, Portuguese, German, Italian, Chinese, Japanese, Russian, Korean, Hindi, Haitian Creole):
- the language comes from the `lang` cookie (shared with Potluck across descaps.ca), else, for a signed-in person, from the language chosen on their account (`accounts.lang` in Potluck's database, shared by every app), else from the browser's languages, else English (descaps-common's `DEFAULT_LANG`); the language menu at the top switches it, and when signed in also keeps the choice on the account (`PUT /api/lang`), so it follows the person to their other devices; that menu is descaps-common's (`descaps-common/ui`): each language with a small flag, and under a › the regions some are offered in (French of Canada or France, English of Canada, the United States or the United Kingdom, Spanish of Spain or Mexico, Portuguese of Brazil or Portugal), which change the dates, numbers and money but not the texts; the cookie keeps the region, the account only the language;
- one single-use invite link per person, or one sign-up link for the whole group;
- draw rules: spouses, no reciprocity, not the same person as last year, exclusion groups;
- personal exclusions: everyone may name people they would rather not give to, up to half of the other participants and at least 2 (one-way, hidden even from the organizer, who only sees how many there are; locked once the draw is made);
- adding or removing someone after the draw without redoing it (only one person's name changes);
- wish lists: up to 5 links per idea (local bookshops and stores first, if you like), a picture always shown whole, never cropped, a price and details; reserving an idea, hidden from its owner;
- **picking from a list of Pochette**, descaps.ca's gift lists' app: a signed-in participant shows ideas of their own lists, or of a child's they are a responsible parent of. The others see only the ideas picked, always up to date. An idea has one reservation, in every exchange and in Pochette: taken in one place, it is taken everywhere, and nobody is told by whom nor in which group;
- anonymous messages both ways between a person and their secret Santa;
- a clear budget: the organizer says whether the amount includes taxes, and picks their region. Everyone also sees the other amount, as a guide: “$70 before taxes, that is about $80.48 taxes included in Quebec”. The rates are in `shared/budget.ts`;
- successive editions of the same group;
- **couples taking part together** (an exchange of a group): two partners of the group can be one participant, giving one gift and receiving one, with the usual budget (the point is to spend less). They choose it themselves when they get in (their invitation, or « I am … » on the sign-up link, asks first when their partner takes part on their own) or later in their space (« We take part as a couple »); signed in with their account, they land in their space, where it is offered first; the other sees it on their next visit and can take part separately again. The organizer can do it too from the list. Only before the draw, or, for a draw made elsewhere, before either of them declared. Both names (« Fanny and Guy », in every language), both images and a 👫 mark; one shared space for both (whom they drew, one wish list where each idea can say « for Fanny », « for Guy » or both, the same anonymous messages); whoever draws them reads « one gift for the couple, usual budget ». The rules follow the members: the couple never gives to anyone either of them gave to last year, and their personal exclusions are both members';
- **a draw made elsewhere** (Pikkado, a hat…): each person says whom they drew, once. Pigeon checks that nobody is drawn twice and says the draw is complete once everyone has answered; the organizer sees who answered, never who drew whom, and can clear an answer made by mistake. If someone drops out, whoever drew them takes the person they had drawn, so the chain stays complete.

Pigeon is free software ([AGPL-3.0](LICENSE)): you may run it yourself or propose improvements. If you put a modified version online, the license asks you to publish its code.

## Install it on a phone or tablet

Pigeon installs like an app, with its own icon, full screen, without an app store:

- **iPhone, iPad**: open pigeon.descaps.ca in Safari, tap Share (the square with an arrow), then **Add to Home Screen**. Since iOS 16.4, Chrome, Edge and Firefox offer it in their Share menu too.
- **Android**: open it in Chrome, open the ⋮ menu, then **Install app** (or **Add to Home screen**). Chrome may also offer it in a banner.
- **Computer**: Chrome and Edge show an install button in the address bar.

Sign in once inside the installed app. On iPhone and iPad an installed app keeps its own cookies, apart from Safari: being signed in in Safari does not carry over, and each installed app of descaps.ca (Potluck, Pigeon, Popote) asks once. On Android it shares Chrome's. The code arrives by email: iOS offers it above the keyboard, or switch to Mail and back, the app stays on the code step. Without an account, Pigeon remembers your exchanges on the device; on iPhone and iPad the installed app does not see those remembered in Safari, nor can it open a personal link (`#me=…`, `#invite=…`): links received by email open in Safari, where they work as before. Signed in, your groups show up in the installed app too.

When a new version is online, the app says « A new version is ready » with a Reload button: nothing changes under your feet. Offline, it still opens (the last version kept) and says so; the data (groups, lists, messages) need the internet.

How it works: `scripts/pwa.mjs` holds the name, the colours and the logo; `public/icons/` the icons drawn from that logo (`node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons`, with Chrome; committed, so the build does not need it). `npm run build` writes into `dist/` one manifest per language (`manifest.<lang>.webmanifest`, the page picks its own), the offline page and the service worker (`sw.js`), versioned by the content of what it keeps. That worker is descaps-common's (`descaps-common/pwa/build`, `descaps-common/ui/pwa`): it keeps only the app shell (the page, `app.js`, `style.css`, the chunks, the icons, the fonts), never anything under `/api`, never a request other than GET, never a response that could carry the session. `npm run dev` serves `public/`, without a worker: to try it, `npm run build && npx wrangler pages dev dist`.

## Layout

| File | Role |
|---|---|
| `public/index.html` | The page (the frame only; the views are drawn by `app.js`) |
| `public/style.css` | The styles |
| `src/ui/*.ts` | The UI code (TypeScript), one module per view (`home`, `account`, `groups`, `manage`, `admin`, `join`, `me`) and per tool (`dom`, `api`, `lang`, `menu` (the end of the top bar: the account menu or, signed out, the language menu), `budget`, `layout` (the frame: the logo, which opens the other descaps.ca apps, the end of the bar, the footer), `nav`, `sortable`, `wishes`). `main.ts` reads the address and shows the matching view. `npm run build:ui` bundles them with esbuild into `public/app.js` (an ES module, with French, the source, inside) and one chunk per other language in `public/chunks/`, loaded only when the page shows that language; both are generated and not in git |
| `functions/api/[[path]].ts` | The API router (Cloudflare Pages Functions) |
| `server/*.ts` | The API code, one module per area: access (`access`), accounts: descaps-common's sign-in handler under `/api/auth` and « My account » under `/api/account` (`accounts`), the session and membership (`potluck`), groups (`groups`), « Manage the group »: descaps-common's `manageApi` under `/api/groups/:gid/manage`, with Pigeon's hooks, and creating a group (`manage`), organizer (`organizer`), draw (`draw`), sign-up (`join`), participant space (`me`), wishes (`wishes`). Table and request types are in `server/types.ts` |
| `descaps-common` (dependency) | The shared accounts (sign-up and sign-in by password or emailed code, addresses, sessions, membership by confirmed address, account emails), the group rules (members, managers and owner, couples, parents, families), the same as in Potluck, and Potluck's database schema (`node_modules/descaps-common/schema.sql`). Its i18n runtime (`descaps-common/i18n`: language choice, ICU messages, dates and amounts through `Intl`) is the only one Pigeon uses, on the server and in the page. Its refusals have their own texts in every language, returned with their key as `code`. It is the npm package of the [descaps-common](https://github.com/jocgir/descaps-common) repository, pinned to a version tag in `package.json`; to change it, change that repository, tag a version, then bump the tag here |
| `shared/draw.ts` | The draw rules, with no database (tested in `test/draw.test.ts`). The draw made elsewhere is described at the top of `server/draw.ts` |
| `locales/server/<lang>.json`, `locales/ui/<lang>.json` | The catalogs, one JSON file per language, flat dotted keys, in ICU MessageFormat (`{name}`, `{n, plural, one {# idée} other {# idées}}`, `{drawn, select, yes {…} other {}}`, `<b>…</b>`). `server/` holds the API errors and the draw notes (`server/i18n.ts` gives `t()`); `ui/` holds the page's texts, the budget wording (`shared/budget.ts`) and the regions' names (`src/ui/lang.ts` gives `tx()` and `h()`). French is the source (`SOURCE_LANG`): its keys are the key types. A key missing in a language is filled in English, then French. The API answers errors as `{ error, code }`: `error` in the person's language, `code` the stable key |
| `shared/api.ts` | The API response types, shared by the server (which produces them) and the UI (which reads them): tsc checks that both agree |
| `migrations/*.sql` | The D1 database tables, one migration per change, in order. They are tracked in the `pigeon_migrations` table, so the database can be shared with another app |
| `scripts/import-json.mjs` | Imports a group made elsewhere (for example extracted from Pikkado): participants, lists, links and pictures. See the top of the file. A couple registered as one entry becomes one participant with no member; once the exchange is linked to the group, the organizer links it to both members (the participant's ⋯, « Link to a member of the group », then « Take part together with … »), even after it declared |
| `server/joint.ts` | Taking part together: joining two participants into one (members, lists, exclusions, reservations), splitting them, and linking a participant to the members it is |
| `server/gifts.ts` | Picking from Pochette's lists: the only code that reads its tables (`gift_…`, in the same database), and what becomes of the reservations when a draw is made again, someone leaves or the exchange is deleted. When someone asks in Pochette for an idea taken here to be freed, whoever holds it answers in their space. Without those tables, or with those of before Pochette's migration `0002`, Pigeon works as before |
| `server/reservations.ts`, `server/rules.ts` | Reserving and freeing an idea of Pochette. `reservations.ts` is a copy of Pochette's file: change it there first |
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

`npm run dev:gifts` starts Pigeon and [Pochette](https://github.com/jocgir/pochette) (in `../pochette`, or where `POCHETTE_DIR` says, with its `npm install` done) on one shared local database, apart from yours, with made-up people, lists, exchanges and requests to free an idea. `PIGEON_PORT` and `POCHETTE_PORT` change the ports.

## Tests

```bash
npm test
npm run typecheck
npm run lint
```

`npm run lint` checks the code's style and common mistakes with [Biome](https://biomejs.dev) (`biome.json`); `npm run format` fixes what it can.

- `test/draw.test.ts` checks the draw rules: spouses, exclusion groups, reciprocity, last year (also for a couple that joined or split since), personal exclusions.
- `test/joint.test.mjs` checks couples taking part together, on Potluck's real schema: choosing it when getting in (an invitation and the sign-up link, refused without a partner or too late, the invitation left unused then, the partner's invitation opening the couple's space), joining from their space (shared space and list, the union of their exclusions, the names in each language, the old link of the one who joined stops working), taking part separately (whoever asks gets their own participant, with the ideas for them), the organizer joining and splitting (partners only), too late once drawn or declared, the giver seeing both names, last year's draw followed through the members, a draw made elsewhere, and a couple imported as one entry linked to both members.
- `test/i18n.test.ts` checks the languages: `checkCatalogs` (descaps-common) finds nothing missing, extra or invalid in any catalog, every message formats in every language, plurals, and the choice of language (cookie, account, browser, English).
- `test/budget.test.ts` checks the budget wording in several languages, including the values saved before the code was in English.
- `test/accounts.test.mjs` checks the accounts served by Pigeon, on Potluck's real schema (descaps-common's `schema.sql`), with codes shown locally (`DEV=1`): sign-up by code, sign-in by password, no code once a password is set, a reset that never signs in and ends the sessions, adding and confirming an address, membership by confirmed address only, « My account » through descaps-common's handler (401 without a session, its view, an image added and served without a session, shown in the session and the group's members, « Sign out of all my devices »), an old link-only account asked for an address, signing out (on descaps.ca: both cookies, the domain's and the host's, removed with `Max-Age=0`, the session row deleted, and another account signing in right after); and the organizer, participant and invite links working without any account.
- `test/potluck.test.mjs` checks the groups with the shared session: a valid, expired or unknown session, a participant with no invitation, a manager of the group; managing the group from Pigeon through descaps-common's `manageApi` (managers only, a member refused everywhere, a member who took part in an exchange kept inactive, a new name followed into the exchanges), and creating a group refused without a confirmed address, on Potluck's real schema.
- `test/declared.test.mjs` checks the draw made elsewhere: a single answer, nobody drawn twice, an answer cleared by the organizer, someone dropping out, a complete draw.
- `test/api.test.mjs` starts the app on a throwaway local database, then uses it the way a browser does: creating the group, invites, wishes and reservations, the draw, messages, adding and removing people after the draw, a new edition, and the protections (JSON only, at most 10 exchanges an hour from one address).
- `test/gifts.test.mjs` checks picking from Pochette's lists on a real local database, with Pochette itself running when it is in `../pochette`: one idea taken at once from two exchanges and Pochette, every answer to whoever receives the same whether an idea is taken, asked for or not, a request to free an idea answered here or freed in Pochette, and each way a reservation is freed. `test/gifts-migrations.test.mjs` runs both apps' migrations in both orders, and on a database already in use. `test/reservations.test.ts` compares the files copied from Pochette with the originals (skipped when Pochette is not there, as on GitHub).
- `test/pwa.test.mjs` checks the installable app: the icons' sizes, a manifest per language from the build, and the service worker run against a fake network: no `/api` response (with a session cookie, even with cacheable headers, GET or not, a navigation or not) is ever cached or answered by the worker.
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

## Accounts and groups, shared with Potluck (optional)

Anyone signs up on Pigeon itself, in Pigeon's look, with an email address: a 6-digit code is sent to it, and entering it creates the account (the address confirmed); at that step the person may choose a password (at least 12 characters, with a strength hint), or keep signing in by emailed code. Once an account has a password, it signs in with it and no code is sent any more; “Forgot your password?” sends a code that only sets a new one (it never signs in); “Use another address” goes back to the address, still filled in. The form is descaps-common's (`mountSignIn` from `descaps-common/ui/signin`, the same in every app, with its own texts in every language), in Pigeon's classes; a change of language keeps its step. Its server side is descaps-common's `signInApi`, under `/api/auth` (`/start`, `/code`, `/password`, `/reset`, `/reset/finish`, `/signout`); the sign-in paths of before (`/api/account/start`, `/code`, `/signin`, `/signout`, `/reset`, `/reset/finish`) still answer, for a page loaded before a deploy. Locally (`DEV=1`), new passwords are not checked against Have I Been Pwned (`breachCheck: false`), so the dev server and the tests work offline; in production they always are. The account page (`#account`) is descaps-common's « My account » (`mountAccountPage` from `descaps-common/ui/account`, the same page in Potluck, Pigeon and Popote, with its own texts in every language), drawn in Pigeon's frame and classes: addresses (add, confirm by code, make primary, remove), the password (set or change, at least 12 characters, with a strength hint), the language (its menu works like the top bar's), up to 6 images of the person (one default, and « the image used here » for Pigeon) and « Sign out of all my devices »; below it, Pigeon's « Sign out » button. Its server side is descaps-common's `accountApi`, mounted by the router for every `/api/account/…` path that is not one of the older sign-in paths; an image is served without a session at `/api/account/images/:id` (its id is its version: cached for good), and an image added may make the request body up to 70,000 characters (20,000 elsewhere).

Where Pigeon shows a person's round initial (a group's members, managing a group, an exchange of a group's participants and lists), it shows their account's image in Pigeon instead when they have one (descaps-common's `memberImageIds` and `imageUrl`); the account menu of the top bar shows the signed-in person's (`image` in `GET /api/session`). An exchange made with links shows initials only.

The logo opens the other apps of descaps.ca, for everyone, signed in or not (descaps-common's app switcher, `descaps-common/ui/apps`: Pigeon's home first, then the others with their icon and description; Popote's name and address follow the language). Once signed in, the top bar has an account menu (a round button with the account's image, or a silhouette; descaps-common's `accountMenu`, the same in every app): “My account” and “Sign out”. Signing out (`POST /api/auth/signout`, descaps-common's `signOut`) deletes the browser's session rows and removes `pl_session` for the whole domain and for the host: the person is signed out of every app. The accounts are those of every app of descaps.ca ([Potluck](https://github.com/jocgir/potluck), Pigeon, Popote): the code is descaps-common's, the tables are in Potluck's database, and one sign-in is valid in every app.

**No account is needed for an exchange made with links**: the organizer, participant, invitation and sign-up links work exactly as before, signed in or not.

If your family also uses Potluck, the two apps share the groups. Once signed in, Pigeon opens on “My groups”: each group with its exchanges. A group's managers create an exchange by ticking the members who take part. The group's couples never draw each other, and families can be kept apart too. There is no link to send: everyone sees their exchanges by signing in.

The group is managed in Pigeon just as in Potluck (“Manage the group”): its members, their role, couples, responsible parents, sub-groups and its name. A group can also be created from “My groups”. The rules are Potluck's, in the shared code ([descaps-common](https://github.com/jocgir/descaps-common)): a group has an owner (who created it) and managers; at least one manager always remains; a member who took part in an exchange or brought a dish becomes inactive instead of being erased. A group created in Pigeon has no meal: in Potluck, its managers create the first one when they open it.

Since descaps-common 1.7.0, « Manage the group » (`#manage=…`) is descaps-common's screen, the same in Potluck, Pigeon and Popote (`mountGroupManager` from `descaps-common/ui/group`, its own texts in every language), drawn in Pigeon's frame and classes; its server side is descaps-common's `manageApi`, mounted by the router under `/api/groups/:gid/manage` (`GET`, then `POST /name`, `/members`, `/members/:id`, `/members/:id/remove`, `/families`; the older `/api/groupes/:gid/gestion` too). Every change is for the group's managers. What stays Pigeon's own is in its hooks (`server/manage.ts`): a member who took part in an exchange (`people_members`) stays, inactive, when removed; a member's new name follows into the exchanges (`people_members.name`). The older routes (`PUT /api/groups/:gid`, `/members…` with `PATCH` and `DELETE`, `PUT /families`) are gone.

- A person belongs to a group when one of their confirmed addresses is the email of one of its members (signing in never makes anyone a member). An old account made by a member's personal link, with no address, still finds its groups; Pigeon asks it to add an address. Creating a group needs a confirmed address.
- `wrangler.toml` binds Potluck's database (`PL`). Pigeon creates accounts, sessions and codes there with descaps-common's code, reads and changes the groups (with the shared rules) and the members' last visit, and keeps a signed-in person's language on their account (`accounts.lang`). **Pigeon never changes that database's schema**: the identity tables are descaps-common's, and its migrations (`node_modules/descaps-common/migrations/`, e.g. `0002-shared-accounts.sql` for 1.3.0) are applied by Potluck only, before Pigeon is deployed. descaps-common 1.5.0 (« My account », images, peppered passwords) needs its `0003-account-center.sql` on Potluck's database (run from Potluck), then Potluck, Pigeon and Popote deployed one right after the other: until all three run 1.5.0, a password set or upgraded in an app on 1.5.0 is refused by an app still on 1.4.x.
- `ACCOUNTS_SECRET`, a secret, the same in every app of descaps.ca: `npx wrangler pages secret put ACCOUNTS_SECRET`. It keys the codes' hashes and decrypts the descaps-wide Resend key that sends the account emails (saved once with descaps-common's `scripts/account-mail.ts`). Pigeon puts the emails in its own frame.
- `COOKIE_DOMAIN` (`descaps.ca` in `wrangler.toml`): on that domain, the session cookie (`pl_session`) is set for the whole domain, so one sign-in is valid in every app. Elsewhere (`pages.dev`, `localhost`), it is for the host only.
- `POCHETTE_URL` (optional): where Pochette answers, for the « Open in Pochette » link. By default https://pochette.descaps.ca.
- Locally, put `ACCOUNTS_SECRET=anything` and `DEV=1` in `.dev.vars` (not in git), and create Potluck's tables once with `npx wrangler d1 execute PL --local --file node_modules/descaps-common/schema.sql`. Without a saved mail key, no email is sent: the code shows on the page.
- An exchange is linked to a group by `groups.pl_group`, and each participant (one slot of the draw) to one or more members by `people_members` (`migrations/0005_people_members.sql`, which replaced `people.member_id`): one for someone taking part alone, two for a couple taking part together. There is no « couple » flag: the same code for everyone. `edition_members` keeps each participant's members when an edition ends (« next edition »), so « not the same person as last year » follows the people when a couple joins or splits; `wishes.for_member` says whom an idea of a shared list is for.
- Without accounts, remove the `PL` block: Pigeon works with its personal links.

## Deploy

Couples taking part together (`migrations/0005_people_members.sql`) change Pigeon's database: apply the migration (`npm run db:remote`) right before deploying (`npm run deploy`), as the code of before reads `people.member_id`, which it removes. Potluck's database is unchanged.

The move to descaps-common 1.7.0 (« Manage the group ») needs no migration, in Pigeon's database or in Potluck's. descaps-common v1.7.0 must be tagged first; then refresh `package-lock.json` (`npm install`) and deploy (`npm run deploy`). Potluck, Pigeon and Popote can be deployed in any order.

## Protections

- Every write (any method but `GET` and `HEAD`) must be sent as `content-type: application/json`, or the API answers 415 (`request.jsonExpected`): another site's form cannot write without a CORS preflight. Imported pictures travel inside the JSON, as `data:` addresses.
- Creating an exchange with links (`POST /api/exchanges`, or the older `POST /api/groups` with an `organizer`) needs no credential, so one address (`cf-connecting-ip`) creates at most 10 an hour, then gets 429 (`exchange.tooMany`). The counters are in the `pigeon_throttle` table (`migrations/0004_throttle.sql`).

## Addresses from before

The API and the page addresses are in English (`/api/exchanges`, `/api/groups/:id/manage`, `#group=`, `#new=`, `#manage=`). The former French ones still work (`/api/groupes/:id/gestion`, `#groupe=`, `#nouvelle=`, `#gerer=`…), like the links already sent (`#me=`, `#admin=`, `#invite=`, `#join=`, `#g=`) and the data the browser kept (`localStorage` key `pigeon`).

## Automatic deploy

Every merge to `main` is deployed by GitHub Actions (the `deploy` job of `.github/workflows/tests.yml`) once the tests pass. `npm run deploy` still works by hand. The repository needs these Actions secrets: `CLOUDFLARE_API_TOKEN` (permissions: Cloudflare Pages Edit and D1 Read) and `CLOUDFLARE_ACCOUNT_ID`, plus `WRANGLER_TOML`, the content of your `wrangler.toml`: after changing that file, run `gh secret set WRANGLER_TOML < wrangler.toml`.

Migrations stay manual: a merge that brings one is not deployed until it is applied (`npm run db:remote`); then run the failed job again.

## Contributing

Fork, branch, then open a PR. Before sending it, `npm test`, `npm run typecheck` and `npm run lint` must pass. Never add real data (names, lists, emails) to the repository, not even in tests: `test/` only uses made-up data. A new text gets a key in every catalog of its side (`locales/server/` or `locales/ui/`), French first; `npm test` says what is missing.

### Adding a language

1. Add it to descaps-common (`LANGS`, `LANG_NAMES`, its locale, and its catalogs there), release a version and bump the tag in `package.json`.
2. Add `locales/server/<lang>.json` and `locales/ui/<lang>.json` (copy `fr.json` and translate the values; keep the `{arguments}`, the plural and select forms and the `<b>` tags), import the server one in `server/i18n.ts` and `test/catalogs.ts`, and add the UI one to `LOADERS` in `src/ui/lang.ts`.
3. `npm test` checks the new catalogs; the language menu lists the language by itself.
