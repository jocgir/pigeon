// The organizer's space: participants and their links, sign-up link, draw rules, details, next edition.
import { REGIONS, budgetLines, cleanRule, type BudgetRule } from '../../shared/budget.ts';
import { formatMoney, formatNumber } from 'descaps-common/i18n';
import type { AdminView, AdminPerson } from '../../shared/api.ts';
import { $, $$, val, esc, app, store, toast, base, copy, share, lastSeen, faces, jointMark, together } from './dom.ts';
import { api, type Auth } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { h, tx, lang } from './lang.ts';
import { taxesSelect, regionSelect } from './budget.ts';

/** The organizer's view, with the organizer link it was loaded with. */
let A: AdminView & { token: string };

export async function viewAdmin(token: string): Promise<void> {
  try {
    A = { ...(await api<AdminView>('GET', '/admin', null, { admin: token })), token };
  } catch (e) {
    return fatal((e as Error).message);
  }
  const me = A.people.find(p => p.is_admin);
  store.put(A.group.id, { name: A.group.name, admin: token, ...(me?.token ? { me: me.token } : {}) });
  renderAdmin();
}
/** A button that asks once more before acting: returns true on the second click. */
function sure(b: HTMLElement, text: string): boolean {
  if (b.dataset.sure) return true;
  b.dataset.sure = '1';
  b.textContent = text;
  return false;
}
function renderAdmin(note?: string | null): void {
  const g = A.group,
    P = A.people,
    act = P.filter(p => p.active),
    joined = act.filter(p => p.joined).length;
  document.title = g.name + ' · Pigeon';
  const step = g.drawn ? 3 : act.length >= 3 ? 2 : 1;
  const inviteMsg = (p: AdminPerson) => tx('admin.inviteMsg', { name: p.name, exchange: g.name });
  const me = P.find(p => p.is_admin);
  const lock = g.drawn ? 'disabled' : '';
  const manual = !!g.opts.manualDraw;
  // Exchange of a group: everyone gets in by logging in. No link to send, copy or replace.
  const grp = g.potluck;
  // Exchange of a group: each person's couple and families, as they are in the group (read in Potluck, never copied).
  const famName = new Map((A.families || []).map(f => [f.id, f.name]));
  const ties = (p: AdminPerson) => {
    const t = [p.partner ? h('admin.couple', { name: p.partner }) : '', ...(p.families || []).map(f => esc(famName.get(f) || ''))].filter(
      Boolean,
    );
    return t.length ? `<small class="ties">${t.join(' · ')}</small>` : '';
  };
  const tag = (style: string, text: string) => `<span class="tag ${style}" style="font-size:14px;padding:6px 12px">${text}</span>`;
  app.innerHTML =
    top(`<a class="btn sm gold" href="#g=${esc(g.id)}" id="toMe">${h('admin.mySpace')}</a>`) +
    `
  <main class="wrap narrow stack">
   <section>
    <p class="hint" style="margin:0">${h('admin.kicker', { n: g.edition })}</p>
    <h1 style="font-size:clamp(30px,5vw,44px);margin-top:4px">${esc(g.name)}</h1>
    <div class="steps"><div class="${step > 1 ? 'done' : 'on'}"><b>1</b>${h(grp ? 'admin.step.people' : 'admin.step.invite')}</div><div class="${step === 2 ? 'on' : step > 2 ? 'done' : ''}"><b>2</b>${h('admin.step.draw')}</div><div class="${step === 3 ? 'on' : ''}"><b>3</b>${h('admin.step.exchange')}</div></div>
   </section>
   ${note ? `<div class="banner" role="status">${esc(note)}</div>` : ''}
   <section class="card">
    <div class="row"><h2 style="margin-right:auto">${h('admin.people', { n: act.length })}</h2><span class="tag ${joined === act.length ? 'ok' : 'wait'}">${h(grp ? 'admin.joinedLogin' : 'admin.joinedLink', { n: joined, total: act.length })}</span></div>
    <p class="hint">${h(grp ? 'admin.peopleHint.group' : 'admin.peopleHint.links')}</p>
    <ul class="ppl mt">${P.map(
      p => `<li data-id="${esc(p.id)}">
      <div class="pn">${faces(p)}<span class="nm">${esc(p.name)}${jointMark(p)}${p.is_admin ? ` <span class="tag">${h('admin.you')}</span>` : ''}${!p.active ? ` <span class="tag">${h('admin.notPlaying')}</span>` : ''}${grp ? ties(p) : ''}</span>
       ${p.is_admin || !p.active ? '' : p.joined || p.seen ? `<span class="tag ok" ${p.seen ? `title="${h('admin.lastLogin', { when: lastSeen(p.seen) })}"` : ''}>${p.seen ? h('common.seen', { when: lastSeen(p.seen) }) : h(grp ? 'admin.loggedIn' : 'admin.joined')}${p.wishes ? ' · ' + h('admin.ideas', { n: p.wishes }) : ''}</span>` : `<span class="tag wait">${h(grp ? 'common.neverLoggedIn' : 'admin.linkNotOpened')}</span>`}
       ${manual && p.active ? (p.declared ? `<span class="tag ok">${h('admin.declared')}</span>` : `<span class="tag wait">${h('admin.notDeclared')}</span>`) : ''}
       ${!grp && !p.is_admin && p.invite ? `<button class="btn sm" data-act="share">${h('admin.sendLink')}</button>` : ''}
       <button class="ib" data-act="more" aria-label="${h('admin.settingsOf', { name: p.name })}" aria-expanded="false">⋯</button>
      </div>
      <div class="more" hidden>
       ${
         grp
           ? ''
           : `<div><label for="sp-${esc(p.id)}">${h('admin.spouse')}</label><select id="sp-${esc(p.id)}" data-act="spouse" ${lock}><option value="">${h('admin.spouseNone')}</option>${P.filter(
               q => q.id !== p.id,
             )
               .map(q => `<option value="${esc(q.id)}" ${p.spouse === q.id ? 'selected' : ''}>${esc(q.name)}</option>`)
               .join('')}</select></div>
       <div><label for="ex-${esc(p.id)}">${h('admin.exclGroup')}</label><input type="text" id="ex-${esc(p.id)}" data-act="excl" value="${esc(p.excl || '')}" placeholder="${h('admin.exclPlaceholder')}" maxlength="40" ${lock}></div>`
       }
       ${grp && !p.members.length && A.candidates?.length ? `<div><label for="ln-${esc(p.id)}">${h('admin.linkMember')}</label><select id="ln-${esc(p.id)}" data-act="link"><option value="">${h('budget.opt.choose')}</option>${A.candidates.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></div>` : ''}
       <div class="row">
        <label class="chk" style="border:0;padding:0;align-items:center"><input type="checkbox" data-act="active" ${p.active ? 'checked' : ''}><span>${h('admin.plays')}</span></label>
        ${p.together ? `<button class="btn sm ghost" data-act="together" title="${h('admin.togetherTitle')}">👫 ${h('admin.together', { name: p.together.name })}</button>` : ''}
        ${together(p) && !g.drawn ? `<button class="btn sm ghost" data-act="split">${h('admin.split')}</button>` : ''}
        ${!grp && !p.is_admin && p.invite ? `<button class="btn sm ghost" data-act="copy">${h('admin.copyLink')}</button>` : ''}
        ${manual && p.declared ? `<button class="btn sm ghost" data-act="undeclare" title="${h('admin.undeclareTitle')}">${h('admin.undeclare')}</button>` : ''}
        ${!p.is_admin ? `${grp ? '' : `<button class="btn sm ghost" data-act="reinvite" title="${h('admin.reinviteTitle')}">${h('admin.reinvite')}</button>`}<button class="btn sm ghost" data-act="del">${h('admin.remove')}</button>` : ''}
       </div>
       ${g.drawn && !grp ? `<p class="hint" style="grid-column:1/-1">${h('admin.tiesLocked')}</p>` : ''}
      </div>
     </li>`,
    ).join('')}</ul>
    ${
      grp
        ? A.candidates?.length
          ? `<form class="row mt" id="fAdd"><select id="addMember" style="flex:1;min-width:180px"><option value="">${h('admin.addMember')}</option>${A.candidates.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select><button class="btn">${h('common.add')}</button></form>`
          : `<p class="hint mt">${h('admin.allMembersIn')}</p>`
        : `<form class="row mt" id="fAdd"><input type="text" id="addName" placeholder="${h('admin.addName')}" maxlength="60" style="flex:1;min-width:180px"><button class="btn">${h('common.add')}</button></form>`
    }
    ${g.drawn ? `<p class="hint">${h('admin.changeOne')}</p>` : ''}
   </section>

   ${
     grp
       ? ''
       : `<section class="card">
    <h2>${h('admin.joinLink')}</h2>
    <p class="hint">${h('admin.joinHint', { drawn: g.drawn ? 'yes' : 'no' })}</p>
    <div class="copy mt"><input type="text" readonly value="${esc(base() + '#join=' + g.join_code)}" aria-label="${h('admin.joinLink')}"><button class="btn ghost" id="cpJoin">${h('common.copy')}</button></div>
    <label class="chk mt" style="border:0;padding:6px 0 0"><input type="checkbox" id="oJoin" ${g.opts.openJoin !== false ? 'checked' : ''}><span>${h('admin.openJoin')}</span></label>
   </section>`
   }

   <section class="card">
    <h2>${h('admin.drawTitle')}</h2>
    <label class="chk"><input type="checkbox" data-opt="manualDraw" ${manual ? 'checked' : ''} ${lock}><span>${h('common.opt.manual')}<small>${h('admin.opt.manualHint')}</small></span></label>
    ${
      manual
        ? ''
        : `<label class="chk"><input type="checkbox" data-opt="noSpouse" ${g.opts.noSpouse !== false ? 'checked' : ''} ${lock}><span>${h('admin.opt.noSpouse')}<small>${h(grp ? 'admin.opt.noSpouseHint.group' : 'admin.opt.noSpouseHint.links')}</small></span></label>
    ${
      grp && A.families?.length
        ? `<fieldset class="fams"><legend>${h('common.familiesLegend')}</legend>
      ${A.families
        .map(
          f =>
            `<label class="chk"><input type="checkbox" data-fam="${esc(f.id)}" ${(g.opts.families || []).includes(f.id) ? 'checked' : ''} ${lock}><span>${esc(f.name)}<small>${
              esc(
                P.filter(p => p.active && p.families?.includes(f.id))
                  .map(p => (together(p) ? p.name : p.name.split(' ')[0]))
                  .join(', '),
              ) || h('admin.noParticipant')
            }</small></span></label>`,
        )
        .join('')}
      <p class="hint">${h('admin.familiesHint')}</p></fieldset>`
        : ''
    }
    <label class="chk"><input type="checkbox" data-opt="noMutual" ${g.opts.noMutual ? 'checked' : ''} ${lock}><span>${h('common.opt.noMutual')}<small>${h('admin.opt.noMutualHint')}</small></span></label>
    <label class="chk"><input type="checkbox" data-opt="noRepeat" ${g.opts.noRepeat !== false ? 'checked' : ''} ${lock}><span>${h('admin.opt.noRepeat')}<small>${h('admin.opt.noRepeatHint')}</small></span></label>
    <label class="chk"><input type="checkbox" data-opt="selfExcl" ${g.opts.selfExcl !== false ? 'checked' : ''} ${lock}><span>${h('admin.opt.selfExcl')}<small>${h('admin.opt.selfExclHint')}${g.opts.selfExcl !== false ? ' ' + (g.avoidCount ? h('admin.avoidCount', { n: g.avoidCount }) : h('admin.avoidNone')) : ''}</small></span></label>
`
    }
    <label class="chk"><input type="checkbox" data-opt="hideLists" ${g.opts.hideLists ? 'checked' : ''}><span>${h('admin.opt.hideLists')}<small>${h('admin.opt.hideListsHint')}</small></span></label>
    <p class="hint">${h('admin.settingsPrivate')}</p>
    <div class="row mt">${
      manual
        ? g.drawn
          ? `${tag('ok', h('admin.complete'))}<span class="hint">${h('admin.completeHint')}</span><button class="btn ghost" id="bCancel">${h('admin.clearAnswers')}</button>`
          : `${tag(g.declared ? 'ok' : 'wait', h('admin.declaredCount', { n: g.declared, total: act.length }))}${g.declared ? `<button class="btn ghost" id="bCancel">${h('admin.clearAnswers')}</button>` : ''}`
        : g.drawn
          ? `${tag('ok', h('admin.drawn'))}<button class="btn ghost" id="bRedo">${h('admin.redo')}</button><button class="btn ghost" id="bCancel">${h('admin.cancel')}</button>`
          : `<button class="btn big gold" id="bDraw" ${act.length < 3 ? 'disabled' : ''}>${h('admin.draw')}</button>${act.length < 3 ? `<span class="hint">${h('admin.needThree')}</span>` : joined < act.length ? `<span class="hint">${h('admin.notJoined', { n: act.length - joined })}</span>` : ''}`
    }</div>
    <p class="err" id="eDraw" role="alert"></p>
   </section>

   <form class="card" id="fSet">
    <h2>${h('admin.details')}</h2>
    <label class="f" for="sName">${h('admin.exchangeName')}</label><input type="text" id="sName" value="${esc(g.name)}" maxlength="80">
    <div class="cols" style="gap:12px"><div><label class="f" for="sDate">${h('common.date')}</label><input type="date" id="sDate" value="${esc(g.date || '')}"></div><div><label class="f" for="sBudget">${h('common.budget')}</label><input type="text" id="sBudget" value="${esc(g.budget || '')}" placeholder="${esc(formatMoney(lang(), 40))}" maxlength="30"></div></div>
    <div class="cols" style="gap:12px">
     <div><label class="f" for="sTaxes">${h('budget.label.taxes')}</label>${taxesSelect('sTaxes', g.opts.taxes, 'budget.opt.none', true)}</div>
     <div><label class="f" for="sRegion">${h('budget.label.region')}</label>${regionSelect('sRegion', g.opts.taxRegion, 'budget.opt.otherRate')}</div>
    </div>
    <div id="sRateRow" ${g.opts.taxRegion ? 'hidden' : ''}><label class="f" for="sRate">${h('budget.label.rate')}</label><input type="text" id="sRate" inputmode="decimal" maxlength="6" placeholder="${h('budget.ratePlaceholder', { rate: formatNumber(lang(), 8.875) })}" value="${g.opts.taxRegion || !g.opts.taxRate ? '' : esc(formatNumber(lang(), g.opts.taxRate, { maximumFractionDigits: 3, useGrouping: false }))}"></div>
    <p class="hint" id="sBudgetHint"></p>
    <label class="f" for="sReserve">${h('common.reserveFrom')}</label><input type="date" id="sReserve" value="${esc(g.opts.reserveFrom || '')}">
    <p class="hint">${h('common.reserveFromHint')}</p>
    <label class="f" for="sMsg">${h('common.organizerNote')}</label><textarea id="sMsg" maxlength="500" placeholder="${h('admin.messagePlaceholder')}">${esc(g.message || '')}</textarea>
    <div class="row mt"><button class="btn">${h('common.save')}</button></div>
   </form>

   ${g.drawn ? `<section class="card"><h2>${h('admin.nextYear')}</h2><p class="hint">${h('admin.nextYearHint')}</p><button class="btn ghost mt" id="bEdition">${h('admin.startEdition', { n: g.edition + 1 })}</button></section>` : ''}

   ${
     grp
       ? ''
       : `<section class="card"><h2>${h('admin.adminLink')}</h2><p class="hint">${h('admin.adminLinkHint')}</p>
    <div class="copy mt"><input type="text" readonly value="${esc(base() + '#admin=' + A.token)}" aria-label="${h('admin.adminLinkLabel')}"><button class="btn ghost" id="cpAdmin">${h('common.copy')}</button></div></section>`
   }

   <details class="card danger"><summary><h2 style="display:inline">${h('admin.deleteTitle')}</h2></summary>
    <form id="fDelete" autocomplete="off">
     <p class="hint">${h('admin.deleteHint')}</p>
     <label class="f" for="dName">${h('admin.deleteLabel', { name: g.name })}</label><input type="text" id="dName" maxlength="80">
     <p class="err" id="eDelete" role="alert"></p>
     <button class="btn danger mt">${h('admin.deleteButton')}</button>
    </form></details>
  </main>${footer()}`;

  const T: Auth = { admin: A.token };
  // Calls the API, then draws the new view it returns (with its note about the draw, if any).
  const run = async (fn: () => Promise<AdminView>, errEl?: HTMLElement): Promise<void> => {
    try {
      const d = await fn();
      if (d?.group) {
        A = { ...d, token: A.token };
        renderAdmin(d.note);
      }
    } catch (e) {
      if (errEl) errEl.textContent = (e as Error).message;
      else toast((e as Error).message, 4000);
    }
  };
  const ppl = $('.ppl', app);
  ppl.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!b) return;
    const li = b.closest('li') as HTMLElement,
      p = A.people.find(x => x.id === li.dataset.id) as AdminPerson;
    const link = p.invite ? base() + '#invite=' + p.invite : '';
    if (b.dataset.act === 'more') {
      const m = $('.more', li);
      m.hidden = !m.hidden;
      b.setAttribute('aria-expanded', String(!m.hidden));
    }
    if (b.dataset.act === 'share') void share(inviteMsg(p), link, 'Pigeon');
    if (b.dataset.act === 'copy') void copy(link);
    if (b.dataset.act === 'reinvite')
      void run(() => api('POST', `/admin/people/${p.id}/invite`, null, T)).then(() => toast(tx('admin.toast.reinvited', { name: p.name })));
    if (b.dataset.act === 'del' && sure(b, tx('common.confirm'))) void run(() => api('DELETE', `/admin/people/${p.id}`, null, T));
    if (b.dataset.act === 'together' && p.together)
      void run(() => api('POST', `/admin/people/${p.id}/members`, { member: p.together?.member }, T));
    if (b.dataset.act === 'split' && sure(b, tx('common.confirm'))) void run(() => api('POST', `/admin/people/${p.id}/split`, null, T));
    if (b.dataset.act === 'undeclare' && sure(b, tx('admin.confirmUndeclare')))
      void run(() => api('POST', `/admin/people/${p.id}/undeclare`, null, T)).then(() =>
        toast(tx('admin.toast.undeclared', { name: p.name })),
      );
  });
  ppl.addEventListener('change', e => {
    const el = e.target as HTMLInputElement,
      li = el.closest('li');
    if (!li) return;
    const id = li.dataset.id as string;
    const k = el.dataset.act;
    if (!k) return;
    // Linking someone imported as one entry (a couple) to the members they are, one at a time.
    if (k === 'link') {
      if (el.value)
        void run(() => api('POST', `/admin/people/${id}/members`, { member: el.value }, T)).then(() => {
          const l = $(`li[data-id="${CSS.escape(id)}"]`, app);
          if (l) $('.more', l).hidden = false;
        });
      return;
    }
    const body =
      k === 'spouse' ? { spouse: el.value || null } : k === 'excl' ? { excl: el.value } : k === 'active' ? { active: el.checked } : null;
    // After a change, the person's settings stay open.
    if (body)
      void run(() => api('PATCH', `/admin/people/${id}`, body, T)).then(() => {
        const l = $(`li[data-id="${CSS.escape(id)}"]`, app);
        if (l && k !== 'active') $('.more', l).hidden = false;
      });
  });
  $('#fAdd')?.addEventListener('submit', e => {
    e.preventDefault();
    if (grp) {
      const m = val('#addMember');
      if (m) void run(() => api('POST', '/admin/people', { member: m }, T));
      return;
    }
    const n = val('#addName').trim();
    if (n) void run(() => api('POST', '/admin/people', { name: n }, T));
  });
  const cpJoin = $('#cpJoin') as HTMLElement | null;
  if (cpJoin) cpJoin.onclick = () => copy(base() + '#join=' + g.join_code);
  const cpAdmin = $('#cpAdmin') as HTMLElement | null;
  if (cpAdmin) cpAdmin.onclick = () => copy(base() + '#admin=' + A.token);
  const oJoin = $('#oJoin') as HTMLInputElement | null;
  if (oJoin) oJoin.onchange = e => run(() => api('PATCH', '/admin', { opts: { openJoin: (e.target as HTMLInputElement).checked } }, T));
  $$<HTMLInputElement>('[data-fam]', app).forEach(
    c =>
      (c.onchange = () =>
        run(() =>
          api(
            'PATCH',
            '/admin',
            {
              opts: {
                families: $$<HTMLInputElement>('[data-fam]', app)
                  .filter(x => x.checked)
                  .map(x => x.dataset.fam),
              },
            },
            T,
          ),
        )),
  );
  $$<HTMLInputElement>('[data-opt]', app).forEach(
    c =>
      (c.onchange = () => {
        // Going back to a draw by Pigeon clears the answers already given.
        if (c.dataset.opt === 'manualDraw' && !c.checked && g.declared && !confirm(tx('admin.confirmSwitch', { n: g.declared }))) {
          c.checked = true;
          return;
        }
        void run(() => api('PATCH', '/admin', { opts: { [c.dataset.opt as string]: c.checked } }, T));
      }),
  );
  $('#fSet').addEventListener('submit', e => {
    e.preventDefault();
    void run(() =>
      api(
        'PATCH',
        '/admin',
        {
          name: val('#sName'),
          date: val('#sDate') || null,
          budget: val('#sBudget'),
          message: val('#sMsg'),
          opts: { ...budgetRule(), reserveFrom: val('#sReserve') || null },
        },
        T,
      ),
    ).then(() => toast(tx('common.saved')));
  });
  // The budget as participants will read it, as it is set.
  // null rather than nothing: « No details » or « Other » must clear the previous setting too.
  const budgetRule = (): Record<keyof BudgetRule, string | number | null> => {
    const region = REGIONS.find(r => r.code === val('#sRegion'));
    return {
      taxes: val('#sTaxes') || null,
      taxRegion: region?.code ?? null,
      taxRate: region ? region.rate : Number(val('#sRate').replace(',', '.')) || null,
    };
  };
  const preview = () => {
    $('#sRateRow').hidden = !!val('#sRegion');
    const b = budgetLines(val('#sBudget'), cleanRule(budgetRule()), lang(), tx);
    $('#sBudgetHint').textContent = b ? tx('budget.preview', { main: b.main, guide: b.guide }).trim() : '';
  };
  ['#sBudget', '#sTaxes', '#sRegion', '#sRate'].forEach(s => $(s).addEventListener('input', preview));
  preview();
  const draw = (b: HTMLButtonElement) => {
    b.disabled = true;
    void run(() => api('POST', '/admin/draw', null, T), $('#eDraw')).then(() => {
      if (A.group.drawn) toast(tx('admin.toast.drawn'), 3500);
      b.disabled = false;
    });
  };
  const btn = (s: string) => $<HTMLButtonElement>(s) as HTMLButtonElement | null;
  const bDraw = btn('#bDraw');
  if (bDraw) bDraw.onclick = () => draw(bDraw);
  const bRedo = btn('#bRedo');
  if (bRedo)
    bRedo.onclick = () => {
      if (sure(bRedo, tx('admin.confirmRedo'))) draw(bRedo);
    };
  const bCancel = btn('#bCancel');
  if (bCancel)
    bCancel.onclick = () => {
      if (sure(bCancel, tx(manual ? 'admin.confirmClear' : 'admin.confirmCancel'))) void run(() => api('DELETE', '/admin/draw', null, T));
    };
  const bEdition = btn('#bEdition');
  if (bEdition)
    bEdition.onclick = () => {
      if (sure(bEdition, tx('admin.confirmEdition')))
        void run(() => api('POST', '/admin/edition', null, T)).then(() => toast(tx('admin.toast.edition')));
    };
  if (!me?.token) $('#toMe').remove();
  $('#fDelete').addEventListener('submit', async e => {
    e.preventDefault();
    const b = $<HTMLButtonElement>('#fDelete button');
    b.disabled = true;
    $('#eDelete').textContent = '';
    try {
      await api('POST', '/admin/delete', { confirm: val('#dName') }, T);
      const s = store.get();
      delete s.groups[g.id];
      store.set(s); // this device forgets the exchange
      location.hash = '';
      toast(tx('admin.toast.deleted', { name: g.name }));
    } catch (err) {
      $('#eDelete').textContent = (err as Error).message;
      b.disabled = false;
    }
  });
}
