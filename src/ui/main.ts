'use strict';
// Entry point: reads the address's hash and draws the matching view.
//   #groupe=… a Potluck group · #gerer=… managing it · #nouvelle=… a new pige in a group · #admin=… organizer · #invite=… personal invite · #join=… sign-up link · #me=… personal link · #g=… a group known here
import { app, store } from './dom.ts';
import { setRouter } from './nav.ts';
import { viewHome } from './home.ts';
import { viewAdmin } from './admin.ts';
import { claim, viewJoin } from './join.ts';
import { viewMe, onMeClick } from './me.ts';
import { viewGroup } from './groupes.ts';
import { viewManage } from './gerer.ts';

function route(): void {
  const h = new URLSearchParams(location.hash.slice(1));
  const groupe = h.get('groupe'), nouvelle = h.get('nouvelle'), gerer = h.get('gerer');
  if (gerer) { scrollTo(0, 0); viewManage(gerer); return; }
  if (groupe) { viewGroup(groupe); return; }
  if (nouvelle) { viewGroup(nouvelle, true); return; }
  const admin = h.get('admin'), invite = h.get('invite'), join = h.get('join'), me = h.get('me'), gid = h.get('g');
  if (admin) { viewAdmin(admin); return; }
  if (invite) { claim(invite); return; }
  if (join) { viewJoin(join); return; }
  if (me) { viewMe(me, true); return; }
  if (gid) {
    const g = store.get().groups[gid];
    if (g?.me) { viewMe(g.me); return; }
    if (g?.admin) { viewAdmin(g.admin); return; }
  }
  viewHome();
}
setRouter(route);
addEventListener('hashchange', route);
app.addEventListener('click', onMeClick);
route();
