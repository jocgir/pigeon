// « Manage the group »: descaps-common's screen (mountGroupManager, the same in every app of descaps.ca), in Pigeon's
// look and frame: the group's name, its members, their roles, couples and parents, and its sub-groups. These are
// Potluck's groups, with the same rules: what is changed here shows in Potluck too. Its server side is manageApi,
// under /api/groups/:gid/manage. And « Create a group », from « My groups ».
import { mountGroupManager, type GroupManageClasses } from 'descaps-common/ui/group';
import { $, val, esc, app, toast } from './dom.ts';
import { api, type ApiError } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { go } from './nav.ts';
import { h, tx, lang } from './lang.ts';

/** The screen's parts in Pigeon's look: its cards, buttons, fields, hints and tags. */
const CLASSES: Partial<GroupManageClasses> = {
  section: 'card',
  button: 'btn sm',
  secondary: 'btn sm ghost',
  small: 'btn sm ghost',
  label: 'f',
  hint: 'hint',
  error: 'err',
  notice: 'banner',
  tag: 'tag',
  row: 'row',
};
/** Pigeon's API helper: the screen gives full addresses (/api/…), api() adds /api itself. */
const request = <T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> => api<T>(method, url.replace(/^\/api/, ''), body);

let page: { destroy: () => void } | null = null;

/** #manage=…: a group's management page. Those who do not manage it see its members, without changing anything. */
export async function viewManage(gid: string): Promise<void> {
  page?.destroy();
  page = null;
  const back = (name: string) => `<a class="l" href="#group=${esc(gid)}">← ${esc(name)}</a>`;
  app.innerHTML = top(back('')) + `<main class="wrap stack"><div id="groupManager"></div></main>${footer()}`;
  const named = (name: string) => {
    document.title = tx('manage.docTitle', { name }) + ' · Pigeon';
    const l = $<HTMLAnchorElement>(`a.l[href="#group=${CSS.escape(gid)}"]`);
    if (l) l.textContent = '← ' + name;
  };
  try {
    const m = await mountGroupManager($('#groupManager'), {
      api: `/api/groups/${encodeURIComponent(gid)}/manage`,
      lang: lang(),
      classes: CLASSES,
      request,
      notify: (text, error) => toast(text, error ? 4500 : 3000, error),
      onChange: v => named(v.name),
    });
    page = m;
    const v = m.view();
    if (v) named(v.name);
  } catch (e) {
    fatal((e as Error).message);
  }
}

/** The « Create a group » form, on « My groups ». */
export const newGroupForm = (): string => `<details class="card" id="newGroup"><summary><b>${h('manage.createGroup')}</b></summary>
  <form class="stack mt" id="fGroup" autocomplete="off">
   <p class="hint">${h('manage.createHint')}</p>
   <div class="cols" style="gap:12px"><div><label class="f" for="ngName">${h('manage.groupName')}</label><input type="text" id="ngName" maxlength="80" required placeholder="${h('manage.groupNamePlaceholder')}"></div>
    <div><label class="f" for="ngMe">${h('manage.yourName')}</label><input type="text" id="ngMe" maxlength="60" required></div></div>
   <p class="err" id="eGroup" role="alert"></p><div class="row"><button class="btn sm">${h('manage.createButton')}</button></div></form></details>`;
export function bindNewGroup(): void {
  $('#fGroup')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const c = await api<{ id: string }>('POST', '/groups', { name: val('#ngName'), memberName: val('#ngMe') });
      toast(tx('manage.toast.created'));
      go('manage=' + c.id);
    } catch (x) {
      // No confirmed address yet: the refusal, with the way to add one.
      $('#eGroup').innerHTML =
        esc((x as Error).message) +
        ((x as ApiError).code === 'account.confirmedEmailRequired'
          ? ` <a class="btn sm ghost" href="#account">${h('account.needsEmailLink')}</a>`
          : '');
    }
  });
}
