// Types shared by the API modules: the environment, D1 row shapes (schema.sql) and request bodies.
// SQLite has no booleans: flags are INTEGER 0/1. Timestamps are ISO strings.
import type { Opts } from '../shared/api.ts';
export type { Opts };

/** Bindings of the Pages project (wrangler.toml). */
export interface Env {
  DB: D1Database;
  PL?: D1Database;        // la base de Potluck (comptes, sessions, groupes, membres), en lecture seulement
  POTLUCK_URL?: string;   // ex. https://potluck.descaps.ca : où se connecter
  PIGEON_URL?: string;    // ex. https://pigeon.descaps.ca : l'adresse de Pigeon sur ce domaine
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
  links: string;           // JSON : WishLink[]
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
export interface CreateGroupBody {
  name?: unknown;
  organizer?: unknown;
  plays?: unknown;
  people?: unknown;
  date?: unknown;
  budget?: unknown;
  message?: unknown;
  noMutual?: unknown;
  taxes?: unknown;        // budget : 'incluses' ou 'avant'
  taxRegion?: unknown;
  taxRate?: unknown;
}
export interface GroupBody {
  name?: unknown;
  date?: unknown;
  budget?: unknown;
  message?: unknown;
  opts?: unknown;
}
export interface DeleteGroupBody {
  confirm?: unknown;       // le nom de la pige, retapé par l'organisateur
}
export interface PersonBody {
  name?: unknown;
  member?: unknown;        // pige d'un groupe : l'id du membre à ajouter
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
  links?: unknown;         // tableau d'adresses, ou texte avec une adresse par ligne
  url?: unknown;           // un seul lien (anciennes versions de la page)
  image?: unknown;         // adresse https://…, ou null pour l'enlever
  confirm?: unknown;       // le propriétaire a revu l'idée : les liens et l'image ne sont plus « suggérés »
  price?: unknown;
  note?: unknown;
}
export interface IdsBody {
  ids?: unknown;
}
/** « J'ai pigé… » (pige manuelle). */
export interface ReceiverBody {
  receiver?: unknown;
}
export interface MessageBody {
  to?: unknown;
  body?: unknown;
}
export type Body = Record<string, unknown>;
