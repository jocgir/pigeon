// The draw: who gives to whom, under the group's rules. Pure functions (no database), tested in test/draw.test.ts.
import type { Opts } from './api.ts';

/** What the rules need to know about a participant. */
export interface Drawee {
  id: string;
  spouse: string | null;
  excl: string | null;
  families?: string[];  // pige d'un groupe : ses familles de Potluck qui comptent pour la pige
}
/** giver id → receiver id */
export type DrawMap = Record<string, string>;
/** Personal exclusions, as « giver|receiver » keys. */
export type AvoidSet = Set<string>;

/** Personal exclusions: up to half of the other participants (rounded up), at least 2. */
export const maxAvoid = (activeCount: number): number => Math.max(2, Math.ceil((activeCount - 1) / 2));

/** The rules that do not depend on the rest of the draw. */
export function baseAllowed(byId: Record<string, Drawee>, opts: Opts, lastYear: DrawMap | null, avoid: AvoidSet | null, a: string, b: string): boolean {
  if (a === b) return false;
  const A = byId[a], B = byId[b];
  if (opts.noSpouse !== false && (A.spouse === b || B.spouse === a)) return false;
  if (A.excl && B.excl && A.excl.toLowerCase() === B.excl.toLowerCase()) return false;
  if (A.families?.length && B.families?.some(f => A.families!.includes(f))) return false;
  if (opts.noRepeat && lastYear && lastYear[a] === b) return false;
  if (opts.selfExcl !== false && avoid && avoid.has(a + '|' + b)) return false;
  return true;
}
/** baseAllowed, plus no reciprocity with the pairs already in `map`. */
export function allowedPair(byId: Record<string, Drawee>, opts: Opts, lastYear: DrawMap | null, avoid: AvoidSet | null, map: DrawMap, a: string, b: string): boolean {
  if (!baseAllowed(byId, opts, lastYear, avoid, a, b)) return false;
  if (opts.noMutual && map[b] === a) return false;
  return true;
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
export function solveDraw(people: Drawee[], opts: Opts, lastYear: DrawMap | null, avoid: AvoidSet | null): DrawMap | null {
  const ids = people.map(p => p.id);
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const allowed = (a: string, b: string) => baseAllowed(byId, opts, lastYear, avoid, a, b);
  const n = ids.length;
  if (n < 2) return null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const givers = shuffle([...ids]);
    // les plus contraints d'abord
    givers.sort((a, b) => ids.filter(x => allowed(a, x)).length - ids.filter(x => allowed(b, x)).length);
    const res: DrawMap = {}, used = new Set<string>();
    let steps = 0;
    const bt = (i: number): boolean => {
      if (++steps > 20000) return false;
      if (i === n) return true;
      const g = givers[i];
      for (const r of shuffle(ids.filter(x => !used.has(x) && allowed(g, x)))) {
        if (opts.noMutual && n > 2 && res[r] === g) continue;
        res[g] = r; used.add(r);
        if (bt(i + 1)) return true;
        delete res[g]; used.delete(r);
      }
      return false;
    };
    if (bt(0)) return res;
  }
  return null;
}
