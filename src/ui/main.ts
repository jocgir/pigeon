// Entry point: reads the address's hash and draws the matching view.
//   #account the account page · #group=… a group · #manage=… managing it · #new=… a new exchange in a group · #admin=… organizer
//   #invite=… personal invite · #join=… sign-up link · #me=… personal link · #g=… an exchange known here
// Links already sent keep working: the older French keys #groupe=, #gerer= and #nouvelle= are read too.
import { app, store } from './dom.ts';
import { setRouter, redraw } from './nav.ts';
import { langOf } from 'descaps-common/i18n';
import { bindAppSwitchers } from 'descaps-common/ui/apps';
import { bindHeaderEnds } from 'descaps-common/ui/header-end';
import { startPwa } from 'descaps-common/ui/pwa';
import { lang, setLang, useLang, onLang, tx } from './lang.ts';
import { api } from './api.ts';
import { viewHome } from './home.ts';
import { viewAdmin } from './admin.ts';
import { claim, viewJoin } from './join.ts';
import { viewMe, onMeClick } from './me.ts';
import { viewGroup } from './groups.ts';
import { viewManage } from './manage.ts';
import { viewAccount } from './account.ts';
import { loadSession, signOutEverywhere } from './menu.ts';

function route(): void | Promise<void> {
  const h = new URLSearchParams(location.hash.slice(1));
  const key = (k: string, old?: string): string | null => h.get(k) || (old ? h.get(old) : null);
  if (h.has('account')) {
    scrollTo(0, 0);
    return viewAccount();
  }
  const group = key('group', 'groupe'),
    fresh = key('new', 'nouvelle'),
    manage = key('manage', 'gerer');
  if (manage) {
    scrollTo(0, 0);
    void viewManage(manage);
    return;
  }
  if (group) {
    void viewGroup(group);
    return;
  }
  if (fresh) {
    void viewGroup(fresh, true);
    return;
  }
  const admin = key('admin'),
    invite = key('invite'),
    join = key('join'),
    me = key('me'),
    gid = key('g');
  if (admin) {
    void viewAdmin(admin);
    return;
  }
  if (invite) {
    void claim(invite);
    return;
  }
  if (join) {
    void viewJoin(join);
    return;
  }
  if (me) {
    void viewMe(me, true);
    return;
  }
  if (gid) {
    const g = store.get().groups[gid];
    if (g?.me) {
      void viewMe(g.me, false, false, gid);
      return;
    }
    if (g?.admin) {
      void viewAdmin(g.admin);
      return;
    }
  }
  void viewHome();
}
setRouter(route);
addEventListener('hashchange', route);
app.addEventListener('click', onMeClick);
// Sign out, from the account menu or the account page: every app of descaps.ca.
app.addEventListener('click', e => {
  if ((e.target as Element).closest('[data-signout]')) void signOutEverywhere();
});
// The logo's menu of the other apps of descaps.ca (descaps-common/ui/apps): one binding for every view drawn.
bindAppSwitchers();
const describe = (): void => {
  document.querySelector('meta[name="description"]')?.setAttribute('content', tx('layout.description'));
};
// The language menu, in the top bar or on « My account »: the page is drawn again in the chosen language (the API answers in it too).
// Signed in, the choice is kept on the account too, so it follows the person to their other devices.
bindHeaderEnds(async l => {
  await setLang(l);
  // The account keeps the language (fr for fr-FR); the region stays this domain's cookie.
  api('PUT', '/lang', { lang: langOf(l) }).catch(() => {});
  describe();
  // « My account » is drawn after a call: its language menu gets the focus back once it is there.
  await redraw();
});
await useLang(lang());
describe();
// Installable: the service worker (dist/sw.js), the « new version » bar, the manifest in the page's language.
const pwa = startPwa({ lang: lang(), name: 'Pigeon', classes: { button: 'btn sm', secondary: 'btn ghost sm' } });
onLang(l => pwa.setLang(l));
void route();
// Who is signed in: fills the account menu of whatever view is drawn.
void loadSession();
