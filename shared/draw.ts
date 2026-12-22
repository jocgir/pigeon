// The draw: who gives to whom, under the group's rules. Pure functions (no database), tested in test/draw.test.ts.
import type { Opts } from './api.ts';

/** What the rules need to know about a participant. */
export interface Drawee {
  id: string;
  spouse: string | null;
  excl: string | null;
  families?: string[]; // exchange of a group: their Potluck families that count for the draw
}
/** giver id → receiver id */
export type DrawMap = Record<string, string>;
/** Pairs of participants, as « giver|receiver » keys: personal exclusions, or who gave to whom last year. */
export type PairSet = Set<string>;

/** Personal exclusions: up to half of the other participants (rounded up), at least 2. */
export const maxAvoid = (activeCount: number): number => Math.max(2, Math.ceil((activeCount - 1) / 2));

/** The rules that do not depend on the rest of the draw. */
export function baseAllowed(
  byId: Record<string, Drawee>,
  opts: Opts,
  lastYear: PairSet | null,
  avoid: PairSet | null,
  a: string,
  b: string,
): boolean {
  if (a === b) return false;
  const A = byId[a],
    B = byId[b];
  if (opts.noSpouse !== false && (A.spouse === b || B.spouse === a)) return false;
  if (A.excl && B.excl && A.excl.toLowerCase() === B.excl.toLowerCase()) return false;
  if (A.families?.length && B.families?.some(f => A.families!.includes(f))) return false;
  if (opts.noRepeat && lastYear && lastYear.has(a + '|' + b)) return false;
  if (opts.selfExcl !== false && avoid && avoid.has(a + '|' + b)) return false;
  return true;
}
/** baseAllowed, plus no reciprocity with the pairs already in `map`. */
export function allowedPair(
  byId: Record<string, Drawee>,
  opts: Opts,
  lastYear: PairSet | null,
  avoid: PairSet | null,
  map: DrawMap,
  a: string,
  b: string,
): boolean {
  if (!baseAllowed(byId, opts, lastYear, avoid, a, b)) return false;
  if (opts.noMutual && map[b] === a) return false;
  return true;
}
/**
 * Last year's draw, as pairs of this year's participants. A participant (a slot) may have several members (a couple
 * taking part together), and a couple may have joined or split since: a slot is known by its own id and by its
 * members' ids, so this year's slot gave to last year's receiver when they share an id. A joint participant thus never
 * gives to anyone either member gave to, and nobody gives again to someone they gave to as part of a couple.
 *   last: last year's draw, by slot ids · then: last year's slots' members · now: this year's slots and their members
 */
export function pastPairs(last: DrawMap, then: Record<string, string[]>, now: { id: string; members: string[] }[]): PairSet {
  const slotOf = new Map<string, string>();
  for (const s of now) {
    slotOf.set(s.id, s.id);
    for (const m of s.members) slotOf.set(m, s.id);
  }
  const today = (id: string): string[] => [...new Set([id, ...(then[id] || [])].map(k => slotOf.get(k)).filter((x): x is string => !!x))];
  const pairs: PairSet = new Set();
  for (const [a, b] of Object.entries(last)) for (const x of today(a)) for (const y of today(b)) if (x !== y) pairs.add(x + '|' + y);
  return pairs;
}
/** Shuffles in place, with a cryptographic random source. */
export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** A draw that follows every rule, or null if there is none (or none was found quickly). */
export function solveDraw(people: Drawee[], opts: Opts, lastYear: PairSet | null, avoid: PairSet | null): DrawMap | null {
  const ids = people.map(p => p.id);
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const allowed = (a: string, b: string) => baseAllowed(byId, opts, lastYear, avoid, a, b);
  const n = ids.length;
  if (n < 2) return null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const givers = shuffle([...ids]);
    // the most constrained first
    givers.sort((a, b) => ids.filter(x => allowed(a, x)).length - ids.filter(x => allowed(b, x)).length);
    const res: DrawMap = {},
      used = new Set<string>();
    let steps = 0;
    const bt = (i: number): boolean => {
      if (++steps > 20000) return false;
      if (i === n) return true;
      const g = givers[i];
      for (const r of shuffle(ids.filter(x => !used.has(x) && allowed(g, x)))) {
        if (opts.noMutual && n > 2 && res[r] === g) continue;
        res[g] = r;
        used.add(r);
        if (bt(i + 1)) return true;
        delete res[g];
        used.delete(r);
      }
      return false;
    };
    if (bt(0)) return res;
  }
  return null;
}
