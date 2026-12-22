// The draw rules, without a database: node --test test/draw.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveDraw, maxAvoid, pastPairs, type Drawee, type DrawMap } from '../shared/draw.ts';

const people = (n: number): Drawee[] => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, spouse: null, excl: null }));
/** Each person gives once and receives once, never to themselves. */
function assertValid(map: DrawMap | null, ps: Drawee[]): DrawMap {
  assert.ok(map, 'a draw was found');
  assert.deepEqual(Object.keys(map).sort(), ps.map(p => p.id).sort());
  assert.deepEqual(Object.values(map).sort(), ps.map(p => p.id).sort());
  for (const [a, b] of Object.entries(map)) assert.notEqual(a, b);
  return map;
}
const many = (fn: () => void) => {
  for (let i = 0; i < 50; i++) fn();
};

test('everyone gives and receives once', () =>
  many(() => {
    const ps = people(7);
    assertValid(solveDraw(ps, {}, null, null), ps);
  }));

test('spouses never draw each other, unless the rule is off', () => {
  const ps = people(4);
  ps[0].spouse = 'p1';
  ps[1].spouse = 'p0';
  many(() => {
    const m = assertValid(solveDraw(ps, {}, null, null), ps);
    assert.notEqual(m.p0, 'p1');
    assert.notEqual(m.p1, 'p0');
  });
  let seen = false;
  for (let i = 0; i < 200 && !seen; i++) seen = solveDraw(ps, { noSpouse: false }, null, null)?.p0 === 'p1';
  assert.ok(seen, 'with noSpouse: false, spouses may draw each other');
});

test('people in the same exclusion group, case aside, never draw each other', () => {
  const ps = people(6);
  ps[0].excl = 'Enfants';
  ps[1].excl = 'enfants';
  ps[2].excl = 'ENFANTS';
  many(() => {
    const m = assertValid(solveDraw(ps, {}, null, null), ps);
    for (const a of ['p0', 'p1', 'p2']) assert.ok(!['p0', 'p1', 'p2'].includes(m[a]));
  });
});

test('no reciprocity when asked', () =>
  many(() => {
    const ps = people(5);
    const m = assertValid(solveDraw(ps, { noMutual: true }, null, null), ps);
    for (const [a, b] of Object.entries(m)) assert.notEqual(m[b], a);
  }));

test('not the same person as last year when asked', () =>
  many(() => {
    const ps = people(5);
    const last: DrawMap = { p0: 'p1', p1: 'p2', p2: 'p3', p3: 'p4', p4: 'p0' };
    const m = assertValid(
      solveDraw(
        ps,
        { noRepeat: true },
        pastPairs(
          last,
          {},
          ps.map(p => ({ id: p.id, members: [] })),
        ),
        null,
      ),
      ps,
    );
    for (const a of Object.keys(m)) assert.notEqual(m[a], last[a]);
  }));

// A couple taking part together is one participant (a slot) with two members. Last year they were two slots, or
// one: « not the same person as last year » follows the members either way.
test('no repeat on a joint participant: never anyone either member gave to, and nobody gives again to someone they gave to as part of a couple', () => {
  // Last year: Fanny (f) gave to Ana (a), Guy (g) to Ben (b), Ben to Fanny, Ana to Cam, Cam to Dom, Dom to Guy.
  const last: DrawMap = { f: 'a', g: 'b', b: 'f', a: 'c', c: 'd', d: 'g' };
  const then = { f: ['m-fan'], g: ['m-guy'], a: ['m-ana'], b: ['m-ben'], c: ['m-cam'], d: ['m-dom'] };
  // This year Fanny and Guy take part together, in Fanny's participant.
  const now = [
    { id: 'f', members: ['m-fan', 'm-guy'] },
    ...['a', 'b', 'c', 'd'].map(id => ({ id, members: [then[id as keyof typeof then][0]] })),
  ];
  const pairs = pastPairs(last, then, now);
  assert.deepEqual([...pairs].sort(), ['a|c', 'b|f', 'c|d', 'd|f', 'f|a', 'f|b']);
  const ps = now.map(s => ({ id: s.id, spouse: null, excl: null }));
  many(() => {
    const m = assertValid(solveDraw(ps, { noRepeat: true }, pairs, null), ps);
    assert.ok(!['a', 'b'].includes(m.f), 'the couple gives to neither Ana nor Ben');
    assert.ok(m.b !== 'f' && m.d !== 'f', 'neither Ben nor Dom gives to the couple again');
  });
  // The year after, they split: Guy has a participant of his own again. Last year the couple (f) gave to Cam.
  const split = pastPairs({ f: 'c', c: 'a', a: 'f' }, { f: ['m-fan', 'm-guy'], c: ['m-cam'], a: ['m-ana'] }, [
    { id: 'f', members: ['m-fan'] },
    { id: 'g2', members: ['m-guy'] },
    { id: 'c', members: ['m-cam'] },
    { id: 'a', members: ['m-ana'] },
  ]);
  assert.deepEqual([...split].sort(), ['a|f', 'a|g2', 'c|a', 'f|c', 'g2|c']);
  // An exchange with links: participants have no member, their own id is enough.
  assert.deepEqual(
    [
      ...pastPairs({ x: 'y' }, {}, [
        { id: 'x', members: [] },
        { id: 'y', members: [] },
      ]),
    ],
    ['x|y'],
  );
});

test('personal exclusions are one-way, and ignored when the rule is off', () => {
  const ps = people(4);
  const avoid = new Set(['p0|p1', 'p0|p2']);
  many(() => assert.equal(assertValid(solveDraw(ps, {}, null, avoid), ps).p0, 'p3'));
  let other = false;
  for (let i = 0; i < 200 && !other; i++) other = solveDraw(ps, { selfExcl: false }, null, avoid)?.p0 !== 'p3';
  assert.ok(other);
});

test('an impossible draw gives null', () => {
  const ps = people(3);
  for (const p of ps) p.excl = 'Tous';
  assert.equal(solveDraw(ps, {}, null, null), null);
  assert.equal(solveDraw(people(1), {}, null, null), null);
});

test('personal exclusions: up to half of the others, at least 2', () => {
  assert.equal(maxAvoid(3), 2);
  assert.equal(maxAvoid(5), 2);
  assert.equal(maxAvoid(6), 3);
  assert.equal(maxAvoid(20), 10);
});
