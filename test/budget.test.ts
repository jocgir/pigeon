// The budget: amount, taxes included or not, and the other amount as a guide, in French and English. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountOf, budgetLines, budgetShort, cleanRule } from '../shared/budget.ts';

test('the amount is read from what the organizer wrote', () => {
  assert.equal(amountOf('70 $'), 70);
  assert.equal(amountOf('70,50$ avant taxes'), 70.5);
  assert.equal(amountOf('$70.50 before taxes'), 70.5);
  assert.equal(amountOf('Environ 40'), 40);
  assert.equal(amountOf('No limit'), null);
  assert.equal(amountOf(null), null);
});

test('before taxes in Quebec: 70 $ is about 80,48 $ at the till', () => {
  const rule = { taxes: 'before', taxRate: 14.975, taxRegion: 'QC' } as const;
  assert.deepEqual(budgetLines('70 $', rule, 'fr'),
    { main: '70 $ avant taxes', guide: 'Soit environ 80,48 $ taxes incluses au Québec (14,975 %).' });
  assert.deepEqual(budgetLines('70 $', rule, 'en'),
    { main: '$70 before taxes', guide: 'That is about $80.48 taxes included in Quebec (14.975%).' });
});

test('taxes included in Ontario: 50 $ is about 44,25 $ before taxes', () => {
  assert.deepEqual(budgetLines('50', { taxes: 'included', taxRate: 13, taxRegion: 'ON' }, 'fr'),
    { main: '50 $ taxes incluses', guide: 'Soit environ 44,25 $ avant taxes en Ontario (13 %).' });
});

test('without a rate, the rule is still clear; without a rule, the budget is shown as written', () => {
  assert.deepEqual(budgetLines('70 $', { taxes: 'included' }, 'fr'), { main: '70 $ taxes incluses', guide: 'Le total payé à la caisse.' });
  assert.deepEqual(budgetLines('70 $', { taxes: 'included' }, 'en'), { main: '$70 taxes included', guide: 'The total paid at the till.' });
  assert.deepEqual(budgetLines('70 $ + taxes', {}, 'fr'), { main: '70 $ + taxes', guide: '' });
  assert.equal(budgetLines('', { taxes: 'before' }, 'fr'), null);
  assert.equal(budgetLines(null, {}, 'en'), null);
});

test('the values stored before the code was in English still read the same', () => {
  const old = { taxes: 'avant', taxRate: 14.975, taxRegion: 'QC' } as unknown as Parameters<typeof budgetLines>[1];
  assert.equal(budgetLines('70 $', old, 'fr')?.main, '70 $ avant taxes');
  assert.deepEqual(cleanRule({ taxes: 'incluses' }), { taxes: 'included' });
});

test('a rate typed by the organizer is kept; a region gives its rate; anything else is dropped', () => {
  assert.deepEqual(cleanRule({ taxes: 'before', taxRegion: 'QC' }), { taxes: 'before', taxRegion: 'QC', taxRate: 14.975 });
  assert.deepEqual(cleanRule({ taxes: 'included', taxRate: '8.875' }), { taxes: 'included', taxRate: 8.875 });
  assert.deepEqual(cleanRule({ taxes: 'yes', taxRegion: 'XX', taxRate: 99, other: 1 }), {});
  assert.deepEqual(cleanRule(null), {});
});

test('the short form says both amounts, so the total is never in doubt', () => {
  assert.equal(budgetShort('70 $', { taxes: 'before', taxRegion: 'QC', taxRate: 14.975 }, 'fr'), '70 $ avant taxes (environ 80 $ taxes incluses)');
  assert.equal(budgetShort('80 $', { taxes: 'included', taxRegion: 'QC', taxRate: 14.975 }, 'fr'), '80 $ taxes incluses (environ 70 $ avant taxes)');
  assert.equal(budgetShort('80 $', { taxes: 'included', taxRegion: 'QC', taxRate: 14.975 }, 'en'), '$80 taxes included (about $70 before taxes)');
  assert.equal(budgetShort('70 $', { taxes: 'before' }, 'fr'), '70 $ avant taxes');
});
