// The budget fields, the same in every form that sets one (home, organizer, new exchange of a group):
// what the amount includes, and the region whose sales tax rate shows the other amount as a guide.
import { REGIONS, type Taxes } from '../../shared/budget.ts';
import { percent, type MessageKey } from '../../shared/i18n.ts';
import { esc } from './dom.ts';
import { h, lang } from './i18n.ts';

/** <select> of what the amount includes. `empty`: the label of the empty choice, listed first or last. */
export const taxesSelect = (id: string, selected: Taxes | undefined, empty: MessageKey, emptyLast = false): string => {
  const none = `<option value="" ${selected ? '' : 'selected'}>${h(empty)}</option>`;
  return `<select id="${id}">${emptyLast ? '' : none}
    <option value="before" ${selected === 'before' ? 'selected' : ''}>${h('budget.opt.before')}</option>
    <option value="included" ${selected === 'included' ? 'selected' : ''}>${h('budget.opt.included')}</option>${emptyLast ? none : ''}</select>`;
};
/** <select> of the regions, with their rate. */
export const regionSelect = (id: string, selected: string | undefined, empty: MessageKey): string =>
  `<select id="${id}"><option value="">${h(empty)}</option>${REGIONS.map(r =>
    `<option value="${r.code}" ${selected === r.code ? 'selected' : ''}>${esc(r.name[lang()])} · ${esc(percent(lang(), r.rate))}</option>`).join('')}</select>`;
