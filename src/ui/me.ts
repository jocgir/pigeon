// A participant's space: who they drew, the lists, their own list, exclusions and anonymous messages.
import { budgetLines, budgetShort, othersLocked } from '../../shared/budget.ts';
import type { MeView, Message, PublicGroup, AvoidResponse, TokenResponse } from '../../shared/api.ts';
import { $, $$, val, esc, app, store, toast, base, copy, fmtDate, daysTo, when, dayMonth, faces, jointMark, together } from './dom.ts';
import { api, type ApiError, type Auth } from './api.ts';
import { refreshSession } from './menu.ts';
import { top, pigeon, footer, fatal } from './layout.ts';
import { formatList, formatMoney } from 'descaps-common/i18n';
import { h, tx, lang } from './lang.ts';
import { wishList, mineList } from './wishes.ts';
import { sortable } from './sortable.ts';
import { childrenCard, giftNotices, giftsAsked, heldCard, onGiftClick, openPicker, pickRow } from './gifts.ts';
import { MAX_LINKS, type Wish } from '../../shared/api.ts';

let M: MeView | null = null,
  meTok: string | null = null;
/** The wish being edited in the form (null: the form adds a new one). */
let editing: Wish | null = null;
/** An imported picture has no address to show: the field stays empty, and empty keeps it. */
const imageField = (w: Wish): string => (w.image && !w.image.startsWith('/api/') ? w.image : '');
const auth = (): Auth => ({ me: meTok as string });
const reload = async (): Promise<void> => {
  M = await api<MeView>('GET', '/me', null, auth());
  renderMe();
};
/** After taking part together or separately: the personal link of my space from now on. */
const moveTo = async (d: TokenResponse): Promise<void> => {
  meTok = d.token;
  if (M) store.put(M.group.id, { me: d.token });
  await reload();
};

/** fromLink: opened from a #me=… link, which becomes #g=… ; welcome: just joined; gid: the exchange, known on this device. */
export async function viewMe(token: string, fromLink?: boolean, welcome?: boolean, gid?: string): Promise<void> {
  meTok = token;
  try {
    M = await api<MeView>('GET', '/me', null, { me: token });
  } catch (e) {
    // The link kept on this device stopped working (a couple joined or split, and each space changed): the account
    // knows the new one.
    const fresh =
      gid && (e as ApiError).code === 'access.meUnknown' ? (await refreshSession())?.exchanges.find(x => x.id === gid)?.me : null;
    if (fresh && fresh !== token) {
      store.put(gid as string, { me: fresh });
      return viewMe(fresh);
    }
    return fatal((e as Error).message);
  }
  store.put(M.group.id, { name: M.group.name, me: token });
  if (fromLink) history.replaceState(null, '', '#g=' + M.group.id);
  renderMe(welcome);
}
// Discretion: the name drawn is never shown unasked. One asks, confirms nobody is looking, and it shows;
// « Hide », or leaving the page, hides it again. Nothing is kept on the device.
let reveal: 'hidden' | 'asking' | 'shown' = 'hidden';
// The lists opened during the visit: everything folds back when one leaves the page or the tab.
const openLists = new Set<string>();
const hideName = (): void => {
  if (reveal !== 'hidden' || openLists.size) {
    reveal = 'hidden';
    openLists.clear();
    if (M) renderMe();
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hideName();
});
addEventListener('hashchange', () => {
  reveal = 'hidden';
  openLists.clear();
});

