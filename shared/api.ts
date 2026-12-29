// What the API sends to the browser: one set of types for both sides. The server's handlers are typed with
// these responses (server/), and the UI reads them (src/ui/). Request bodies are in server/types.ts.

/** Draw rules of a group (groups.opts, JSON). A missing key takes the default shown. */
import type { BudgetRule } from './budget.ts';
import type { Lang } from 'descaps-common/i18n';
/** The group's settings. The budget's (taxes, taxRate, taxRegion) are in shared/budget.ts. */
export interface Opts extends BudgetRule {
  noSpouse?: boolean; // true: spouses do not draw each other
  noMutual?: boolean; // false: no reciprocity
  noRepeat?: boolean; // true: not the same person as last year
  hideLists?: boolean; // false: each person only sees the list of the person they drew
  openJoin?: boolean; // true: the sign-up link is open
  selfExcl?: boolean; // true: personal exclusions allowed
  manualDraw?: boolean; // false: the draw was made elsewhere (e.g. Pikkado); each person declares whom they drew
  families?: string[]; // exchange of a group: the Potluck families whose members do not draw each other
  reserveFrom?: string | null; // YYYY-MM-DD: before that date, one reserves only in the list of the person one drew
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
  potluck: boolean; // exchange of a group: people get in by logging in, without a link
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
  links: WishLink[]; // in order: local shops first
  image: string | null; // https://… or a small imported picture (data:image/…)
  imageSuggested?: boolean;
  price: string | null;
  note: string | null;
  reserved?: 'me' | 'other' | null;
  for?: string; // a shared list (a couple taking part together): the member the idea is for; absent: both
  gift?: true; // an idea of Pochette (server/gifts.ts): changed there. `reserved` is absent for whoever must not know
}
/** « Pick from my list »: the ideas of my lists in Pochette I can show for a participant. */
export interface PickIdea {
  id: string;
  title: string;
  price: string | null;
  image: string | null;
  picked: boolean;
  also: string[]; // the other exchanges it is shown in, by name: mine, or my child's
  taken?: 'exchange' | 'other' | null; // only for the parents of a child, unless they keep the surprise
}
export interface GiftPicker {
  lists: { id: string; name: string; own: boolean; ideas: PickIdea[] }[]; // own: I receive these gifts
}
/** An idea I had taken in this exchange that is free again, or no longer in its list (removed). */
export interface GiftNotice {
  id: string;
  title: string;
  removed: boolean;
  again: boolean; // it still exists: « I am giving it anyway »
}
/** Pochette in a participant's space. */
export interface GiftsView {
  pochette: string; // its address
  signedIn: boolean; // signed in as this participant: they can pick
  children: { id: string; name: string; wishes: Wish[] }[]; // my children in this exchange, whose lists I can fill
  held: { id: string; title: string }[]; // taken by me here, and no longer shown in the exchange
  asked: { id: string; title: string; next: string }[]; // taken by me here, and I am asked to free it; from `next`, it may be freed without my answer
  notices: GiftNotice[];
}
/** A member of the Potluck group in a participant. A couple taking part together is one participant with two. */
export interface Member {
  id: string;
  name: string;
  image: string | null; // the image of their account in Pigeon (« My account »), if any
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
/** An error: the message in the request's language, and its key (locales/server/, or descaps-common for the group rules). */
export interface ErrorResponse {
  error: string;
  code?: string;
}
export interface CreateExchangeResponse {
  admin: string;
  me: string;
  id: string;
  name: string;
}
export interface AdminPerson {
  id: string;
  name: string; // a couple taking part together: both names (« Fanny et Guy »)
  members: Member[]; // exchange of a group: the members it is (none: not linked yet; two: a couple)
  spouse: string | null;
  excl: string | null;
  active: boolean;
  is_admin: boolean;
  invite: string | null;
  joined: string | null;
  seen: string | null;
  wishes: number;
  image: string | null; // exchange of a group: the image of their account in Pigeon (« My account »), if any
  token?: string; // only the organizer's
  declared?: boolean; // draw made elsewhere: declared whom they drew (never whom)
  partner?: string | null; // exchange of a group: the partner, as in Potluck (their name), when not taking part together
  together?: { member: string; name: string }; // exchange of a group: the partner this participant can take part with
  families?: string[]; // exchange of a group: their families, as in Potluck (their ids)
}
export interface AdminView {
  group: PublicGroup & { join_code: string; avoidCount: number; declared: number };
  people: AdminPerson[];
  note?: string | null; // after someone is added or removed once drawn, in the request's language
  candidates?: { id: string; name: string }[]; // exchange of a group: the members not in it yet
  families?: { id: string; name: string }[]; // exchange of a group: the group's families, in Potluck
}
export interface TokenResponse {
  token: string;
}
export interface JoinInfo {
  name: string;
  date: string | null;
  budget: string | null;
  rule: BudgetRule; // taxes included or not, and the region's rate
  drawn: boolean;
  unclaimed: { id: string; name: string; partner: string | null }[]; // partner: « We take part as a couple » is offered with them
}
/** An invitation before it is opened: whose it is, and the partner they may take part with as a couple. */
export interface ClaimInfo {
  exchange: string;
  name: string;
  partner: string | null;
}
/** A participant as the others see them: a couple taking part together has two members, both names and images. */
export interface MePerson {
  id: string;
  name: string;
  members: Member[];
}
export interface MeView {
  me: MePerson & {
    is_admin: boolean;
    active: boolean;
    changed: boolean;
    avoid: string[];
    maxAvoid: number;
    partner: string | null; // « We take part as a couple »: the partner who takes part on their own, by name
    canSplit: boolean;
  }; // taking part together, and still allowed to take part separately
  group: PublicGroup & { count: number; declared: number };
  people: (MePerson & { joined: boolean })[];
  mine: Wish[];
  recipient: MePerson | null;
  lists: (MePerson & { image: string | null; wishes: Wish[] })[]; // image: their account's, if any
  toRecipient: Message[];
  fromSanta: Message[];
  hasSanta: boolean;
  gifts?: GiftsView; // absent: Pochette is not installed in this database
}
export interface AvoidResponse {
  ok: true;
  avoid: string[];
}

/** GET /api/session : who is signed in with their descaps.ca account, and their exchanges.
 *  The tokens are the same as the personal and organizer links: the page keeps them like a link it opened. */
export interface SessionExchange {
  id: string;
  name: string;
  date: string | null;
  me?: string; // personal token (participant)
  admin?: string; // organizer token (manager of the Potluck group, or organizer of the exchange)
}
export interface SessionView {
  enabled: boolean; // false: this Pigeon has no accounts (no PL database or no ACCOUNTS_SECRET): links only
  signedIn: boolean; // someone is signed in (an old link-only account has no email)
  email: string | null; // the account's primary address (null: nobody signed in, or an old account without one)
  image: string | null; // the image the account shows in Pigeon (« My account »), as an address, or null
  needsEmail: boolean; // an old account made by a personal link: ask the person to add an address
  lang: Lang | null; // the language chosen on the account (null: none, or nobody signed in)
  exchanges: SessionExchange[];
  groups: MyGroup[]; // my Potluck groups and their exchanges
}

// ---------- Potluck groups ----------
/** An exchange of a Potluck group, as one of its members sees it. me / admin: tokens, when they take part / manage it. */
export interface GroupExchange {
  id: string;
  name: string;
  date: string | null;
  budget: string | null;
  edition: number;
  me?: string;
  admin?: string;
}
/** One of my Potluck groups, with its exchanges. admin: I manage the group (I can create and delete its exchanges). */
export interface MyGroup {
  id: string;
  name: string;
  admin: boolean;
  exchanges: GroupExchange[];
}
/** A member of a Potluck group, for choosing who takes part in an exchange. */
export interface GroupMember {
  id: string;
  name: string;
  partner: string | null; // the partner's id
  families: string[]; // the families' ids
  child: boolean; // has a responsible parent (does not log in themselves)
  account: boolean; // can log in (email or personal link)
  image: string | null; // the image of their account in Pigeon (« My account »), if any
  lastSeen?: string | null; // last login, to Pigeon or Potluck (managers only)
}
export interface GroupView {
  id: string;
  name: string;
  admin: boolean;
  me: string; // my member id
  members: GroupMember[];
  families: { id: string; name: string }[];
  exchanges: GroupExchange[];
}
