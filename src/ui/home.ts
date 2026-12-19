// The home page: what Pigeon is, creating an exchange, and the exchanges this device knows.
import { renderGroups, remember } from './groups.ts';
import type { CreateExchangeResponse, SessionView } from '../../shared/api.ts';
import { $, val, esc, app, store, toast } from './dom.ts';
import { api } from './api.ts';
import { top, pigeon, footer } from './layout.ts';
import { go } from './nav.ts';
import { formatMoney } from 'descaps-common/i18n';
import { h, tx, lang, choose, useLang } from './lang.ts';
import { taxesSelect, regionSelect } from './budget.ts';

/** Logging in goes through Potluck, which comes back here (with ?pl=0 when nobody is logged in); silent: just check,
 *  without a login page. Potluck adds `tried` itself when it looks on its other addresses. */
const loginUrl = (s: SessionView, silent = false): string =>
  `${s.login}/api/auth/share?return=${encodeURIComponent(location.origin + '/' + location.hash)}${silent ? '&silent=1' : ''}`;
let session: SessionView | null = null;
/** Potluck's cookie only reaches Pigeon on the same domain (e.g. both on descaps.ca): elsewhere (pages.dev, localhost) no login through it. */
const sameDomain = (url: string): boolean => {
  const tail = (h: string) => h.split('.').slice(-2).join('.');
  try { return tail(new URL(url).hostname) === tail(location.hostname); } catch { return false; }
};
const hero = (pitch: 'home.pitch.potluck' | 'home.pitch.links', last: 'home.point.many' | 'home.point.years'): string => `<div class="hero"><div>
  <h1>${h('home.headline')}</h1>
  <p>${h(pitch)}</p>
  <ul class="pts"><li>${h('home.point.spouses')}</li><li>${h('home.point.lists')}</li><li>${h('home.point.messages')}</li><li>${h(last)}</li></ul>
</div><div class="art">${pigeon()}</div></div>`;

