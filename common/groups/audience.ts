// Copy of descaps-common (groups/). Do not edit here: change descaps-common, then copy again.
// Who is invited to a meal, and who was at a past one. Pure rules, shared by Potluck and every app that changes its groups.
// The stored format (events.audience) is unchanged: JSON of Audience, or NULL for the whole group.
import { message, DEFAULT_LANG, type Lang } from './messages.ts';

/** A meal's guest list: the whole group (`all`) or some families, plus or minus named people. */
export interface Audience {
  all: boolean;
  families: string[];
  add: string[];
  remove: string[];
}

/** The columns of an `events` row these rules need. */
export interface EventLike {
  audience: string | null;
  date?: string | null;
}

/** The columns of a `members` row these rules need. SQLite booleans are 0/1. */
export interface MemberLike {
  id: string;
  active: number | boolean;
  in_memory: number | boolean;
}

/** member id → ids of the families they belong to. */
export type FamilyMap = Record<string, string[]>;

export interface FamilyName {
  id: string;
  name: string;
}

/** Reads events.audience. NULL, empty or invalid JSON all mean the whole group. */
export function parseAud(s: string | null | undefined): Audience | null {
  try {
    return s ? (JSON.parse(s) as Audience) : null;
  } catch {
    return null;
  }
}

/**
 * Cleans an audience sent by the browser before it is stored: unique string ids, at most 300 per list.
 * Returns null for the whole group, or `'empty'` when no family or person is chosen (the caller rejects it).
 */
export function normalizeAudience(a: unknown): Audience | null | 'empty' {
  if (!a || typeof a !== 'object') return null;
  const o = a as Record<string, unknown>;
  const ids = (x: unknown) => [...new Set((Array.isArray(x) ? x : []).map(String))].slice(0, 300);
  const r: Audience = { all: !!o.all, families: ids(o.families), add: ids(o.add), remove: ids(o.remove) };
  if (r.all && !r.remove.length) return null;
  if (!r.all && !r.families.length && !r.add.length) return 'empty';
  return r;
}

/** A fixed list of people, as past meals store it once frozen or edited. */
export const fixedList = (ids: string[]): Audience => ({ all: false, families: [], add: ids, remove: [] });

/** Today as YYYY-MM-DD (UTC), the format of events.date. */
export const today = () => new Date().toISOString().slice(0, 10);

/** A meal is past from the day after its date. A meal without a date is never past. */
export const isPast = (ev: EventLike, on: string = today()) => !!ev.date && ev.date < on;

/** On the guest list: by the whole group, by family or by name, and not removed by name. */
export function isInvited(ev: EventLike, memberId: string, familiesOf: FamilyMap): boolean {
  const a = parseAud(ev.audience);
  if (!a) return true;
  if (a.remove.includes(memberId)) return false;
  return a.all || a.add.includes(memberId) || (familiesOf[memberId] || []).some(f => a.families.includes(f));
}

/** Guest of an upcoming meal. A former member (not "in memory") can only be added by name. */
export function isGuest(ev: EventLike, p: MemberLike, familiesOf: FamilyMap): boolean {
  if (p.active) return isInvited(ev, p.id, familiesOf);
  const a = parseAud(ev.audience);
  return !p.in_memory && !!a && a.add.includes(p.id);
}

/** On a past meal's list: by name (even a former or in-memory member), or as an active member by family. */
export function inPastList(ev: EventLike, p: MemberLike, familiesOf: FamilyMap): boolean {
  const a = parseAud(ev.audience);
  if (a && a.add.includes(p.id)) return true;
  return !!p.active && !p.in_memory && isInvited(ev, p.id, familiesOf);
}

/** A past meal whose list still depends on today's families or group, and must be frozen before they change. */
export function dependsOnFamilies(ev: EventLike): boolean {
  const a = parseAud(ev.audience);
  return !a || a.all || a.families.length > 0;
}

const people = (n: number, lang: Lang) => message(n > 1 ? 'audience.people.other' : 'audience.people.one', { n }, lang);

/**
 * A short label for a guest list: "Gagnon family", "Tremblay family + 2 people", "3 people"; null = the whole group.
 * UI text, in the person's language (French by default).
 */
export function audienceText(a: Audience | null, families: FamilyName[], lang: Lang = DEFAULT_LANG): string | null {
  if (!a) return null;
  if (!a.all && !a.families.length) return people(a.add.length, lang);
  const names = a.all ? [message('audience.wholeGroup', {}, lang)] : a.families.map(id => families.find(f => f.id === id)?.name).filter(Boolean);
  const plus = a.add.length, minus = a.remove.length;
  return (names.join(message('audience.and', {}, lang)) || message('audience.somePeople', {}, lang))
    + (plus ? ` + ${people(plus, lang)}` : '') + (minus ? message('audience.except', { n: minus }, lang) : '');
}
