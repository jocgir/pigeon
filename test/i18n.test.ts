// Languages: the catalogs, the choice of language and the formats. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGES, t, tn, pickLang, langOfAccept, money, percent, dayMonth, type MessageKey } from '../shared/i18n.ts';

const req = (headers: Record<string, string>) => new Request('https://pigeon.example/api/me', { headers });

test('the language: the lang cookie, then Accept-Language, then French', () => {
  assert.equal(pickLang(req({})), 'fr');
  assert.equal(pickLang(req({ 'accept-language': 'en-CA,en;q=0.9' })), 'en');
  assert.equal(pickLang(req({ 'accept-language': 'de-DE,en;q=0.5,fr;q=0.8' })), 'fr');
  assert.equal(pickLang(req({ 'accept-language': 'en', cookie: 'pl_session=x; lang=fr' })), 'fr');
  assert.equal(pickLang(req({ 'accept-language': 'fr', cookie: 'lang=EN' })), 'en');
  assert.equal(pickLang(req({ cookie: 'lang=de' })), 'fr');
  assert.equal(langOfAccept(['de', 'en-US']), 'en');
});

test('every key has a text in both languages, with the same params', () => {
  const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
  for (const key of Object.keys(MESSAGES.fr) as MessageKey[]) {
    assert.ok(MESSAGES.en[key], `English text for ${key}`);
    assert.deepEqual(params(MESSAGES.en[key]), params(MESSAGES.fr[key]), `params of ${key}`);
  }
  assert.deepEqual(Object.keys(MESSAGES.en).sort(), Object.keys(MESSAGES.fr).sort());
});

test('params are replaced, counts pick the right form', () => {
  assert.equal(t('fr', 'person.alreadyIn', { name: 'Kim' }), 'Kim participe déjà.');
  assert.equal(t('en', 'person.alreadyIn', { name: 'Kim' }), 'Kim is already taking part.');
  assert.equal(tn('fr', 'me.ideas', 0), '0 idée');
  assert.equal(tn('en', 'me.ideas', 0), '0 ideas');
  assert.equal(tn('en', 'me.ideas', 1), '1 idea');
  assert.equal(tn('fr', 'me.ideas', 2), '2 idées');
});

test('money, rates and dates follow the language', () => {
  assert.equal(money('fr', 70), '70 $');
  assert.equal(money('fr', 70.5), '70,50 $');
  assert.equal(money('en', 70.5), '$70.50');
  assert.equal(percent('fr', 14.975), '14,975 %');
  assert.equal(percent('en', 14.975), '14.975%');
  assert.equal(dayMonth('fr', '2026-12-24'), '24 décembre');
  assert.equal(dayMonth('en', '2026-12-24'), 'December 24');
});
