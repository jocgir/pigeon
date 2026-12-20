// Types shared by the API modules: the environment, D1 row shapes (schema.sql) and request bodies.
// SQLite has no booleans: flags are INTEGER 0/1. Timestamps are ISO strings.
import type { Opts } from '../shared/api.ts';
export type { Opts };

/** Bindings of the Pages project (wrangler.toml). */
export interface Env {
  DB: D1Database;
  PL?: D1Database;          // the shared database, Potluck's (accounts, sessions, groups, members)
  ACCOUNTS_SECRET?: string; // secret, the same in every app of descaps.ca: codes' hashes, the account mail key
  COOKIE_DOMAIN?: string;   // e.g. descaps.ca: the session cookie is set for the whole domain when the request is on it
  DEV?: string;             // '1' locally: without a mail key, emails are only logged and the page shows the code
}

// ---------- D1 rows (one interface per table) ----------
export interface GroupRow {
  id: string;
  admin: string;
  join_code: string;
  name: string;
  date: string | null;
  budget: string | null;
  message: string | null;
  opts: string;
  edition: number;
  drawn: number;
  created: string;
  pl_group: string | null;
}
export interface PersonRow {
  id: string;
  group_id: string;
  name: string;
  invite: string | null;
  token: string | null;
  spouse: string | null;
  excl: string | null;
  active: number;
  is_admin: number;
  joined: string | null;
  seen: string | null;
  changed: string | null;
  pos: number;
  member_id: string | null;
}
export interface WishRow {
  id: string;
  person: string;
  title: string;
  links: string;           // JSON: WishLink[]
  image: string | null;
  image_suggested: number;
  price: string | null;
  note: string | null;
  pos: number;
  reserved_by: string | null;
  created: string;
}
export interface MessageRow {
  id: string;
  group_id: string;
  edition: number;
  giver: string;
  receiver: string;
  from_giver: number;
  body: string;
  at: string;
}

/** A participant with their group, from their personal token. */
export interface MeCtx {
  p: PersonRow;
  g: GroupRow;
}

// ---------- request bodies (untrusted JSON: every field may be missing or of another type) ----------
/** A new exchange, organized with links (POST /api/exchanges). */
export interface CreateExchangeBody {
  name?: unknown;
  organizer?: unknown;
  plays?: unknown;
  people?: unknown;
  date?: unknown;
  budget?: unknown;
  message?: unknown;
  noMutual?: unknown;
  taxes?: unknown;        // budget: 'included' or 'before' (the old 'incluses' and 'avant' still work)
  taxRegion?: unknown;
  taxRate?: unknown;
}
export interface ExchangeBody {
  name?: unknown;
  date?: unknown;
  budget?: unknown;
  message?: unknown;
  opts?: unknown;
}
export interface DeleteExchangeBody {
  confirm?: unknown;       // the exchange's name, typed again by the organizer
}
export interface PersonBody {
  name?: unknown;
  member?: unknown;        // exchange of a group: the id of the member to add
  spouse?: unknown;
  excl?: unknown;
  active?: unknown;
}
export interface ClaimBody {
  invite?: unknown;
}
export interface JoinBody {
  claim?: unknown;
  name?: unknown;
}
export interface WishBody {
  title?: unknown;
  links?: unknown;         // an array of addresses, or text with one address per line
  url?: unknown;           // a single link (older versions of the page)
  image?: unknown;         // an https://… address, or null to remove it
  confirm?: unknown;       // the owner checked the idea: its links and picture are no longer « suggested »
  price?: unknown;
  note?: unknown;
}
export interface IdsBody {
  ids?: unknown;
}
/** « I drew… » (a draw made elsewhere). */
export interface ReceiverBody {
  receiver?: unknown;
}
export interface MessageBody {
  to?: unknown;
  body?: unknown;
}
export type Body = Record<string, unknown>;
