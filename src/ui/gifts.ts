// « Pick from my list »: showing in an exchange ideas of one's lists in Pochette, or of a child's one is a responsible
// parent of; and, for whoever took one, what they still hold and the notices.
import type { GiftPicker, GiftsView, MeView, PickIdea } from '../../shared/api.ts';
import { formatList } from 'descaps-common/i18n';
import { $, $$, app, dayMonth, esc, toast } from './dom.ts';
import { api, type Auth } from './api.ts';
import { footer, top } from './layout.ts';
import { h, lang, tx } from './lang.ts';

/** What I took in this exchange and am asked to free: my answer. */
export const giftsAsked = (g: GiftsView): string =>
  g.asked
    .map(
      i =>
        `<div class="note" data-asked="${esc(i.id)}">${h('gifts.asked', { title: i.title, next: dayMonth(i.next) })}<div class="row mt"><button class="btn sm" data-let>${h('gifts.askedYes')}</button><button class="btn sm ghost" data-hold>${h('gifts.askedNo')}</button></div></div>`,
    )
    .join('');
/** What I had taken in this exchange, free again or no longer in its list. */
export const giftNotices = (g: GiftsView): string =>
  g.notices
    .map(
      n =>
        `<div class="note" data-notice="${esc(n.id)}">${h(n.removed ? 'gifts.removed' : 'gifts.released', { title: n.title })}<div class="row mt">${!n.removed && n.again ? `<button class="btn sm" data-keep>${h('gifts.keep')}</button>` : ''}<button class="btn sm ghost" data-dismiss>${h('me.gotIt')}</button></div></div>`,
    )
    .join('');
/** Ideas I take care of that the exchange no longer shows: I can still give them back. */
export const heldCard = (g: GiftsView): string =>
  g.held.length
    ? `<section class="card"><details class="lst" data-lst="held"><summary>${h('gifts.held')}<span class="tag">${h('me.ideas', { n: g.held.length })}</span></summary><p class="hint">${h('gifts.heldHint')}</p><ul class="wl">${g.held
        .map(
          i =>
            `<li><div class="t"><b>${esc(i.title)}</b></div><button class="btn sm ghost" data-unhold="${esc(i.id)}">${h('gifts.release')}</button></li>`,
        )
        .join('')}</ul></details></section>`
    : '';
/** Under « My list »: the button that opens the picker, or how to get it. */
export const pickRow = (g: GiftsView, me: string): string =>
  g.signedIn
    ? `<div class="row mt"><button type="button" class="btn ghost" data-pick="${esc(me)}">${h('gifts.pick')}</button></div>`
    : `<p class="hint mt">${h('gifts.signIn')}</p>`;
export const childrenCard = (g: GiftsView): string =>
  g.children.length
    ? `<section class="card"><h2>${h('gifts.children')}</h2><p class="hint">${h('gifts.childrenHint')}</p><ul class="wl">${g.children
        .map(
          c =>
            `<li><div class="t"><b>${esc(c.name)}</b>${
              c.wishes.length
                ? `<p>${esc(
                    formatList(
                      lang(),
                      c.wishes.map(w => w.title),
                    ),
                  )}</p>`
                : ''
            }</div><button class="btn sm ghost" data-pick="${esc(c.id)}">${h('gifts.pickChild')}</button></li>`,
        )
        .join('')}</ul></section>`
    : '';

const taken = (i: PickIdea): string =>
  i.taken ? `<small>${h(i.taken === 'exchange' ? 'gifts.takenExchange' : 'gifts.taken')}</small>` : '';
/** An idea already taken elsewhere is not offered to a child's parents. One's own list shows no sign of it, ever: there
 *  the server does not say. */
