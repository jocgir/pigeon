// « Manage the group »: a group's members, their roles, couples and parents, and its families. These are
// Potluck's groups, with the same rules (descaps-common): what is changed here shows in Potluck too.
// And « Create a group », from « My groups ».
import type { GroupView as ManagedGroup, GroupMemberView } from 'descaps-common';
/** A member as Pigeon's server gives it: with their account's image in Pigeon, if any. */
type Member = GroupMemberView & { image?: string | null };
import { $, $$, val, esc, app, toast, av, lastSeen } from './dom.ts';
import { api, type ApiError } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { go } from './nav.ts';
import { formatList } from 'descaps-common/i18n';
import { h, tx, lang } from './lang.ts';
import { sortable } from './sortable.ts';

const url = (gid: string, rest = ''): string => `/groups/${encodeURIComponent(gid)}${rest}`;

function tags(m: Member, v: ManagedGroup): string {
  const name = (id: string) => v.members.find(x => x.id === id)?.name;
  const t: string[] = [];
  if (m.owner) t.push(h('manage.owner'));
  else if (m.admin) t.push(h('manage.manager'));
  if (m.memory) t.push(h('manage.inMemory'));
  else if (!m.active) t.push(h('manage.inactive'));
  if (m.partner && name(m.partner)) t.push(h('common.partnerOf', { name: name(m.partner) as string }));
  if (m.parents.length) t.push(h('manage.childOf', { names: formatList(lang(), m.parents.map(name).filter(Boolean) as string[]) }));
  for (const f of m.families) { const fam = v.families.find(x => x.id === f); if (fam) t.push(esc(fam.name)); }
  if (!m.canLogin) t.push(h('common.noLogin'));
  else if (v.admin) t.push(m.lastSeen ? h('common.seen', { when: lastSeen(m.lastSeen) }) : h('common.neverLoggedIn'));
  return t.map(x => `<span class="tag">${x}</span>`).join('');
}

