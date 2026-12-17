// Drawing wish lists: someone else's (with « Je m'en occupe ») and one's own (to edit, reorder and delete).
import type { Wish } from '../../shared/api.ts';
import { esc } from './dom.ts';

const host = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
/** The links, in order (local shops first), as short names; « suggéré » when nobody confirmed them yet. */
const links = (w: Wish): string => w.links.length ? `<div class="lk">${w.links.map(l =>
  `<a href="${esc(l.url)}" target="_blank" rel="noopener nofollow">${esc(host(l.url))} ↗</a>${l.suggested ? '<span class="sg">suggéré</span>' : ''}`).join('')}</div>` : '';
/** The picture, always whole (never cropped); a click opens it full size. */
const pic = (w: Wish): string => w.image
  ? `<a class="pic" href="${esc(w.image)}" target="_blank" rel="noopener nofollow" aria-label="Image : ${esc(w.title)}"><img src="${esc(w.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"></a>`
  : '';
const text = (w: Wish): string => `<div class="t"><b>${esc(w.title)}</b>${w.note ? `<p>${esc(w.note)}</p>` : ''}${links(w)}</div>`;
const price = (w: Wish): string => w.price ? `<span class="price">${esc(w.price)}</span>` : '';
/** Something on this wish was found by someone else and is not confirmed yet. */
export const unconfirmed = (w: Wish): boolean => !!w.imageSuggested || w.links.some(l => l.suggested);

/** Someone else's list. With `lockedUntil` (« Toutes les listes » before the organizer's date), nobody can reserve yet,
 *  and what I reserved in my drawn person's list looks like any reservation: nothing points at whom I drew. */
export function wishList(ws: Wish[], name: string, lockedUntil?: string): string {
  if (lockedUntil) ws = ws.map(w => w.reserved === 'me' ? { ...w, reserved: 'other' } : w);
  if (!ws.length) return `<p class="empty mt">${esc(name)} n'a pas encore ajouté d'idées. Écrivez-lui pour lui en demander !</p>`;
  return `<ul class="wl">${ws.map(w => `<li class="${w.reserved === 'other' ? 'taken' : ''}">${pic(w)}${text(w)}
   ${price(w)}
   ${w.reserved === 'other' ? '<span class="res" style="color:var(--soft)">Déjà réservé</span>' : lockedUntil ? `<span class="res" style="color:var(--soft)">Réservable dès le ${esc(lockedUntil)}</span>` : `<button class="btn sm ghost" data-reserve="${esc(w.id)}" ${w.reserved === 'me' ? 'aria-pressed="true" title="Vous vous en occupez : touchez pour annuler"' : ''}>Je m'en occupe${w.reserved === 'me' ? ' ✓' : ''}</button>`}</li>`).join('')}</ul>`;
}
/** One's own list: never shows what was reserved. */
export function mineList(mine: Wish[]): string {
  if (!mine.length) return '<p class="empty mt">Votre liste est vide. Ajoutez quelques idées : ça aide énormément la personne qui vous a pigé.</p>';
  return `<ul class="wl">${mine.map(w => `<li data-wid="${esc(w.id)}">${mine.length > 1 ? `<button class="grip" type="button" aria-label="Déplacer ${esc(w.title)} : glisser, ou flèches haut et bas" title="Glisser pour changer l'ordre">⠿</button>` : ''}
   ${pic(w)}<div class="t"><b>${esc(w.title)}</b>${w.note ? `<p>${esc(w.note)}</p>` : ''}${links(w)}
   ${unconfirmed(w) ? `<p class="sgn">${w.imageSuggested ? 'L\'image et les liens marqués « suggéré » ont' : 'Les liens marqués « suggéré » ont'} été trouvés pour vous : vérifiez-les, ou corrigez-les avec ✏️. <button class="btn sm ghost" data-okw>C'est bon ✓</button></p>` : ''}</div>
   ${price(w)}<button class="ib" data-editw aria-label="Modifier ${esc(w.title)}">✏️</button><button class="ib" data-delw aria-label="Supprimer ${esc(w.title)}">✕</button></li>`).join('')}</ul>`;
}
