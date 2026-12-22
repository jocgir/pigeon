// What makes Pigeon installable (« Add to Home Screen »), read by scripts/build.mjs and by the icon script:
//   node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons
// The icon is the page's logo (index.html's favicon): a gift on Pigeon's red.
import { textsFromCatalogs } from 'descaps-common/pwa/build';

export const icon = {
  background: '#a3123a',
  glyph:
    '<rect x="14" y="28" width="36" height="24" rx="4" fill="#f6b928"/><rect x="29" y="28" width="6" height="24" fill="#fff"/>' +
    '<path d="M32 28c-6-10-16-6-10 0M32 28c6-10 16-6 10 0" stroke="#fff" stroke-width="4" fill="none"/>',
};

export const app = {
  id: 'pigeon',
  // The top bar's red, and the page's background (style.css: --red, --bg).
  themeColor: '#a3123a',
  backgroundColor: '#ffffff',
  texts: textsFromCatalogs(new URL('../locales/ui/', import.meta.url), { name: 'Pigeon', description: 'layout.description' }),
};
