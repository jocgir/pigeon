// What the API sends to the browser: one set of types for both sides. The server's handlers are typed with
// these responses (server/), and the UI reads them (src/ui/). Request bodies are in server/types.ts.

/** Draw rules of a group (groups.opts, JSON). A missing key takes the default shown. */
import type { BudgetRule } from './budget.ts';
/** The group's settings. The budget's (taxes, taxRate, taxRegion) are in shared/budget.ts. */
export interface Opts extends BudgetRule {
  noSpouse?: boolean;   // true : les conjoints ne se pigent pas
  noMutual?: boolean;   // false : pas de réciprocité
  noRepeat?: boolean;   // true : pas la même personne que l'an dernier
  hideLists?: boolean;  // false : chacun ne voit que la liste de sa personne pigée
  openJoin?: boolean;   // true : lien d'inscription ouvert
  selfExcl?: boolean;   // true : exclusions personnelles permises
  manualDraw?: boolean; // false : la pige a été faite ailleurs (ex. Pikkado) ; chacun indique qui il a pigé
  families?: string[];  // pige d'un groupe : les familles de Potluck dont les membres ne se pigent pas entre eux
  reserveFrom?: string | null; // AAAA-MM-JJ : avant cette date, on ne réserve que dans la liste de sa personne pigée
}
/** A group as every participant sees it. */
export interface PublicGroup {
  id: string;
  name: string;
  date: string | null;
  budget: string | null;
  message: string | null;
  edition: number;
  drawn: boolean;
  opts: Opts;
  potluck: boolean;      // pige d'un groupe : on y entre en se connectant, sans lien
}
/** A link of a wish. suggested: found by someone else (an import), not yet confirmed by the list's owner. */
export interface WishLink {
  url: string;
  suggested?: boolean;
}
export const MAX_LINKS = 5;
/** A wish. `reserved` is only there for someone else's list: never for its owner. */
export interface Wish {
  id: string;
  title: string;
  links: WishLink[];      // dans l'ordre : les commerces locaux d'abord
  image: string | null;   // https://… ou une petite image importée (data:image/…)
  imageSuggested?: boolean;
  price: string | null;
  note: string | null;
  reserved?: 'me' | 'other' | null;
}
export interface Message {
  from_giver: number;
  body: string;
  at: string;
}

// ---------- responses ----------
export interface Ok {
  ok: true;
}
export interface ErrorResponse {
  error: string;
}
export interface CreateGroupResponse {
  admin: string;
  me: string;
  id: string;
  name: string;
}
export interface AdminPerson {
  id: string;
  name: string;
  spouse: string | null;
  excl: string | null;
  active: boolean;
  is_admin: boolean;
  invite: string | null;
  joined: string | null;
  seen: string | null;
  wishes: number;
  token?: string;       // seulement celui de l'organisateur
  declared?: boolean;   // pige manuelle : a indiqué sa personne pigée (jamais laquelle)
  partner?: string | null;  // pige d'un groupe : le conjoint, tel que dans Potluck (son nom)
  families?: string[];      // pige d'un groupe : ses familles, telles que dans Potluck (leurs ids)
}
export interface AdminView {
  group: PublicGroup & { join_code: string; avoidCount: number; declared: number };
  people: AdminPerson[];
  note?: string | null; // après un ajout ou un retrait pendant la pige
  candidates?: { id: string; name: string }[]; // pige d'un groupe : les membres qui n'y sont pas encore
  families?: { id: string; name: string }[];   // pige d'un groupe : les familles du groupe, dans Potluck
}
export interface TokenResponse {
  token: string;
}
export interface JoinInfo {
  name: string;
  date: string | null;
  budget: string | null;
  rule: BudgetRule;       // taxes incluses ou non, et le taux de la région
  drawn: boolean;
  unclaimed: { id: string; name: string }[];
}
export interface MeView {
  me: { id: string; name: string; is_admin: boolean; active: boolean; changed: boolean; avoid: string[]; maxAvoid: number };
  group: PublicGroup & { count: number; declared: number };
  people: { id: string; name: string; joined: boolean }[];
  mine: Wish[];
  recipient: { id: string; name: string | undefined } | null;
  lists: { id: string; name: string; wishes: Wish[] }[];
  toRecipient: Message[];
  fromSanta: Message[];
  hasSanta: boolean;
}
export interface AvoidResponse {
  ok: true;
  avoid: string[];
}

/** GET /api/session : who is logged in with their Potluck account, and their exchanges.
 *  The tokens are the same as the personal and organizer links: the page keeps them like a link it opened. */
export interface SessionExchange {
  id: string;
  name: string;
  date: string | null;
  me?: string;      // jeton personnel (participant)
  admin?: string;   // jeton d'organisateur (gestionnaire du groupe Potluck, ou organisateur de l'échange)
}
export interface SessionView {
  enabled: boolean;         // false : ce Pigeon n'est pas relié à Potluck
  login: string | null;     // où se connecter (Potluck)
  site: string | null;      // l'adresse de Pigeon où la connexion de Potluck vaut
  email: string | null;     // null : personne n'est connecté
  exchanges: SessionExchange[];
  groups: MyGroup[];        // mes groupes Potluck et leurs piges
}

// ---------- Groupes de Potluck ----------
/** A pige of a Potluck group, as one of its members sees it. me / admin: tokens, when they take part / manage it. */
export interface GroupPige {
  id: string;
  name: string;
  date: string | null;
  budget: string | null;
  edition: number;
  me?: string;
  admin?: string;
}
/** One of my Potluck groups, with its piges. admin: I manage the group (I can create and delete its piges). */
export interface MyGroup {
  id: string;
  name: string;
  admin: boolean;
  piges: GroupPige[];
}
/** A member of a Potluck group, for choosing who takes part in a pige. */
export interface GroupMember {
  id: string;
  name: string;
  partner: string | null;   // id du conjoint
  families: string[];       // ids des familles
  child: boolean;           // a un parent responsable (ne se connecte pas lui-même)
  account: boolean;         // peut se connecter (courriel ou lien personnel)
  lastSeen?: string | null; // dernière connexion, à Pigeon ou à Potluck (gestionnaires seulement)
}
export interface GroupView {
  id: string;
  name: string;
  admin: boolean;
  me: string;               // mon id de membre
  members: GroupMember[];
  families: { id: string; name: string }[];
  piges: GroupPige[];
}