/** What a manager changes about a member: name, email, role, partner, parents, active; or removing them. */
function editor(m: Member, v: ManagedGroup): string {
  const others = v.members.filter(x => x.id !== m.id && x.active);
  const parents = others.filter(x => x.canLogin);
  const lock = m.owner && !v.members.find(x => x.id === v.me)?.owner;
  return `<form class="edit stack" data-edit="${esc(m.id)}" autocomplete="off">
    <div class="cols" style="gap:12px"><div><label class="f">${h('manage.name')}</label><input type="text" name="name" value="${esc(m.name)}" maxlength="60" required></div>
     <div><label class="f">${h('manage.email')}</label><input type="email" name="email" value="${esc(m.email || '')}" maxlength="200" placeholder="${h('manage.emailPlaceholder')}"></div></div>
    <label class="chk"><input type="checkbox" name="admin" ${m.admin ? 'checked' : ''} ${lock ? 'disabled' : ''}><span>${h('manage.isManager')}<small>${h('manage.isManagerHint')}${lock ? ' ' + h('manage.ownerOnly') : ''}</small></span></label>
    <div><label class="f">${h('manage.partner')}</label><select name="partner"><option value="">${h('manage.partnerNone')}</option>${others.map(x => `<option value="${esc(x.id)}" ${x.id === m.partner ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
     <p class="hint">${h('manage.partnerHint')}</p></div>
    ${parents.length ? `<fieldset class="fams"><legend>${h('manage.parents')}</legend>
      ${parents.map(x => `<label class="chk"><input type="checkbox" name="parent" value="${esc(x.id)}" ${m.parents.includes(x.id) ? 'checked' : ''}><span>${esc(x.name)}</span></label>`).join('')}</fieldset>` : ''}
    <label class="chk"><input type="checkbox" name="active" ${m.active ? 'checked' : ''} ${lock || m.memory ? 'disabled' : ''}><span>${h('manage.active')}<small>${h('manage.activeHint')}</small></span></label>
    <p class="err" role="alert"></p>
    <div class="row"><button class="btn sm">${h('common.save')}</button><button type="button" class="btn sm ghost" data-cancel>${h('common.cancel')}</button>
     ${m.owner ? '' : `<button type="button" class="btn sm ghost danger" data-remove="${esc(m.id)}">${h('manage.remove')}</button>`}</div>
  </form>`;
}

function familiesCard(v: ManagedGroup): string {
  const row = (f: { id: string; name: string; members: string[] }) => `<div class="fam" data-wid="${esc(f.id)}">
    <div class="row"><span class="grip" tabindex="0" role="button" aria-label="${h('manage.moveFamily', { name: f.name })}" title="${h('manage.dragToMove')}">⠿</span>
     <input type="text" class="famName" value="${esc(f.name)}" maxlength="40" placeholder="${h('manage.familyName')}" aria-label="${h('manage.familyName')}">
     <button type="button" class="btn sm ghost" data-delfam title="${h('manage.deleteFamilyTitle')}">${h('common.delete')}</button></div>
    <div class="checks">${v.members.filter(m => m.active).map(m => `<label class="chk"><input type="checkbox" value="${esc(m.id)}" ${f.members.includes(m.id) ? 'checked' : ''}><span>${esc(m.name)}</span></label>`).join('')}</div></div>`;
  return `<section class="card" id="famCard"><h2>${h('manage.families')}</h2>
    <p class="hint">${h('manage.familiesHint')}</p>
    <div class="fams-list mt" id="fams">${v.families.map(row).join('')}</div>
    <template id="famTpl">${row({ id: '', name: '', members: [] })}</template>
    <div class="row mt"><button type="button" class="btn sm ghost" id="addFam">${h('manage.addFamily')}</button><button type="button" class="btn sm" id="saveFams">${h('manage.saveFamilies')}</button></div>
    <p class="err" id="eFams" role="alert"></p></section>`;
}

/** #manage=…: a group's management page. Those who do not manage it see its members, without changing anything. */
export async function viewManage(gid: string, open?: string): Promise<void> {
  let v: ManagedGroup;
  try { v = await api<ManagedGroup>('GET', url(gid, '/manage')); } catch (e) { return fatal((e as Error).message); }
  document.title = tx('manage.docTitle', { name: v.name }) + ' · Pigeon';
  const active = v.members.filter(m => m.active), gone = v.members.filter(m => !m.active);
  const li = (m: Member) => `<li data-mid="${esc(m.id)}">${av(m.name, m.id, m.image)}<b>${esc(m.name)}</b>${tags(m, v)}
    ${v.admin ? `<button type="button" class="btn sm ghost" data-open="${esc(m.id)}">${h('manage.edit')}</button>` : ''}
    ${v.admin && open === m.id ? editor(m, v) : ''}</li>`;
  app.innerHTML = top(`<a class="l" href="#group=${esc(v.id)}">← ${esc(v.name)}</a>`) + `<main class="wrap stack">
   <h1>${h('manage.title')}</h1>
   <p class="hint">${h('manage.hint')}</p>
   ${v.admin ? `<form class="card row" id="fName" autocomplete="off"><label class="f" for="gName" style="flex:1 1 100%">${h('manage.groupName')}</label>
     <input type="text" id="gName" value="${esc(v.name)}" maxlength="80" required style="flex:1"><button class="btn sm">${h('manage.rename')}</button></form>` : ''}
   <section class="card"><h2>${h('groups.members', { n: active.length })}</h2>
    <ul class="people mt">${active.map(li).join('')}</ul>
    ${v.admin ? `<form class="stack mt" id="fAdd" autocomplete="off"><h3>${h('manage.addMember')}</h3>
      <div class="cols" style="gap:12px"><div><label class="f" for="aName">${h('manage.name')}</label><input type="text" id="aName" maxlength="60" required></div>
       <div><label class="f" for="aEmail">${h('manage.email')}</label><input type="email" id="aEmail" maxlength="200" placeholder="${h('manage.emailOptional')}"></div></div>
      <p class="hint">${h('manage.addHint')}</p>
      <p class="err" id="eAdd" role="alert"></p><div class="row"><button class="btn sm">${h('common.add')}</button></div></form>` : ''}
   </section>
   ${gone.length ? `<section class="card"><details><summary>${h('manage.former', { n: gone.length })}</summary><ul class="people mt">${gone.map(li).join('')}</ul></details></section>` : ''}
   ${v.admin ? familiesCard(v) : v.families.length ? `<section class="card"><h2>${h('manage.families')}</h2><ul class="people mt">${v.families.map(f => `<li><b>${esc(f.name)}</b><span class="hint">${esc(f.members.map(id => v.members.find(m => m.id === id)?.name).filter(Boolean).join(', '))}</span></li>`).join('')}</ul></section>` : ''}
  </main>${footer()}`;
  if (v.admin) bind(v);
}

function bind(v: ManagedGroup): void {
  const again = (open?: string) => viewManage(v.id, open);
  const fail = (el: Element | null, e: unknown) => { if (el) el.textContent = (e as Error).message; };
  $('#fName')?.addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('PUT', url(v.id), { name: val('#gName') }); toast(tx('manage.toast.renamed')); again(); } catch (x) { toast((x as Error).message, 4000); }
  });
  $('#fAdd')?.addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('POST', url(v.id, '/members'), { name: val('#aName'), email: val('#aEmail') || null }); toast(tx('manage.toast.added')); again(); }
    catch (x) { fail($('#eAdd'), x); }
  });
  $$<HTMLButtonElement>('[data-open]').forEach(b => b.onclick = () => again(b.dataset.open));
  $$<HTMLButtonElement>('[data-cancel]').forEach(b => b.onclick = () => again());
  $$<HTMLButtonElement>('[data-remove]').forEach(b => b.onclick = async () => {
    const m = v.members.find(x => x.id === b.dataset.remove)!;
    if (!confirm(tx('manage.confirmRemove', { name: m.name }))) return;
    try { const r = await api<{ kept: boolean }>('DELETE', url(v.id, `/members/${encodeURIComponent(m.id)}`)); toast(tx(r.kept ? 'manage.toast.inactive' : 'manage.toast.removed', { name: m.name })); again(); }
    catch (x) { fail(b.closest('form')!.querySelector('.err'), x); }
  });
  $$<HTMLFormElement>('[data-edit]').forEach(f => {
    f.querySelector('input')?.focus();
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const m = v.members.find(x => x.id === f.dataset.edit)!;
      const box = (n: string) => f.querySelector<HTMLInputElement>(`[name="${n}"]`)!;
      const body: Record<string, unknown> = { name: box('name').value, email: box('email').value || null, partner: f.querySelector<HTMLSelectElement>('[name="partner"]')!.value || null,
        parents: $$<HTMLInputElement>('[name="parent"]', f).filter(x => x.checked).map(x => x.value) };
      if (!box('admin').disabled) body.admin = box('admin').checked;
      if (!box('active').disabled) body.active = box('active').checked;
      try { await api('PATCH', url(v.id, `/members/${encodeURIComponent(m.id)}`), body); toast(tx('common.saved')); again(); }
      catch (x) { fail(f.querySelector('.err'), x); }
    });
  });
  // Families: rename, tick, add, delete, and their order by drag and drop. Saved all at once.
  const list = $('#fams');
  const wire = () => {
    $$<HTMLButtonElement>('[data-delfam]', list).forEach(b => b.onclick = () => { b.closest('.fam')!.remove(); });
    sortable(list, '.fam', () => {});
  };
  wire();
  $('#addFam').onclick = () => {
    list.append($<HTMLTemplateElement>('#famTpl').content.cloneNode(true));
    wire(); $$<HTMLInputElement>('.famName', list).at(-1)?.focus();
  };
  $('#saveFams').onclick = async () => {
    const families = $$<HTMLElement>('.fam', list).map(r => ({ id: r.dataset.wid || undefined, name: r.querySelector<HTMLInputElement>('.famName')!.value,
      members: $$<HTMLInputElement>('.checks input', r).filter(x => x.checked).map(x => x.value) }));
    try { await api('PUT', url(v.id, '/families'), { families }); toast(tx('manage.toast.families')); again(); } catch (x) { fail($('#eFams'), x); }
  };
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
    try { const c = await api<{ id: string }>('POST', '/groups', { name: val('#ngName'), memberName: val('#ngMe') }); toast(tx('manage.toast.created')); go('manage=' + c.id); }
    catch (x) {
      // No confirmed address yet: the refusal, with the way to add one.
      $('#eGroup').innerHTML = esc((x as Error).message) + ((x as ApiError).code === 'account.confirmedEmailRequired'
        ? ` <a class="btn sm ghost" href="#account">${h('account.needsEmailLink')}</a>` : '');
    }
  });
}