function renderMe(welcome?: boolean): void {
  const m = M as MeView,
    g = m.group,
    rec = m.recipient,
    d = daysTo(g.date);
  // Draw made elsewhere: each person already knows their name, no envelope to open.
  const manual = !!g.opts.manualDraw,
    drawn = g.drawn || manual;
  document.title = g.name + ' · Pigeon';
  const seen = !!rec; // their ideas and the messages stay under a neutral title: only the reveal box may show the name
  const recList = rec && m.lists.find(l => l.id === rec.id);
  // Every list, the drawn person's included: a missing list would give the drawn person away.
  // « Each person only sees the list of the person they drew »: the server only sends that one; showing it under its name would give it away.
  const others = g.opts.hideLists ? [] : m.lists;
  // Before the organizer's date, one reserves only in the list of the person one drew (above, under a neutral title).
  const locked = othersLocked(g.opts) ? dayMonth(g.opts.reserveFrom as string) : '';
  const saved = store.get().groups[g.id] || {};
  const drawnBy = tx('me.yourRecipient');
  app.innerHTML =
    top(saved.admin ? `<a class="btn sm gold" href="#admin=${esc(saved.admin)}">${h('groups.organize')}</a>` : '') +
    `
  <main class="wrap narrow stack">
   ${welcome ? `<div class="banner">${h('me.welcome', { name: m.me.name })}</div>` : ''}
   ${m.me.changed && rec ? `<div class="banner">${h('me.changed')}<button class="btn sm ghost" id="okChange">${h('me.gotIt')}</button></div>` : ''}
   <section>
    <p class="hint" style="margin:0">${h('me.hello', { name: m.me.name, n: g.count })}</p>
    <h1 style="font-size:clamp(30px,5vw,44px);margin-top:4px">${esc(g.name)}</h1>
   </section>
   ${!m.me.active ? `<div class="note">${h('me.notPlaying')}</div>` : ''}
   ${m.gifts ? giftsAsked(m.gifts) + giftNotices(m.gifts) : ''}
   ${coupleCard(m)}
   ${manual && !rec && m.me.active ? declareCard(m) : ''}
   ${
     drawn && rec
       ? (
           reveal === 'shown'
             ? `<div class="reveal"><small>${h('me.youDrew')}</small><div class="who open">${esc(rec.name)}</div>${together(rec) ? `<small>${h('me.drewCouple')}</small>` : ''}${facts(g, d)}<button class="btn sm ghost mt" id="bHide">${h('me.hide')}</button></div>`
             : reveal === 'asking'
               ? `<div class="reveal"><div class="env">${h('me.nobodyLooking')}</div><small>${h('me.bigName')}</small><div class="row mt" style="justify-content:center"><button class="btn gold" id="bShow">${h('me.show')}</button><button class="btn ghost" id="bHide">${h('common.cancel')}</button></div></div>`
               : `<button class="reveal closed" id="bReveal"><div style="max-width:160px;margin:0 auto">${pigeon()}</div><div class="env">${h(manual ? 'me.saved' : 'me.arrived')}</div><small>${h('me.tapToSee')}</small>${facts(g, d)}</button>`
         ) + (manual && !g.drawn ? `<p class="hint center">${h('me.declaredCount', { n: g.declared, total: g.count })}</p>` : '')
       : drawn
         ? ''
         : `<div class="reveal"><div style="max-width:160px;margin:0 auto">${pigeon()}</div><div class="env">${h('me.notDrawn')}</div><small>${h('me.notDrawnHint')}</small>${facts(g, d)}</div>`
   }
   ${budgetNote(g)}
   ${g.message ? `<div class="note"><b>${h('common.organizerNote')}</b><br>${esc(g.message).replace(/\n/g, '<br>')}</div>` : ''}

   ${rec && seen ? `<section class="card"><details class="lst" data-lst="drawn"><summary>${h('me.recipientIdeas')}<span class="tag">${h('me.ideas', { n: recList?.wishes.length || 0 })}</span></summary>${wishList(recList?.wishes || [], drawnBy, undefined, recList?.members)}</details></section>` : ''}

   ${drawn && rec && seen ? `<section class="card"><h2>${h('me.writeRecipient')}</h2><p class="hint">${h('me.writeRecipientHint')}</p>${chat(m.toRecipient, true, drawnBy)}<form class="row" data-to="recipient"><input type="text" maxlength="1000" placeholder="${h('me.yourMessage')}" style="flex:1" aria-label="${h('me.toRecipientLabel')}"><button class="btn">${h('me.send')}</button></form></section>` : ''}
   ${drawn && m.hasSanta ? `<section class="card"><h2>${h('me.santa')}</h2><p class="hint">${h('me.santaHint')}</p>${chat(m.fromSanta, false)}<form class="row" data-to="santa"><input type="text" maxlength="1000" placeholder="${h('me.writeSanta')}" style="flex:1" aria-label="${h('me.toSantaLabel')}"><button class="btn">${h('me.send')}</button></form></section>` : ''}

   <section class="card" id="mine"><h2>${h('me.myList')}</h2><p class="hint">${h('me.myListHint')}</p>
    ${mineList(m.mine, m.me.members)}
    ${m.gifts ? pickRow(m.gifts, m.me.id) : ''}
    <form id="fWish" class="mt" autocomplete="off">
     ${editing ? `<h3>${h('me.editing', { title: editing.title })}</h3>` : ''}
     <label class="f" for="wTitle">${h('me.idea')}</label><input type="text" id="wTitle" maxlength="140" placeholder="${h('me.ideaPlaceholder')}" required value="${esc(editing?.title || '')}">
     <label class="f" for="wLinks">${h('me.links', { max: MAX_LINKS })}</label><textarea id="wLinks" rows="2" style="min-height:60px" placeholder="${h('me.linksPlaceholder')}">${esc((editing?.links || []).map(l => l.url).join('\n'))}</textarea>
     <div class="cols" style="gap:12px"><div><label class="f" for="wImage">${h('me.image')}</label><input type="text" id="wImage" maxlength="600" placeholder="${editing?.image && !imageField(editing) ? h('me.imageImported') : 'https://…/image.jpg'}" inputmode="url" value="${esc(editing ? imageField(editing) : '')}"></div><div><label class="f" for="wPrice">${h('me.price')}</label><input type="text" id="wPrice" maxlength="30" placeholder="${esc(formatMoney(lang(), 25))}" value="${esc(editing?.price || '')}"></div></div>
     ${editing?.image ? `<label class="chk" style="border:0;padding:8px 0 0"><input type="checkbox" id="wNoImage"><span>${h('me.removeImage')}</span></label>` : ''}
     ${together(m.me) ? `<label class="f" for="wFor">${h('me.ideaFor')}</label><select id="wFor"><option value="">${h('me.ideaForBoth')}</option>${m.me.members.map(x => `<option value="${esc(x.id)}" ${editing?.for === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}
     <label class="f" for="wNote">${h('me.details')}</label><input type="text" id="wNote" maxlength="400" placeholder="${h('me.detailsPlaceholder')}" value="${esc(editing?.note || '')}">
     <div class="row mt"><button class="btn">${h(editing ? 'common.save' : 'me.addToList')}</button>${editing ? `<button type="button" class="btn ghost" id="wCancel">${h('common.cancel')}</button>` : ''}</div>
    </form>
   </section>

   ${m.gifts ? childrenCard(m.gifts) + heldCard(m.gifts) : ''}

   ${avoidCard(m)}

   ${others.length ? `<section class="card"><h2>${h('me.allLists')}</h2><p class="hint">${h('me.allListsHint')}${locked ? ' ' + h('me.allListsLocked', { date: locked }) : ''}</p>${others.map(l => `<details class="lst" data-lst="${esc(l.id)}"><summary>${faces(l)}${esc(l.name)}${jointMark(l)}<span class="tag">${h('me.ideas', { n: l.wishes.length })}</span></summary>${wishList(l.wishes, l.name, locked, l.members)}</details>`).join('')}</section>` : ''}

   ${
     g.potluck
       ? ''
       : `<section class="card"><h2>${h('me.otherDevice')}</h2><p class="hint">${h('me.otherDeviceHint')}</p>
    <div class="copy mt"><input type="text" readonly value="${esc(base() + '#me=' + meTok)}" aria-label="${h('me.personalLink')}"><button class="btn ghost" id="cpMe">${h('common.copy')}</button></div></section>`
   }
  </main>${footer()}`;

  const T = auth();
  // The lists stay folded; those opened stay open when the page is drawn again (after « I'll get it »).
  $$<HTMLDetailsElement>('details[data-lst]', app).forEach(d => {
    d.open = openLists.has(d.dataset.lst as string);
    d.ontoggle = () => {
      if (d.open) openLists.add(d.dataset.lst as string);
      else openLists.delete(d.dataset.lst as string);
    };
  });
  ($('#bReveal') as HTMLElement | null)?.addEventListener('click', () => {
    reveal = 'asking';
    renderMe();
  });
  ($('#bShow') as HTMLElement | null)?.addEventListener('click', () => {
    reveal = 'shown';
    renderMe();
  });
  ($('#bHide') as HTMLElement | null)?.addEventListener('click', hideName);
  ($('#okChange') as HTMLElement | null)?.addEventListener('click', async () => {
    await api('POST', '/me/seen-change', null, T).catch(() => {});
    m.me.changed = false;
    renderMe();
  });
  const cpMe = $('#cpMe') as HTMLElement | null;
  if (cpMe) cpMe.onclick = () => copy(base() + '#me=' + meTok);
  $$<HTMLFormElement>('form[data-to]', app).forEach(f =>
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const i = $<HTMLInputElement>('input', f);
      if (!i.value.trim()) return;
      try {
        await api('POST', '/me/messages', { to: f.dataset.to, body: i.value }, T);
        await reload();
        toast(tx('me.toast.sent'));
      } catch (err) {
        toast((err as Error).message, 4000);
      }
    }),
  );
  // My list: drag an idea to change the order.
  const wl = $('#mine .wl') as HTMLElement | null;
  if (wl)
    sortable(wl, 'li[data-wid]', ids => {
      m.mine = ids.map(id => m.mine.find(w => w.id === id)).filter(w => !!w);
      api('POST', '/me/wishes-order', { ids }, T).catch(err => toast(err.message));
    });
  $('#fWish').addEventListener('submit', async e => {
    e.preventDefault();
    const body: Record<string, unknown> = { title: val('#wTitle'), links: val('#wLinks'), price: val('#wPrice'), note: val('#wNote') };
    if (together(m.me)) body.for = val('#wFor') || null;
    const image = val('#wImage').trim();
    try {
      if (editing) {
        // What the owner saves is no longer « suggested ». The picture only changes if it is touched.
        body.confirm = true;
        if (($('#wNoImage') as HTMLInputElement | null)?.checked) body.image = null;
        else if (image !== imageField(editing)) body.image = image || (editing.image?.startsWith('/api/') ? undefined : null);
        if (body.image === undefined) delete body.image;
        await api('PATCH', `/me/wishes/${editing.id}`, body, T);
        editing = null;
        await reload();
        toast(tx('common.saved'));
      } else {
        if (image) body.image = image;
        await api('POST', '/me/wishes', body, T);
        await reload();
        ($('#wTitle') as HTMLElement | null)?.focus();
        toast(tx('me.toast.added'));
      }
    } catch (err) {
      toast((err as Error).message, 4000);
    }
  });
  ($('#wCancel') as HTMLElement | null)?.addEventListener('click', () => {
    editing = null;
    renderMe();
  });
  ($('#bTogether') as HTMLButtonElement | null)?.addEventListener('click', async e => {
    const b = e.currentTarget as HTMLButtonElement;
    b.disabled = true;
    try {
      await moveTo(await api<TokenResponse>('POST', '/me/together', null, T));
      toast(tx('me.couple.toastJoined'));
    } catch (err) {
      toast((err as Error).message, 4000);
      b.disabled = false;
    }
  });
  ($('#bSplit') as HTMLButtonElement | null)?.addEventListener('click', async e => {
    const b = e.currentTarget as HTMLButtonElement;
    if (!b.dataset.sure) {
      b.dataset.sure = '1';
      b.textContent = tx('common.confirm');
      return;
    }
    b.disabled = true;
    try {
      await moveTo(await api<TokenResponse>('POST', '/me/split', null, T));
      toast(tx('me.couple.toastSplit'));
    } catch (err) {
      toast((err as Error).message, 4000);
      b.disabled = false;
    }
  });
  $$('.chat', app).forEach(c => (c.scrollTop = c.scrollHeight));
  renderAvoid(m);
  const fDeclare = $('#fDeclare') as HTMLFormElement | null;
  fDeclare?.addEventListener('submit', async e => {
    e.preventDefault();
    const sel = $<HTMLSelectElement>('select', fDeclare),
      b = $<HTMLButtonElement>('button', fDeclare),
      err = $('.err', fDeclare);
    const who = sel.selectedOptions[0]?.textContent || '';
    if (!sel.value) {
      err.textContent = tx('me.declareChoose');
      return;
    }
    if (b.dataset.sure !== sel.value) {
      b.dataset.sure = sel.value;
      b.textContent = tx('me.declareConfirm', { name: who });
      err.textContent = '';
      return;
    }
    b.disabled = true;
    try {
      await api('PUT', '/me/draw', { receiver: sel.value }, T);
      await reload();
      toast(tx('me.toast.declared'));
    } catch (x) {
      err.textContent = (x as Error).message;
      b.disabled = false;
      delete b.dataset.sure;
      b.textContent = tx('me.declareButton');
    }
  });
  ($('#fAvoid') as HTMLElement | null)?.addEventListener('change', async e => {
    const boxes = $$<HTMLInputElement>('#fAvoid input[type=checkbox]', app);
    const ids = boxes.filter(c => c.checked).map(c => c.value);
    if (ids.length > m.me.maxAvoid) {
      (e.target as HTMLInputElement).checked = false;
      return toast(tx('me.avoidMax', { n: m.me.maxAvoid }));
    }
    boxes.forEach(c => (c.disabled = true));
    try {
      const d = await api<AvoidResponse>('PUT', '/me/avoid', { ids }, T);
      m.me.avoid = d.avoid;
      toast(tx('me.toast.avoid'));
    } catch (err) {
      toast((err as Error).message, 4000);
    }
    renderAvoid(m);
  });
}
/** Taking part as a couple: offered while my partner takes part on their own; once together, said, and undone. */
function coupleCard(m: MeView): string {
  if (together(m.me))
    return `<div class="note">${h('me.couple.together', { name: m.me.name })}${m.me.canSplit ? ` <button class="btn sm ghost" id="bSplit">${h('me.couple.split')}</button>` : ''}</div>`;
  if (!m.me.partner) return '';
  return `<section class="card"><h2>${h('me.couple.title')} 👫</h2><p class="hint">${h('me.couple.hint', { name: m.me.partner })}</p>
   <button class="btn mt" id="bTogether">${h('me.couple.join')}</button></section>`;
}
/** Draw made elsewhere: « Whom did you draw? », once. */
function declareCard(m: MeView): string {
  const cand = m.people.filter(p => p.id !== m.me.id);
  return `<form class="card" id="fDeclare"><h2>${h('me.declareTitle')}</h2>
   <p class="hint">${h('me.declareHint')}</p>
   <label class="f" for="dWho">${h('me.iDrew')}</label><select id="dWho"><option value="">${h('budget.opt.choose')}</option>${cand.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>
   <p class="err" role="alert"></p>
   <button class="btn mt">${h('me.declareButton')}</button></form>`;
}
function avoidCard(m: MeView): string {
  const g = m.group;
  if (g.opts.selfExcl === false || g.opts.manualDraw || !m.me.active) return '';
  const cand = m.people.filter(p => p.id !== m.me.id);
  if (!cand.length) return '';
  const names = m.me.avoid.map(id => cand.find(p => p.id === id)?.name || '?');
  return `<section class="card" id="avoid"><h2>${h('me.avoidTitle')}</h2>
   <p class="hint">${h('me.avoidHint')}${g.drawn ? '' : ' ' + h('me.avoidLocksHint')}</p>
   ${g.drawn ? '' : `<div class="note mt">${h('me.avoidModeration')}</div>`}
   ${
     g.drawn
       ? `<p class="note mt">${m.me.avoid.length ? h('me.avoidKept', { names: formatList(lang(), names) }) : h('me.avoidNone')}</p>`
       : `<form id="fAvoid" class="mt">${cand.map(p => `<label class="chk"><input type="checkbox" value="${esc(p.id)}"><span>${esc(p.name)}</span></label>`).join('')}</form><p class="hint" id="avoidCount" aria-live="polite"></p>`
   }
  </section>`;
}
function renderAvoid(m: MeView): void {
  const boxes = $$<HTMLInputElement>('#fAvoid input[type=checkbox]', app);
  const n = m.me.avoid.length;
  boxes.forEach(c => {
    c.checked = m.me.avoid.includes(c.value);
    c.disabled = !c.checked && n >= m.me.maxAvoid;
  });
  const el = $('#avoidCount') as HTMLElement | null;
  if (!el) return;
  el.className = n > 2 ? 'banner mt' : 'hint';
  el.textContent =
    n > 2
      ? tx('me.avoidMany', { n, total: boxes.length })
      : n
        ? tx('me.avoidCount', { n }) + (n >= m.me.maxAvoid ? ' ' + tx('me.avoidIsMax') : '')
        : tx('me.avoidZero', { max: m.me.maxAvoid });
}
/** The budget, always in sight: what it includes, and the other amount as a guide. */
function budgetNote(g: PublicGroup): string {
  const b = budgetLines(g.budget, g.opts, lang(), tx);
  return b ? `<div class="note"><b>${h('me.budget', { budget: b.main })}</b>${b.guide ? `<br>${esc(b.guide)}` : ''}</div>` : '';
}
/** Budget and countdown, under the name drawn. */
function facts(g: PublicGroup, d: number | null): string {
  const f: string[] = [];
  if (g.budget) f.push(h('common.budgetOf', { budget: budgetShort(g.budget, g.opts, lang(), tx) }));
  if (g.date && d !== null)
    f.push(
      d > 1 ? h('me.inDays', { n: d, date: fmtDate(g.date) }) : d === 1 ? h('me.tomorrow') : d === 0 ? h('me.today') : esc(fmtDate(g.date)),
    );
  return f.length ? `<div class="facts">${f.map(x => `<span>${x}</span>`).join('')}</div>` : '';
}
/** A message thread. iAmGiver: the thread with the person I drew (named recipient), else with my secret Santa. */
function chat(ms: Message[], iAmGiver: boolean, recipient?: string): string {
  if (!ms.length) return `<p class="empty">${h('me.noMessage')}</p>`;
  return `<div class="chat">${ms
    .map(x => {
      const mine = iAmGiver ? x.from_giver : !x.from_giver;
      return `<div class="msg ${mine ? 'me' : ''}">${esc(x.body)}<time>${mine ? h('me.you') : iAmGiver ? esc(recipient) : h('me.secretSanta')} · ${esc(when(x.at))}</time></div>`;
    })
    .join('')}</div>`;
}
/** Clicks in a participant's space: reserving an idea, deleting or moving one of mine. Registered once (main.ts). */
export async function onMeClick(e: MouseEvent): Promise<void> {
  if (!M || !meTok) return;
  const T = auth(),
    t = e.target as Element;
  const r = t.closest<HTMLElement>('[data-reserve]');
  if (r) {
    try {
      await api('POST', `/wishes/${r.dataset.reserve}/reserve`, null, T);
      await reload();
    } catch (err) {
      toast((err as Error).message, 4000);
    }
    return;
  }
  const pick = t.closest<HTMLElement>('[data-pick]')?.dataset.pick;
  if (pick) {
    // The picker takes the page's place: nothing stays open behind it, so hiding the name does not draw over it.
    reveal = 'hidden';
    openLists.clear();
    await openPicker(M, pick, T, async changed => {
      if (changed) await reload();
      else renderMe();
      $('#mine').scrollIntoView({ block: 'start' });
    }).catch(err => toast(err.message, 4000));
    return;
  }
  if (await onGiftClick(t, T, reload)) return;
  const li = t.closest<HTMLElement>('[data-wid]');
  if (!li) return;
  const wid = li.dataset.wid as string;
  if (t.closest('[data-editw]')) {
    editing = M.mine.find(w => w.id === wid) || null;
    renderMe();
    $('#fWish').scrollIntoView({ behavior: 'smooth', block: 'center' });
    ($('#wTitle') as HTMLElement | null)?.focus({ preventScroll: true });
    return;
  }
  if (t.closest('[data-okw]')) {
    await api('PATCH', `/me/wishes/${wid}`, { confirm: true }, T).catch(err => toast(err.message));
    await reload();
    toast(tx('me.toast.thanks'));
    return;
  }
  if (t.closest('[data-delw]')) {
    // The ✕ is small and next to the ✏️: a finger touches it by mistake. Ask before deleting.
    const w = M.mine.find(x => x.id === wid);
    if (!confirm(tx(w?.gift ? 'gifts.confirmUnpick' : 'me.confirmDelete', { title: w?.title || tx('me.thisIdea') }))) return;
    await api('DELETE', `/me/wishes/${wid}`, null, T).catch(err => toast(err.message));
    await reload();
    return;
  }
}
