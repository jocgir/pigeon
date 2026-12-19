// The budget of an exchange: an amount, what it includes (taxes or not), and the sales tax rate of the
// organizer's region, used only to show the other amount as a guide (« about »): some items are taxed
// differently (books, food), so the rule is what the organizer chose, never the computed amount.
import { t, money, percent, type Lang } from './i18n.ts';

/** 'included': the total paid at the till; 'before': the price on the tag. */
export type Taxes = 'included' | 'before';
/** The values stored before the code was in English, still found in groups.opts. */
const LEGACY_TAXES: Record<string, Taxes> = { incluses: 'included', avant: 'before' };
export const taxesOf = (x: unknown): Taxes | undefined =>
  x === 'included' || x === 'before' ? x : typeof x === 'string' ? LEGACY_TAXES[x] : undefined;

export interface Region { code: string; rate: number; name: Record<Lang, string>; where: Record<Lang, string> }
/** Sales tax rates, in %, of Canadian provinces and territories (federal + provincial). Checked in December 2026: update them when they change. */
export const REGIONS: Region[] = [
  { code: 'QC', rate: 14.975, name: { fr: 'Québec', en: 'Quebec' }, where: { fr: 'au Québec', en: 'in Quebec' } },            // GST 5 % + QST 9.975 %
  { code: 'ON', rate: 13, name: { fr: 'Ontario', en: 'Ontario' }, where: { fr: 'en Ontario', en: 'in Ontario' } },              // HST
  { code: 'NB', rate: 15, name: { fr: 'Nouveau-Brunswick', en: 'New Brunswick' }, where: { fr: 'au Nouveau-Brunswick', en: 'in New Brunswick' } }, // HST
  { code: 'NS', rate: 14, name: { fr: 'Nouvelle-Écosse', en: 'Nova Scotia' }, where: { fr: 'en Nouvelle-Écosse', en: 'in Nova Scotia' } },       // HST
  { code: 'PE', rate: 15, name: { fr: 'Île-du-Prince-Édouard', en: 'Prince Edward Island' }, where: { fr: 'à l\'Île-du-Prince-Édouard', en: 'in Prince Edward Island' } },
  { code: 'NL', rate: 15, name: { fr: 'Terre-Neuve-et-Labrador', en: 'Newfoundland and Labrador' }, where: { fr: 'à Terre-Neuve-et-Labrador', en: 'in Newfoundland and Labrador' } },
  { code: 'MB', rate: 12, name: { fr: 'Manitoba', en: 'Manitoba' }, where: { fr: 'au Manitoba', en: 'in Manitoba' } },          // GST 5 % + RST 7 %
  { code: 'SK', rate: 11, name: { fr: 'Saskatchewan', en: 'Saskatchewan' }, where: { fr: 'en Saskatchewan', en: 'in Saskatchewan' } }, // GST 5 % + PST 6 %
  { code: 'BC', rate: 12, name: { fr: 'Colombie-Britannique', en: 'British Columbia' }, where: { fr: 'en Colombie-Britannique', en: 'in British Columbia' } }, // GST 5 % + PST 7 %
  { code: 'AB', rate: 5, name: { fr: 'Alberta', en: 'Alberta' }, where: { fr: 'en Alberta', en: 'in Alberta' } },
  { code: 'YT', rate: 5, name: { fr: 'Yukon', en: 'Yukon' }, where: { fr: 'au Yukon', en: 'in Yukon' } },
  { code: 'NT', rate: 5, name: { fr: 'Territoires du Nord-Ouest', en: 'Northwest Territories' }, where: { fr: 'aux Territoires du Nord-Ouest', en: 'in the Northwest Territories' } },
  { code: 'NU', rate: 5, name: { fr: 'Nunavut', en: 'Nunavut' }, where: { fr: 'au Nunavut', en: 'in Nunavut' } },
];
export const MAX_RATE = 30;

/** The amount written in a budget: « 70 $ », « 70,50 », « $70 before taxes » → 70 (or 70.5); null when there is none. */
export function amountOf(budget: string | null | undefined): number | null {
  const m = String(budget ?? '').match(/\d+(?:[.,]\d{1,2})?/);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface BudgetRule { taxes?: Taxes; taxRate?: number; taxRegion?: string }
const regionWhere = (r: BudgetRule, lang: Lang): string => REGIONS.find(x => x.code === r.taxRegion)?.where[lang] || '';
/** The other amount: before taxes when they are included, with taxes otherwise. */
const otherAmount = (n: number, r: Required<Pick<BudgetRule, 'taxes' | 'taxRate'>>): number =>
  r.taxes === 'included' ? n / (1 + r.taxRate / 100) : n * (1 + r.taxRate / 100);
const ruleWords = (lang: Lang, taxes: Taxes): string => t(lang, taxes === 'included' ? 'budget.included' : 'budget.before');
const otherWords = (lang: Lang, taxes: Taxes): string => t(lang, taxes === 'included' ? 'budget.before' : 'budget.included');

/** What participants read: « 70 $ avant taxes », and the other amount as a guide when the rate is known. */
export function budgetLines(budget: string | null | undefined, rule: BudgetRule, lang: Lang): { main: string; guide: string } | null {
  if (!budget) return null;
  const n = amountOf(budget), taxes = taxesOf(rule.taxes);
  if (!taxes || n === null) return { main: budget, guide: '' };
  const main = t(lang, 'budget.main', { amount: money(lang, n), rule: ruleWords(lang, taxes) });
  if (!rule.taxRate) return { main, guide: t(lang, taxes === 'included' ? 'budget.guide.included' : 'budget.guide.before') };
  const other = otherAmount(n, { taxes, taxRate: rule.taxRate });
  const where = regionWhere(rule, lang);
  return { main, guide: t(lang, 'budget.guide.other', {
    amount: money(lang, Math.round(other * 100) / 100), rule: otherWords(lang, taxes), where: where ? ' ' + where : '', rate: percent(lang, rule.taxRate)
  }) };
}
/** Short form for a tag, with the other amount so nobody wonders about the total:
 *  « 70 $ avant taxes (environ 80 $ taxes incluses) ». */
export function budgetShort(budget: string | null | undefined, rule: BudgetRule, lang: Lang): string {
  const l = budgetLines(budget, rule, lang); if (!l) return '';
  const n = amountOf(budget as string), taxes = taxesOf(rule.taxes);
  if (!taxes || !rule.taxRate || n === null) return l.main;
  const other = otherAmount(n, { taxes, taxRate: rule.taxRate });
  return t(lang, 'budget.short', { main: l.main, amount: money(lang, Math.round(other)), rule: otherWords(lang, taxes) });
}

/** The budget settings sent by the organizer, checked: anything else is dropped. The old French values are accepted. */
export function cleanRule(raw: unknown): BudgetRule {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: BudgetRule = {};
  const taxes = taxesOf(o.taxes);
  if (taxes) out.taxes = taxes;
  const region = REGIONS.find(x => x.code === o.taxRegion);
  if (region) out.taxRegion = region.code;
  const rate = Number(o.taxRate);
  if (Number.isFinite(rate) && rate > 0 && rate <= MAX_RATE) out.taxRate = Math.round(rate * 1000) / 1000;
  else if (region) out.taxRate = region.rate;
  return out;
}

/** Today (YYYY-MM-DD), in eastern Canada's time: the date the family's calendars show. */
export const today = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
/** Are reservations in the others' lists still closed? (The list of the person one drew is always open.) */
export const othersLocked = (o: { reserveFrom?: string | null }): boolean => !!o.reserveFrom && today() < o.reserveFrom;
