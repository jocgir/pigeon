// Getting in: opening a personal invite (#invite=…) or the group's sign-up link (#join=…).
import { budgetShort } from '../../shared/budget.ts';
import type { JoinInfo, TokenResponse } from '../../shared/api.ts';
import { $, $$, val, esc, app, toast, fmtDate } from './dom.ts';
import { api } from './api.ts';
import { top, PIGEON, fatal } from './layout.ts';
import { viewMe } from './me.ts';

/** Opens the participant's space with their new personal link, welcoming them. */
const enter = (d: TokenResponse): void => { history.replaceState(null, '', '#me=' + d.token); viewMe(d.token, true, true); };

export async function claim(code: string): Promise<void> {
  app.innerHTML = top() + `<main class="wrap narrow center"><p>Ouverture de votre invitation…</p></main>`;
  try { enter(await api<TokenResponse>('POST', '/claim', { invite: code })); }
  catch (e) { fatal((e as Error).message); }
}
export async function viewJoin(code: string): Promise<void> {
  let j: JoinInfo;
  try { j = await api<JoinInfo>('GET', '/join/' + encodeURIComponent(code)); } catch (e) { return fatal((e as Error).message); }
  document.title = j.name + ' · Pigeon';
  app.innerHTML = top() + `<main class="wrap narrow stack">
   <div class="card center"><div style="max-width:200px;margin:0 auto">${PIGEON}</div><p class="hint">Vous êtes invité·e à la pige</p><h1 style="font-size:clamp(30px,6vw,44px)">${esc(j.name)}</h1>
   <div class="facts">${j.date ? `<span class="tag">${esc(fmtDate(j.date))}</span>` : ''}${j.budget ? `<span class="tag">Budget ${esc(budgetShort(j.budget, j.rule || {}))}</span>` : ''}</div></div>
   ${j.unclaimed.length ? `<div class="card"><h2>Qui êtes-vous ?</h2><p class="hint">Touchez votre prénom.</p><div class="row mt">${j.unclaimed.map(p => `<button class="btn ghost" data-claim="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div></div>` : ''}
   ${j.drawn ? '' : `<form class="card" id="fJoin"><h2>${j.unclaimed.length ? 'Pas dans la liste ?' : 'Rejoindre le groupe'}</h2><label class="f" for="jName">Votre prénom</label><input type="text" id="jName" required maxlength="60"><p class="err" id="eJoin" role="alert"></p><button class="btn mt">Rejoindre</button></form>`}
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
