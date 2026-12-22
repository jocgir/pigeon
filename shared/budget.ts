// The budget of an exchange: an amount, what it includes (taxes or not), and the sales tax rate of the
// organizer's region, used only to show the other amount as a guide (« about »): some items are taxed
// differently (books, food), so the rule is what the organizer chose, never the computed amount.
import { formatMoney, formatPercent, type LangChoice, type Params } from 'descaps-common/i18n';

/** 'included': the total paid at the till; 'before': the price on the tag. */
export type Taxes = 'included' | 'before';
/** The values stored before the code was in English, still found in groups.opts. */
const LEGACY_TAXES: Record<string, Taxes> = { incluses: 'included', avant: 'before' };
export const taxesOf = (x: unknown): Taxes | undefined =>
  x === 'included' || x === 'before' ? x : typeof x === 'string' ? LEGACY_TAXES[x] : undefined;

/** Sales tax rates, in %, of Canadian provinces and territories (federal + provincial). Checked in December 2026: update them when they change.
 *  Their names are in the UI catalogs: region.<code>, and regionIn.<code> for « in <region> ». */
export const REGIONS = [
  { code: 'QC', rate: 14.975 }, // GST 5 % + QST 9.975 %
  { code: 'ON', rate: 13 }, // HST
  { code: 'NB', rate: 15 }, // HST
  { code: 'NS', rate: 14 }, // HST
  { code: 'PE', rate: 15 },
  { code: 'NL', rate: 15 },
  { code: 'MB', rate: 12 }, // GST 5 % + RST 7 %
  { code: 'SK', rate: 11 }, // GST 5 % + PST 6 %
  { code: 'BC', rate: 12 }, // GST 5 % + PST 7 %
  { code: 'AB', rate: 5 },
  { code: 'YT', rate: 5 },
  { code: 'NT', rate: 5 },
  { code: 'NU', rate: 5 },
] as const;
export type RegionCode = (typeof REGIONS)[number]['code'];
export const MAX_RATE = 30;

/** The UI's translator, for the budget's sentences (locales/ui/). */
export type BudgetText = (
  key:
    | 'budget.included'
    | 'budget.before'
    | 'budget.main'
    | 'budget.guide.included'
    | 'budget.guide.before'
    | 'budget.guide.approx'
    | 'budget.guide.approxIn'
    | 'budget.short'
    | `regionIn.${RegionCode}`,
  params?: Params,
) => string;

/** The amount written in a budget: « 70 $ », « 70,50 », « $70 before taxes » → 70 (or 70.5); null when there is none. */
export function amountOf(budget: string | null | undefined): number | null {
  const m = String(budget ?? '').match(/\d+(?:[.,]\d{1,2})?/);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface BudgetRule {
  taxes?: Taxes;
  taxRate?: number;
  taxRegion?: string;
}
/** The other amount: before taxes when they are included, with taxes otherwise. */
const otherAmount = (n: number, r: Required<Pick<BudgetRule, 'taxes' | 'taxRate'>>): number =>
  r.taxes === 'included' ? n / (1 + r.taxRate / 100) : n * (1 + r.taxRate / 100);
const ruleWords = (t: BudgetText, taxes: Taxes): string => t(taxes === 'included' ? 'budget.included' : 'budget.before');
const otherWords = (t: BudgetText, taxes: Taxes): string => t(taxes === 'included' ? 'budget.before' : 'budget.included');

/** What participants read: « 70 $ avant taxes », and the other amount as a guide when the rate is known. */
export function budgetLines(
  budget: string | null | undefined,
  rule: BudgetRule,
  lang: LangChoice,
  t: BudgetText,
): { main: string; guide: string } | null {
  if (!budget) return null;
  const n = amountOf(budget),
    taxes = taxesOf(rule.taxes);
  if (!taxes || n === null) return { main: budget, guide: '' };
  const main = t('budget.main', { amount: formatMoney(lang, n), rule: ruleWords(t, taxes) });
  if (!rule.taxRate) return { main, guide: t(taxes === 'included' ? 'budget.guide.included' : 'budget.guide.before') };
  const other = otherAmount(n, { taxes, taxRate: rule.taxRate });
  const region = REGIONS.find(x => x.code === rule.taxRegion);
  const params = {
    amount: formatMoney(lang, Math.round(other * 100) / 100),
    rule: otherWords(t, taxes),
    rate: formatPercent(lang, rule.taxRate / 100, 3),
  };
  return {
    main,
    guide: region ? t('budget.guide.approxIn', { ...params, where: t(`regionIn.${region.code}`) }) : t('budget.guide.approx', params),
  };
}
/** Short form for a tag, with the other amount so nobody wonders about the total:
 *  « 70 $ avant taxes (environ 80 $ taxes incluses) ». */
export function budgetShort(budget: string | null | undefined, rule: BudgetRule, lang: LangChoice, t: BudgetText): string {
  const l = budgetLines(budget, rule, lang, t);
  if (!l) return '';
  const n = amountOf(budget as string),
    taxes = taxesOf(rule.taxes);
  if (!taxes || !rule.taxRate || n === null) return l.main;
  const other = otherAmount(n, { taxes, taxRate: rule.taxRate });
  return t('budget.short', { main: l.main, amount: formatMoney(lang, Math.round(other)), rule: otherWords(t, taxes) });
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
