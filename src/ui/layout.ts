// The page frame: the drawings, the top bar (with the language menu), the footer, and the error page.
import { app, esc } from './dom.ts';
import { langPicker } from 'descaps-common/ui';
import { appSwitcher } from 'descaps-common/ui/apps';
import { h, tx, lang } from './lang.ts';
import { accountSlot } from './menu.ts';

export const pigeon = (): string => `<svg viewBox="0 0 260 220" role="img" aria-label="${h('layout.pigeonArt')}">
<ellipse cx="130" cy="206" rx="80" ry="9" fill="#000" opacity=".12"/>
<g><rect x="96" y="150" width="70" height="50" rx="7" fill="#f6b928"/><rect x="124" y="150" width="14" height="50" fill="#fff"/><rect x="92" y="140" width="78" height="16" rx="5" fill="#ffd25e"/><rect x="124" y="140" width="14" height="16" fill="#fff"/>
<path d="M131 140c-12-22-34-14-22 0M131 140c12-22 34-14 22 0" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round"/></g>
<path d="M150 136c-6 8-12 14-16 22M112 136c4 9 8 15 12 22" stroke="#e48a2c" stroke-width="5" stroke-linecap="round"/>
<ellipse cx="128" cy="104" rx="62" ry="44" fill="#c9cfe0"/>
<path d="M70 108c-18 4-34-2-46-12 16 0 30-6 44-4z" fill="#8e97b3"/>
<ellipse cx="160" cy="92" rx="30" ry="30" fill="#9aa5c4"/>
<path d="M138 100c10 14 30 18 44 10" stroke="#5fb3a0" stroke-width="9" fill="none" stroke-linecap="round"/>
<path d="M138 100c10 14 30 18 44 10" stroke="#a46bc9" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>
<circle cx="170" cy="84" r="7" fill="#fff"/><circle cx="172" cy="84" r="4" fill="#2b1220"/>
<path d="M188 92l20 6-20 5z" fill="#e48a2c"/>
<g class="wing"><path d="M118 120c-30-34-20-74 18-86-6 22-2 40 12 54-8 16-18 26-30 32z" fill="#7d86a6"/><path d="M128 110c-14-18-12-40 4-54M138 100c-8-14-6-28 2-40" stroke="#c9cfe0" stroke-width="3" fill="none" stroke-linecap="round"/></g>
<circle cx="40" cy="40" r="5" fill="#fff" opacity=".8"/><circle cx="222" cy="30" r="4" fill="#fff" opacity=".7"/><circle cx="214" cy="150" r="6" fill="#fff" opacity=".5"/><circle cx="26" cy="150" r="3" fill="#fff" opacity=".7"/>
</svg>`;
const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#fff" opacity=".16"/><rect x="14" y="30" width="36" height="22" rx="4" fill="#f6b928"/><rect x="29" y="30" width="6" height="22" fill="#fff"/><path d="M32 30c-6-10-16-6-10 0M32 30c6-10 16-6 10 0" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/></svg>`;
/** The language menu: every language with its flag, named in itself (descaps-common/ui; main.ts handles the choice). */
const langMenu = (): string => langPicker(lang(), { label: tx('layout.language'), className: 'lang' });
/** The logo, which opens the other apps of descaps.ca (descaps-common/ui/apps; Pigeon's home first). */
const brand = (): string => appSwitcher('pigeon', { lang: lang(), logo: `${LOGO}<span>Pigeon</span>`, home: '#', className: 'brand' });
/** The red top bar: the logo, links or buttons on the right and, on the home page, the hero below it. */
export const top = (inner = '', hero = ''): string =>
  `<header class="top"><nav class="nav">${brand()}${inner}${langMenu()}${accountSlot()}</nav>${hero}</header>`;
export const footer = (): string => `<footer>${h('layout.footer')}</footer>`;
export function fatal(msg: string): void {
  app.innerHTML =
    top() +
    `<main class="wrap narrow"><div class="card center"><div style="max-width:200px;margin:0 auto">${pigeon()}</div><h2>${h('layout.oops')}</h2><p>${esc(msg)}</p><a class="btn mt" href="#">${h('layout.backHome')}</a></div></main>`;
}