const row = (i: PickIdea): string => {
  const off = !!i.taken && !i.picked;
  return `<label class="chk pick"><input type="checkbox" value="${esc(i.id)}" ${i.picked ? 'checked' : ''} ${off ? 'disabled' : ''}>${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy">` : ''}<span><b>${esc(i.title)}</b>${i.price ? ` <span class="price">${esc(i.price)}</span>` : ''}${taken(i)}${i.also.length ? `<small>${h('gifts.also', { names: formatList(lang(), i.also) })}</small>` : ''}</span></label>`;
};
/** The picker, in place of the participant's space. `back` draws the space again. */
export async function openPicker(m: MeView, id: string, auth: Auth, back: (changed: boolean) => Promise<void>): Promise<void> {
  const gifts = m.gifts as GiftsView,
    child = gifts.children.find(c => c.id === id);
  const path = '/me/gifts/' + encodeURIComponent(id);
  const { lists } = await api<GiftPicker>('GET', path, null, auth);
  const pochette = `<a class="btn ghost" href="${esc(gifts.pochette)}" target="_blank" rel="noopener">${h('gifts.open')} ↗</a>`;
  app.innerHTML =
    top('') +
    `<main class="wrap narrow stack"><section><h1 style="font-size:clamp(28px,5vw,40px)" tabindex="-1">${child ? h('gifts.titleChild', { name: child.name }) : h('gifts.pick')}</h1><p class="hint">${h('gifts.intro', { name: m.group.name })}</p></section>
   <form id="fPick" class="stack">${
     lists.length
       ? lists
           .map(
             l =>
               `<section class="card"><h2>${esc(l.name)}</h2>${l.ideas.length ? `<button type="button" class="btn sm ghost mt" data-all>${h('gifts.all')}</button><div class="mt">${l.ideas.map(row).join('')}</div>` : `<p class="empty">${h('gifts.emptyList')}</p>`}</section>`,
           )
           .join('')
       : `<section class="card"><p class="empty">${h('gifts.noList')}</p></section>`
   }<div class="row">${lists.some(l => l.ideas.length) ? '<button class="btn" id="bPick"></button>' : ''}<button type="button" class="btn ghost" id="bBack">${h('common.cancel')}</button>${pochette}</div></form></main>${footer()}`;
  scrollTo(0, 0);
  $('h1', app).focus({ preventScroll: true });
  const form = $<HTMLFormElement>('#fPick'),
    go = document.querySelector<HTMLButtonElement>('#bPick'),
    chosen = (): string[] => $$<HTMLInputElement>('input:checked', form).map(c => c.value);
  const count = (): void => {
    const n = chosen().length;
    if (go) go.textContent = n ? tx('gifts.show', { n }) : tx('gifts.showNone');
  };
  count();
  form.onchange = count;
  for (const b of $$<HTMLButtonElement>('[data-all]', form))
    b.onclick = () => {
      for (const c of $$<HTMLInputElement>('input:not(:disabled)', b.closest('section') as HTMLElement)) c.checked = true;
      count();
    };
  $('#bBack').onclick = () => void back(false);
  form.onsubmit = async e => {
    e.preventDefault();
    if (!go) return;
    go.disabled = true;
    try {
      await api('PUT', path, { ids: chosen() }, auth);
      await back(true);
      toast(tx('gifts.saved'));
    } catch (err) {
      toast((err as Error).message, 4000);
      go.disabled = false;
    }
  };
}
/** A click on a request, on a notice or on an idea still held. True when it was one. */
export async function onGiftClick(t: Element, auth: Auth, reload: () => Promise<void>): Promise<boolean> {
  const notice = t.closest<HTMLElement>('[data-notice]')?.dataset.notice,
    keep = !!t.closest('[data-keep]'),
    held = t.closest<HTMLElement>('[data-unhold]')?.dataset.unhold,
    asked = t.closest('[data-let], [data-hold]') && t.closest<HTMLElement>('[data-asked]')?.dataset.asked;
  if (!held && !asked && !(notice && (keep || t.closest('[data-dismiss]')))) return false;
  try {
    if (asked) await api('POST', `/me/held/${encodeURIComponent(asked)}/answer`, { free: !!t.closest('[data-let]') }, auth);
    else if (held) await api('DELETE', '/me/held/' + encodeURIComponent(held), null, auth);
    else await api(keep ? 'POST' : 'DELETE', `/me/notices/${encodeURIComponent(notice as string)}${keep ? '/keep' : ''}`, null, auth);
  } catch (err) {
    toast((err as Error).message, 4000);
  }
  await reload();
  return true;
}
