// Starting from Potluck's groups: « My groups » (home, once logged in), a group's page with its exchanges and
// members, and « New exchange » for its managers, ticking who takes part. Managing the group itself: manage.ts.
import type { SessionView, MyGroup, GroupExchange, GroupView, GroupMember } from '../../shared/api.ts';
import { REGIONS, budgetShort } from '../../shared/budget.ts';
import { $, $$, val, esc, app, store, toast, av, fmtDate, lastSeen } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { go } from './nav.ts';
import { formatMoney } from 'descaps-common/i18n';
import { h, tx, lang } from './lang.ts';
import { newGroupForm, bindNewGroup } from './manage.ts';
import { taxesSelect, regionSelect } from './budget.ts';
import { needsEmailBanner } from './account.ts';

/** This device remembers the exchanges, like links it opened: their pages then work as before. */
export const remember = (xs: GroupExchange[]): void =>
  xs.forEach(x => store.put(x.id, { name: x.name, ...(x.me ? { me: x.me } : {}), ...(x.admin ? { admin: x.admin } : {}) }));

const when = (x: GroupExchange): string =>
  [x.date ? fmtDate(x.date) : '', x.budget ? tx('common.budgetOf', { budget: x.budget }) : ''].filter(Boolean).join(' · ');
/** One exchange in a list: open it (I take part), organize it (I manage it). */
const exchangeRow = (
  x: GroupExchange,
): string => `<div class="exchange"><div><b>${esc(x.name)}</b>${when(x) ? `<small>${esc(when(x))}</small>` : ''}</div>
  <div class="row">${x.me ? `<a class="btn sm" href="#g=${esc(x.id)}">${h('groups.open')}</a>` : ''}${x.admin ? `<a class="btn sm ghost" href="#admin=${esc(x.admin)}">${h('groups.organize')}</a>` : ''}
  ${!x.me && !x.admin ? `<span class="hint">${h('groups.notIn')}</span>` : ''}</div></div>`;

/** Home once logged in: my Potluck groups, and each one's exchanges. */
export function renderGroups(s: SessionView): void {
  document.title = tx('groups.title') + ' · Pigeon';
  for (const g of s.groups) remember(g.exchanges);
  const card = (g: MyGroup) => `<section class="card"><div class="row" style="justify-content:space-between"><h2>${esc(g.name)}</h2>
     <div class="row">${g.admin ? `<a class="btn sm" href="#new=${esc(g.id)}">${h('groups.newExchange')}</a>` : ''}<a class="btn sm ghost" href="#group=${esc(g.id)}">${h('groups.theGroup')}</a></div></div>
   ${g.exchanges.length ? `<div class="exchanges mt">${g.exchanges.map(exchangeRow).join('')}</div>` : `<p class="empty mt">${h('groups.none')}${g.admin ? ' ' + h('groups.noneManager') : ''}</p>`}</section>`;
  app.innerHTML =
    top() +
    `<main class="wrap stack">
   <h1>${h('groups.title')}</h1>
   ${s.needsEmail ? needsEmailBanner() : ''}
   <p class="hint">${h('groups.hint')}</p>
   ${s.groups.length ? s.groups.map(card).join('') : `<div class="card"><p>${h('groups.noGroup')}</p></div>`}
   ${newGroupForm()}
  </main>${footer()}`;
  bindNewGroup();
}

const tags = (m: GroupMember, v: GroupView): string => {
  const t: string[] = [];
  const partner = m.partner && v.members.find(x => x.id === m.partner);
  if (partner) t.push(h('common.partnerOf', { name: partner.name }));
  for (const f of m.families) {
    const fam = v.families.find(x => x.id === f);
    if (fam) t.push(esc(fam.name));
  }
  if (m.child) t.push(h('groups.child'));
  if (!m.account) t.push(h('common.noLogin'));
  else if (v.admin && m.lastSeen === null) t.push(h('common.neverLoggedIn'));
  if (m.lastSeen) t.push(h('common.seen', { when: lastSeen(m.lastSeen) }));
  return t.map(x => `<span class="tag">${x}</span>`).join('');
};

/** A group's page: its exchanges, and its members with their couples and families. With `creating`, the form for a new exchange. */
export async function viewGroup(gid: string, creating = false): Promise<void> {
  let v: GroupView;
  try {
    v = await api<GroupView>('GET', '/groups/' + encodeURIComponent(gid));
  } catch (e) {
    return fatal((e as Error).message);
  }
  remember(v.exchanges);
  document.title = v.name + ' · Pigeon';
  const form = v.admin && creating;
  app.innerHTML =
    top(`<a class="l" href="#">${h('groups.title')}</a>`) +
    `<main class="wrap stack">
   <h1>${esc(v.name)}</h1>
   ${
     form
       ? newExchangeForm(v)
       : `<section class="card"><div class="row" style="justify-content:space-between"><h2>${h('groups.exchanges')}</h2>${v.admin ? `<a class="btn sm" href="#new=${esc(v.id)}">${h('groups.newExchange')}</a>` : ''}</div>
     ${v.exchanges.length ? `<div class="exchanges mt">${v.exchanges.map(exchangeRow).join('')}</div>` : `<p class="empty mt">${h('groups.none')}</p>`}</section>`
   }
   <section class="card"><div class="row" style="justify-content:space-between"><h2>${h('groups.members', { n: v.members.length })}</h2>
    <a class="btn sm ghost" href="#manage=${esc(v.id)}">${h(v.admin ? 'groups.manage' : 'groups.familiesRoles')}</a></div>
    <ul class="people mt">${v.members.map(m => `<li>${av(m.name, m.id, m.image)}<b>${esc(m.name)}</b>${tags(m, v)}</li>`).join('')}</ul></section>
  </main>${footer()}`;
  if (form) bindNewExchange(v);
}

