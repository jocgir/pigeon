// Drawing wish lists: someone else's (with « Je m'en occupe ») and one's own (to reorder and delete).
import type { Wish } from '../../shared/api.ts';
import { esc } from './dom.ts';

const link = (w: Wish): string => w.url ? `<a href="${esc(w.url)}" target="_blank" rel="noopener nofollow">${esc(new URL(w.url).hostname.replace(/^www\./, ''))} ↗</a>` : '';
const text = (w: Wish): string => `<div class="t"><b>${esc(w.title)}</b>${w.note ? `<p>${esc(w.note)}</p>` : ''}${link(w)}</div>`;
const price = (w: Wish): string => w.price ? `<span class="price">${esc(w.price)}</span>` : '';

/** Someone else's list. */
export function wishList(ws: Wish[], name: string): string {
  if (!ws.length) return `<p class="empty mt">${esc(name)} n'a pas encore ajouté d'idées. Écrivez-lui pour lui en demander !</p>`;
  return `<ul class="wl">${ws.map(w => `<li class="${w.reserved === 'other' ? 'taken' : ''}">${text(w)}
   ${price(w)}
   ${w.reserved === 'other' ? '<span class="res" style="color:var(--soft)">Déjà réservé</span>' : `<button class="btn sm ${w.reserved === 'me' ? '' : 'ghost'}" data-reserve="${esc(w.id)}">${w.reserved === 'me' ? 'Je m\'en occupe ✓' : 'Je m\'en occupe'}</button>`}</li>`).join('')}</ul>`;
}
/** One's own list: never shows what was reserved. */
export function mineList(mine: Wish[]): string {
  if (!mine.length) return '<p class="empty mt">Votre liste est vide. Ajoutez quelques idées : ça aide énormément la personne qui vous a pigé.</p>';
  return `<ul class="wl">${mine.map((w, i) => `<li data-wid="${esc(w.id)}"><div class="ord"><button data-mv="-1" aria-label="Monter" ${i === 0 ? 'disabled' : ''}>▲</button><button data-mv="1" aria-label="Descendre" ${i === mine.length - 1 ? 'disabled' : ''}>▼</button></div>
   ${text(w)}
   ${price(w)}<button class="ib" data-delw aria-label="Supprimer ${esc(w.title)}">✕</button></li>`).join('')}</ul>`;
}
