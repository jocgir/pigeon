// Drawing wish lists: someone else's (with « I'll get it ») and one's own (to edit, reorder and delete).
import type { Wish, Member } from '../../shared/api.ts';
import { esc } from './dom.ts';
import { h } from './lang.ts';

const host = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};
/** The links, in order (local shops first), as short names; « suggested » when nobody confirmed them yet. */
const links = (w: Wish): string =>
  w.links.length
    ? `<div class="lk">${w.links
        .map(
          l =>
            `<a href="${esc(l.url)}" target="_blank" rel="noopener nofollow">${esc(host(l.url))} ↗</a>${l.suggested ? `<span class="sg">${h('wishes.suggested')}</span>` : ''}`,
        )
        .join('')}</div>`
    : '';
/** The picture, always whole (never cropped); a click opens it full size. */
const pic = (w: Wish): string =>
  w.image
    ? `<a class="pic" href="${esc(w.image)}" target="_blank" rel="noopener nofollow" aria-label="${h('wishes.imageOf', { title: w.title })}"><img src="${esc(w.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"></a>`
    : '';
/** A shared list (a couple taking part together): whom the idea is for, when it is for one of them. */
const forTag = (w: Wish, members: Member[] = []): string => {
  const m = w.for ? members.find(x => x.id === w.for) : undefined;
  return m ? ` <span class="tag">${h('wishes.for', { name: m.name })}</span>` : '';
};
const text = (w: Wish, members?: Member[]): string =>
  `<div class="t"><b>${esc(w.title)}</b>${forTag(w, members)}${w.note ? `<p>${esc(w.note)}</p>` : ''}${links(w)}</div>`;
const price = (w: Wish): string => (w.price ? `<span class="price">${esc(w.price)}</span>` : '');
/** Something on this wish was found by someone else and is not confirmed yet. */
export const unconfirmed = (w: Wish): boolean => !!w.imageSuggested || w.links.some(l => l.suggested);

/** Someone else's list. With `lockedUntil` (« All the lists » before the organizer's date), nobody can reserve yet,
 *  and what I reserved in my drawn person's list looks like any reservation: nothing points at whom I drew. */
export function wishList(ws: Wish[], name: string, lockedUntil?: string, members?: Member[]): string {
  if (lockedUntil) ws = ws.map(w => (w.reserved === 'me' ? { ...w, reserved: 'other' } : w));
  if (!ws.length) return `<p class="empty mt">${h('wishes.emptyOther', { name })}</p>`;
  return `<ul class="wl">${ws
    .map(
      w => `<li class="${w.reserved === 'other' ? 'taken' : ''}">${pic(w)}${text(w, members)}
   ${price(w)}
   ${w.reserved === undefined ? '' : w.reserved === 'other' ? `<span class="res" style="color:var(--soft)">${h('wishes.taken')}</span>` : lockedUntil ? `<span class="res" style="color:var(--soft)">${h('wishes.reservableFrom', { date: lockedUntil })}</span>` : `<button class="btn sm ghost" data-reserve="${esc(w.id)}" ${w.reserved === 'me' ? `aria-pressed="true" title="${h('wishes.mineTitle')}"` : ''}>${h('wishes.reserve')}${w.reserved === 'me' ? ' ✓' : ''}</button>`}</li>`,
    )
    .join('')}</ul>`;
}
/** One's own list: never shows what was reserved. */
export function mineList(mine: Wish[], members?: Member[]): string {
  if (!mine.length) return `<p class="empty mt">${h('wishes.emptyMine')}</p>`;
  return `<ul class="wl">${mine
    .map(
      w => `<li data-wid="${esc(w.id)}">${mine.length > 1 ? `<button class="grip" type="button" aria-label="${h('wishes.move', { title: w.title })}" title="${h('wishes.dragToOrder')}">⠿</button>` : ''}
   ${pic(w)}<div class="t"><b>${esc(w.title)}</b>${forTag(w, members)}${w.gift ? ' <span class="tag">Pochette</span>' : ''}${w.note ? `<p>${esc(w.note)}</p>` : ''}${links(w)}
   ${unconfirmed(w) ? `<p class="sgn">${h(w.imageSuggested ? 'wishes.foundImage' : 'wishes.foundLinks')} <button class="btn sm ghost" data-okw>${h('wishes.ok')}</button></p>` : ''}</div>
   ${price(w)}${w.gift ? '' : `<button class="ib" data-editw aria-label="${h('wishes.edit', { title: w.title })}">✏️</button>`}<button class="ib" data-delw aria-label="${h(w.gift ? 'gifts.unpick' : 'wishes.delete', { title: w.title })}">✕</button></li>`,
    )
    .join('')}</ul>`;
}