export async function viewHome(): Promise<void> {
  document.title = tx('home.title');
  if (!session) {
    session = await api<SessionView>('GET', '/session').catch(() => null);
    // On another address (pages.dev…), Potluck's login does not work: go to Pigeon's address on its domain.
    if (session?.enabled && session.login && !sameDomain(session.login) && session.site && new URL(session.site).origin !== location.origin) {
      location.replace(session.site + '/' + location.hash); return;
    }
    if (!session) {
      // Pigeon does not answer: above all not the creation form, which would suggest signing up.
      app.innerHTML = top('') + `<main class="wrap narrow"><div class="card center"><h2>${h('home.down')}</h2>
        <p class="hint">${h('home.downHint')}</p><button class="btn mt" id="retry">${h('home.retry')}</button></div></main>${footer()}`;
      $('#retry').onclick = () => location.reload(); return;
    }
    if (!(session.login && sameDomain(session.login))) session = { ...session, enabled: false };
    const back = new URLSearchParams(location.search);
    if (back.has('pl')) history.replaceState(null, '', location.pathname + location.hash); // back from Potluck without a session
    // One silent check per visit: already logged in to Potluck? Come back logged in, without seeing anything.
    else if (session?.enabled && session.login && !session.email && !sessionStorage.getItem('pigeon-pl')) {
      sessionStorage.setItem('pigeon-pl', '1'); location.replace(loginUrl(session, true)); return;
    }
    // Logged in: without a lang cookie, the language chosen on the account (on another device) wins over the browser's.
    if (session.email && choose(session.lang) !== lang()) { await useLang(choose(session.lang)); document.title = tx('home.title'); }
    // The account's exchanges: remembered on this device, like an opened link.
    for (const e of session?.exchanges || []) store.put(e.id, { name: e.name, ...(e.me ? { me: e.me } : {}), ...(e.admin ? { admin: e.admin } : {}) });
    for (const g of session?.groups || []) remember(g.exchanges);
    // An address #g=… that was not known here may be now: open it.
    const gid = new URLSearchParams(location.hash.slice(1)).get('g');
    if (gid && store.get().groups[gid]) { dispatchEvent(new HashChangeEvent('hashchange')); return; }
  }
  const s = session;
  // Logged in: start from one's groups.
  if (s?.email) { renderGroups(s); return; }
  // Not logged in yet, on a Pigeon linked to Potluck: log in, and that is all. No link to receive.
  if (s?.enabled && s.login) {
    app.innerHTML = top('', hero('home.pitch.potluck', 'home.point.many')) + `<main class="wrap narrow"><div class="card center">
      <h2>${h('home.login')}</h2>
      <p class="hint">${h('home.loginHint')}</p>
      <a class="btn big mt" href="${esc(loginUrl(s))}">${h('home.loginButton')}</a></div></main>${footer()}`;
    return;
  }
  const gs = Object.entries(store.get().groups);
  const account = s?.enabled && s.login ? (s.email
    ? `<p class="hint">${h('home.loggedInAs', { email: s.email })}</p>`
    : `<div class="card"><h2>${h('home.usePotluck')}</h2><p class="hint">${h('home.usePotluckHint')}</p><a class="btn mt" href="${esc(loginUrl(s))}">${h('home.loginButton')}</a></div>`) : '';
  const role = (g: { me?: string; admin?: string }) => h(g.me && g.admin ? 'home.role.both' : g.admin ? 'home.role.organizer' : 'home.role.participant');
  app.innerHTML = top(gs.length ? `<a class="l" href="#my-exchanges">${h('home.mine')}</a>` : '', hero('home.pitch.links', 'home.point.years')) + `
  <main class="wrap">
   <div class="cols">
    <form class="card" id="fNew" autocomplete="off">
      <h2>${h('home.organize')}</h2>
      <label class="f" for="gName">${h('home.groupName')}</label><input type="text" id="gName" placeholder="${h('home.groupNamePlaceholder')}" required maxlength="80">
      <label class="f" for="gOrg">${h('home.yourName')}</label><input type="text" id="gOrg" placeholder="${h('home.yourNamePlaceholder')}" required maxlength="60">
      <label class="chk" style="border:0;padding:8px 0 0"><input type="checkbox" id="gPlays" checked><span>${h('home.plays')}<small>${h('home.playsHint')}</small></span></label>
      <label class="f" for="gPeople">${h('home.others')}</label><textarea id="gPeople" placeholder="${h('home.othersPlaceholder')}"></textarea>
      <p class="hint">${h('home.othersHint')}</p>
      <div class="cols" style="gap:12px">
        <div><label class="f" for="gDate">${h('common.exchangeDate')}</label><input type="date" id="gDate"></div>
        <div><label class="f" for="gBudget">${h('common.budget')}</label><input type="text" id="gBudget" placeholder="${esc(formatMoney(lang(), 40))}" maxlength="30"></div>
      </div>
      <div class="cols" style="gap:12px">
        <div><label class="f" for="gTaxes">${h('budget.label.taxes')}</label>${taxesSelect('gTaxes', undefined, 'budget.opt.choose')}</div>
        <div><label class="f" for="gRegion">${h('budget.label.region')}</label>${regionSelect('gRegion', undefined, 'budget.opt.noneOrOther')}</div>
      </div>
      <p class="hint">${h('home.taxesHint')}</p>
      <p class="err" id="eNew" role="alert"></p>
      <button class="btn big" style="width:100%">${h('home.create')}</button>
    </form>
    <div class="stack">
      ${gs.length ? `<div class="card" id="my-exchanges"><h2>${h('home.mine')}</h2><div class="groups mt">${gs.map(([id, g]) => `<a href="#g=${esc(id)}">${esc(g.name || tx('home.unnamed'))}<span>${role(g)}</span></a>`).join('')}</div></div>` : ''}
      ${account}
      <div class="card"><h2>${h('home.how')}</h2>
       <ol style="padding-left:20px;margin:12px 0 0">
        <li>${h('home.how1')}</li>
        <li>${h('home.how2')}</li>
        <li>${h('home.how3')}</li>
        <li>${h('home.how4')}</li>
       </ol></div>
    </div>
   </div>
   <div class="feat">
    <div><h3>${h('home.feat.rules')}</h3><p>${h('home.feat.rulesText')}</p></div>
    <div><h3>${h('home.feat.changes')}</h3><p>${h('home.feat.changesText')}</p></div>
    <div><h3>${h('home.feat.secrets')}</h3><p>${h('home.feat.secretsText')}</p></div>
   </div>
  </main>${footer()}`;
  $('#fNew').addEventListener('submit', async e => {
    e.preventDefault();
    if (val('#gBudget').trim() && !val('#gTaxes')) { $('#eNew').textContent = tx('budget.askTaxes'); $<HTMLSelectElement>('#gTaxes').focus(); return; }
    const b = ((e as SubmitEvent).submitter || $('#fNew button')) as HTMLButtonElement; b.disabled = true; $('#eNew').textContent = '';
    try {
      const d = await api<CreateExchangeResponse>('POST', '/exchanges', {
        name: val('#gName'), organizer: val('#gOrg'), plays: $<HTMLInputElement>('#gPlays').checked,
        people: val('#gPeople').split(/\n|,/).map(s => s.trim()).filter(Boolean), date: val('#gDate') || null, budget: val('#gBudget'),
        taxes: val('#gTaxes') || undefined, taxRegion: val('#gRegion') || undefined
      });
      store.put(d.id, { name: d.name, admin: d.admin, me: d.me });
      go('admin=' + d.admin); toast(tx('home.toast.created'));
    } catch (err) { $('#eNew').textContent = (err as Error).message; b.disabled = false; }
  });
}
