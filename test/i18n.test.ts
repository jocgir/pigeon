// Languages: the catalogs (locales/), the choice of language and the formats. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import { checkCatalogs } from 'descaps-common/i18n/check';
import { createI18n, pickLang, langFromAccept, LANGS, type Params } from 'descaps-common/i18n';
import { CATALOGS as SERVER_CATALOGS, t } from '../server/i18n.ts';
import { UI_CATALOGS, uiText } from './catalogs.ts';

const req = (headers: Record<string, string>) => new Request('https://pigeon.example/api/me', { headers });

test('the language: the lang cookie, then the account choice, then Accept-Language, then English', () => {
  assert.equal(pickLang(req({})), 'en');
  assert.equal(pickLang(req({ 'accept-language': 'en-CA,en;q=0.9' })), 'en');
  assert.equal(pickLang(req({ 'accept-language': 'de-DE,en;q=0.5,fr;q=0.8' })), 'de');
  assert.equal(pickLang(req({ 'accept-language': 'sv,pt-BR;q=0.8' })), 'pt');
  assert.equal(pickLang(req({ 'accept-language': 'en', cookie: 'pl_session=x; lang=fr' })), 'fr');
  assert.equal(pickLang(req({ 'accept-language': 'fr', cookie: 'lang=JA' })), 'ja');
  assert.equal(pickLang(req({ cookie: 'lang=ru' })), 'ru');
  assert.equal(pickLang(req({ cookie: 'lang=xx' })), 'en');
  assert.equal(pickLang(req({ 'accept-language': 'de' }), 'ko'), 'ko');
  assert.equal(pickLang(req({ 'accept-language': 'de', cookie: 'lang=ht' }), 'ko'), 'ht');
  assert.equal(pickLang(req({ 'accept-language': 'de' }), 'xx'), 'de');
  assert.equal(langFromAccept(['sv', 'zh-CN', 'en-US']), 'zh');
});

test('the server and UI catalogs are complete and consistent in every language', () => {
  assert.deepEqual(checkCatalogs(SERVER_CATALOGS), []);
  assert.deepEqual(checkCatalogs(UI_CATALOGS), []);
});

/** The arguments of a message, by name, with a value that formats: a number (plurals, select's other), a tag function. */
function sample(text: string, into: Record<string, unknown> = {}): Record<string, unknown> {
  const walk = (els: MessageFormatElement[]): void => {
    for (const el of els) {
      if (el.type === TYPE.tag) {
        into[el.value] = (chunks: string[]) => chunks.join('');
        walk(el.children);
      } else if (el.type === TYPE.plural || el.type === TYPE.select) {
        into[el.value] = 2;
        for (const o of Object.values(el.options)) walk(o.value);
      } else if (el.type !== TYPE.literal && el.type !== TYPE.pound) into[el.value] = 2;
    }
  };
  walk(parse(text));
  return into;
}
test('every message formats in every language (no argument left, no stray ICU quote)', () => {
  for (const catalogs of [SERVER_CATALOGS, UI_CATALOGS] as Record<string, Record<string, string>>[]) {
    const i18n = createI18n(catalogs as never);
    for (const [key, text] of Object.entries(catalogs.fr)) {
      const params = sample(text) as Params;
      for (const lang of LANGS) {
        const out = i18n.t(lang, key as never, params);
        assert.ok(!/[{}]/.test(out), `${lang} ${key}: ${out}`);
        assert.ok(!/<\/?b>/.test(out), `${lang} ${key}: tags are rendered`);
      }
    }
  }
});

test('params are replaced, counts pick the right form', () => {
  assert.equal(t('fr', 'person.alreadyIn', { name: 'Kim' }), 'Kim participe déjà.');
  assert.equal(t('en', 'person.alreadyIn', { name: 'Kim' }), 'Kim is already taking part.');
  const fr = uiText('fr'),
    en = uiText('en');
  assert.equal(fr('me.ideas', { n: 0 }), '0 idée');
  assert.equal(fr('me.ideas', { n: 2 }), '2 idées');
  assert.equal(en('me.ideas', { n: 0 }), '0 ideas');
  assert.equal(en('me.ideas', { n: 1 }), '1 idea');
  assert.equal(fr('admin.joinHint', { drawn: 'no' }).endsWith('lui-même.'), true);
  assert.match(fr('admin.joinHint', { drawn: 'yes' }), /lui-même \(l'ajout est fermé après la pige\)\.$/);
});