function newExchangeForm(v: GroupView): string {
  return `<form class="card" id="fExchange" autocomplete="off"><h2>${h('groups.newExchange')}</h2>
   <label class="f" for="xName">${h('groups.exchangeName')}</label><input type="text" id="xName" required maxlength="80" placeholder="${h('groups.exchangeNamePlaceholder', { year: String(new Date().getFullYear()), amount: formatMoney(lang(), 20) })}">
   <div class="cols" style="gap:12px"><div><label class="f" for="xDate">${h('common.exchangeDate')}</label><input type="date" id="xDate"></div>
    <div><label class="f" for="xBudget">${h('common.budget')}</label><input type="text" id="xBudget" maxlength="30" placeholder="${esc(formatMoney(lang(), 50))}"></div></div>
   <div class="cols" style="gap:12px">
    <div><label class="f" for="xTaxes">${h('budget.label.taxes')}</label>${taxesSelect('xTaxes', undefined, 'budget.opt.choose')}</div>
    <div><label class="f" for="xRegion">${h('budget.label.region')}</label>${regionSelect('xRegion', 'QC', 'budget.opt.noneOrOther')}</div></div>
   <p class="hint" id="xBudgetHint"></p>
   <label class="f" for="xReserve">${h('common.reserveFrom')}</label><input type="date" id="xReserve" value="">
    <p class="hint">${h('common.reserveFromHint')}</p>

   <h3 class="mt">${h('groups.who')}</h3>
   <p class="hint">${h('groups.whoHint')}</p>
   <div class="row mt"><button type="button" class="btn sm ghost" id="xAll">${h('groups.all')}</button><button type="button" class="btn sm ghost" id="xNone">${h('groups.noneTicked')}</button><span class="hint" id="xCount"></span></div>
   <div class="checks mt">${v.members.map(m => `<label class="chk"><input type="checkbox" data-member="${esc(m.id)}" checked><span><b>${esc(m.name)}</b> ${tags(m, v)}</span></label>`).join('')}</div>

   <h3 class="mt">${h('groups.rules')}</h3>
   ${
     v.families.length
       ? `<fieldset class="fams"><legend>${h('common.familiesLegend')}</legend>
     ${v.families
       .map(
         f =>
           `<label class="chk"><input type="checkbox" data-fam="${esc(f.id)}"><span>${esc(f.name)}<small>${esc(
             v.members
               .filter(m => m.families.includes(f.id))
               .map(m => m.name.split(' ')[0])
               .join(', '),
           )}</small></span></label>`,
       )
       .join('')}
     <p class="hint">${h('groups.familiesHint')}</p></fieldset>`
       : ''
   }
   <label class="chk"><input type="checkbox" id="xMutual"><span>${h('common.opt.noMutual')}<small>${h('groups.noMutualHint')}</small></span></label>
   <label class="chk"><input type="checkbox" id="xManual"><span>${h('common.opt.manual')}<small>${h('groups.manualHint')}</small></span></label>
   <p class="err" id="eExchange" role="alert"></p>
   <div class="row mt"><button class="btn">${h('groups.create')}</button><a class="btn ghost" href="#group=${esc(v.id)}">${h('common.cancel')}</a></div>
  </form>`;
}
function bindNewExchange(v: GroupView): void {
  const boxes = $$<HTMLInputElement>('[data-member]');
  const count = () => {
    $('#xCount').textContent = tx('groups.count', { n: boxes.filter(b => b.checked).length, total: boxes.length });
  };
  boxes.forEach(b => b.addEventListener('change', count));
  count();
  $('#xAll').onclick = () => {
    boxes.forEach(b => (b.checked = true));
    count();
  };
  $('#xNone').onclick = () => {
    boxes.forEach(b => (b.checked = false));
    count();
  };
  const rule = () => ({ taxes: val('#xTaxes') || undefined, taxRegion: val('#xRegion') || undefined });
  const hint = () => {
    const short = budgetShort(
      val('#xBudget'),
      { ...rule(), taxRate: REGIONS.find(r => r.code === val('#xRegion'))?.rate } as never,
      lang(),
      tx,
    );
    $('#xBudgetHint').textContent = val('#xBudget') && val('#xTaxes') ? tx('budget.preview', { main: short, guide: '' }).trim() : '';
  };
  ['#xBudget', '#xTaxes', '#xRegion'].forEach(s => $(s).addEventListener('input', hint));
  $('#fExchange').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#eExchange');
    err.textContent = '';
    if (val('#xBudget').trim() && !val('#xTaxes')) {
      err.textContent = tx('budget.askTaxes');
      return;
    }
    const members = boxes.filter(b => b.checked).map(b => b.dataset.member);
    const b = $<HTMLButtonElement>('#fExchange button.btn:not(.ghost)');
    b.disabled = true;
    try {
      const c = await api<{ id: string; admin: string; name: string }>('POST', `/groups/${encodeURIComponent(v.id)}/exchanges`, {
        name: val('#xName'),
        date: val('#xDate') || null,
        reserveFrom: val('#xReserve') || null,
        budget: val('#xBudget'),
        ...rule(),
        members,
        families: $$<HTMLInputElement>('[data-fam]')
          .filter(x => x.checked)
          .map(x => x.dataset.fam),
        noMutual: $<HTMLInputElement>('#xMutual').checked,
        manualDraw: $<HTMLInputElement>('#xManual').checked,
      });
      store.put(c.id, { name: c.name, admin: c.admin });
      go('admin=' + c.admin);
      toast(tx('groups.toast.created'));
    } catch (x) {
      err.textContent = (x as Error).message;
      b.disabled = false;
    }
  });
}
