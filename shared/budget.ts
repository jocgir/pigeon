// The budget of an exchange: an amount, what it includes (taxes or not), and the sales tax rate of the
// organizer's region, used only to show the other amount as a guide (« environ »): some items are taxed
// differently (books, food), so the rule is what the organizer chose, never the computed amount.

export type Taxes = 'incluses' | 'avant';
/** Sales tax rates, in %, of Canadian provinces and territories (federal + provincial). Checked in December 2026: update them when they change. */
export const REGIONS: { code: string; name: string; where: string; rate: number }[] = [
  { code: 'QC', name: 'Québec', where: "au Québec", rate: 14.975 },        // TPS 5 % + TVQ 9,975 %
  { code: 'ON', name: 'Ontario', where: "en Ontario", rate: 13 },           // TVH
  { code: 'NB', name: 'Nouveau-Brunswick', where: "au Nouveau-Brunswick", rate: 15 }, // TVH
  { code: 'NS', name: 'Nouvelle-Écosse', where: "en Nouvelle-Écosse", rate: 14 },   // TVH
  { code: 'PE', name: 'Île-du-Prince-Édouard', where: "à l'Île-du-Prince-Édouard", rate: 15 },
  { code: 'NL', name: 'Terre-Neuve-et-Labrador', where: "à Terre-Neuve-et-Labrador", rate: 15 },
  { code: 'MB', name: 'Manitoba', where: "au Manitoba", rate: 12 },          // TPS 5 % + TVD 7 %
  { code: 'SK', name: 'Saskatchewan', where: "en Saskatchewan", rate: 11 },      // TPS 5 % + TVP 6 %
  { code: 'BC', name: 'Colombie-Britannique', where: "en Colombie-Britannique", rate: 12 }, // TPS 5 % + TVP 7 %
  { code: 'AB', name: 'Alberta', where: "en Alberta", rate: 5 },
  { code: 'YT', name: 'Yukon', where: "au Yukon", rate: 5 },
  { code: 'NT', name: 'Territoires du Nord-Ouest', where: "aux Territoires du Nord-Ouest", rate: 5 },
  { code: 'NU', name: 'Nunavut', where: "au Nunavut", rate: 5 },
];
export const MAX_RATE = 30;

/** The amount written in a budget: « 70 $ », « 70,50 », « 70$ avant taxes » → 70 (or 70.5); null when there is none. */
export function amountOf(budget: string | null | undefined): number | null {
  const m = String(budget ?? '').match(/\d+(?:[.,]\d{1,2})?/);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}
export const money = (n: number): string =>
  (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',')) + ' $';

export interface BudgetRule { taxes?: Taxes; taxRate?: number; taxRegion?: string }
const regionWhere = (r: BudgetRule): string => REGIONS.find(x => x.code === r.taxRegion)?.where || '';

/** What participants read: « 70 $ avant taxes », and the other amount as a guide when the rate is known. */
export function budgetLines(budget: string | null | undefined, r: BudgetRule): { main: string; guide: string } | null {
  if (!budget) return null;
  const n = amountOf(budget);
  if (!r.taxes || n === null) return { main: budget, guide: '' };
  const main = `${money(n)} ${r.taxes === 'incluses' ? 'taxes incluses' : 'avant taxes'}`;
  if (!r.taxRate) return { main, guide: r.taxes === 'incluses' ? 'Le total payé à la caisse.' : 'Le prix affiché, sans les taxes.' };
  const other = r.taxes === 'incluses' ? n / (1 + r.taxRate / 100) : n * (1 + r.taxRate / 100);
  const where = regionWhere(r) ? ' ' + regionWhere(r) : '';
  const pct = String(r.taxRate).replace('.', ',');
  return { main, guide: r.taxes === 'incluses'
    ? `Soit environ ${money(Math.round(other * 100) / 100)} avant taxes${where} (${pct} %).`
    : `Soit environ ${money(Math.round(other * 100) / 100)} taxes incluses${where} (${pct} %).` };
}
/** Short form for a tag, with the other amount so nobody wonders about the total:
 *  « 70 $ avant taxes (environ 80 $ taxes incluses) ». */
export function budgetShort(budget: string | null | undefined, r: BudgetRule): string {
  const l = budgetLines(budget, r); if (!l) return '';
  const n = amountOf(budget as string);
  if (!r.taxes || !r.taxRate || n === null) return l.main;
  const other = r.taxes === 'incluses' ? n / (1 + r.taxRate / 100) : n * (1 + r.taxRate / 100);
  return `${l.main} (environ ${money(Math.round(other))} ${r.taxes === 'incluses' ? 'avant taxes' : 'taxes incluses'})`;
}

/** The budget settings sent by the organizer, checked: anything else is dropped. */
export function cleanRule(raw: unknown): BudgetRule {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: BudgetRule = {};
  if (o.taxes === 'incluses' || o.taxes === 'avant') out.taxes = o.taxes;
  const region = REGIONS.find(x => x.code === o.taxRegion);
  if (region) out.taxRegion = region.code;
  const rate = Number(o.taxRate);
  if (Number.isFinite(rate) && rate > 0 && rate <= MAX_RATE) out.taxRate = Math.round(rate * 1000) / 1000;
  else if (region) out.taxRate = region.rate;
  return out;
}

/** Aujourd'hui (AAAA-MM-JJ), à l'heure de l'est du Canada : la date qu'affichent les calendriers de la famille. */
export const today = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
/** Les réservations dans les listes des autres sont-elles encore fermées ? (Celle de sa personne pigée est toujours ouverte.) */
export const othersLocked = (o: { reserveFrom?: string | null }): boolean => !!o.reserveFrom && today() < o.reserveFrom;
