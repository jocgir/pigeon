// Getting in: opening a personal invite (#invite=…) or the exchange's sign-up link (#join=…).
import { budgetShort } from '../../shared/budget.ts';
import type { JoinInfo, TokenResponse } from '../../shared/api.ts';
import { $, $$, val, esc, app, toast, fmtDate } from './dom.ts';
import { api } from './api.ts';
import { top, pigeon, fatal } from './layout.ts';
import { h, tx, lang } from './lang.ts';
import { viewMe } from './me.ts';

/** Opens the participant's space with their new personal link, welcoming them. */
const enter = (d: TokenResponse): void => { history.replaceState(null, '', '#me=' + d.token); viewMe(d.token, true, true); };

export async function claim(code: string): Promise<void> {
  app.innerHTML = top() + `<main class="wrap narrow center"><p>${h('join.opening')}</p></main>`;
  try { enter(await api<TokenResponse>('POST', '/claim', { invite: code })); }
  catch (e) { fatal((e as Error).message); }
}
export async function viewJoin(code: string): Promise<void> {
  let j: JoinInfo;
  try { j = await api<JoinInfo>('GET', '/join/' + encodeURIComponent(code)); } catch (e) { return fatal((e as Error).message); }
  document.title = j.name + ' · Pigeon';
  app.innerHTML = top() + `<main class="wrap narrow stack">
   <div class="card center"><div style="max-width:200px;margin:0 auto">${pigeon()}</div><p class="hint">${h('join.invited')}</p><h1 style="font-size:clamp(30px,6vw,44px)">${esc(j.name)}</h1>
   <div class="facts">${j.date ? `<span class="tag">${esc(fmtDate(j.date))}</span>` : ''}${j.budget ? `<span class="tag">${h('common.budgetOf', { budget: budgetShort(j.budget, j.rule || {}, lang(), tx) })}</span>` : ''}</div></div>
   ${j.unclaimed.length ? `<div class="card"><h2>${h('join.who')}</h2><p class="hint">${h('join.whoHint')}</p><div class="row mt">${j.unclaimed.map(p => `<button class="btn ghost" data-claim="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div></div>` : ''}
   ${j.drawn ? '' : `<form class="card" id="fJoin"><h2>${h(j.unclaimed.length ? 'join.notListed' : 'join.title')}</h2><label class="f" for="jName">${h('home.yourName')}</label><input type="text" id="jName" required maxlength="60"><p class="err" id="eJoin" role="alert"></p><button class="btn mt">${h('join.button')}</button></form>`}
  </main>`;
  const path = '/join/' + encodeURIComponent(code);
  $$<HTMLElement>('[data-claim]', app).forEach(b => b.onclick = async () => {
    try { enter(await api<TokenResponse>('POST', path, { claim: b.dataset.claim })); } catch (e) { toast((e as Error).message, 4000); }
  });
  ($('#fJoin') as HTMLElement | null)?.addEventListener('submit', async e => {
    e.preventDefault();
    try { enter(await api<TokenResponse>('POST', path, { name: val('#jName') })); } catch (err) { $('#eJoin').textContent = (err as Error).message; }
  });
}
