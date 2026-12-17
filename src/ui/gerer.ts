// « Gérer le groupe » : les membres, leurs rôles, couples et parents, et les familles d'un groupe. Ce sont les
// groupes de Potluck, avec les mêmes règles (descaps-commun) : ce qu'on change ici se voit aussi dans Potluck.
// Et « Créer un groupe », depuis « Mes groupes ».
import type { GroupView as Gestion, GroupMemberView as Membre } from '../../commun/groupes/types.ts';
import { $, $$, val, esc, app, toast, av, lastSeen } from './dom.ts';
import { api } from './api.ts';
import { top, FOOTER, fatal } from './layout.ts';
import { go } from './nav.ts';
import { sortable } from './sortable.ts';

const url = (gid: string, rest = ''): string => `/groupes/${encodeURIComponent(gid)}${rest}`;

function tags(m: Membre, v: Gestion): string {
  const name = (id: string) => v.members.find(x => x.id === id)?.name;
  const t: string[] = [];
  if (m.owner) t.push('propriétaire');
  else if (m.admin) t.push('gestionnaire');
  if (m.memory) t.push('en mémoire');
  else if (!m.active) t.push('inactif');
  if (m.partner && name(m.partner)) t.push(`conjoint·e de ${esc(name(m.partner))}`);
  if (m.parents.length) t.push(`enfant de ${esc(m.parents.map(name).filter(Boolean).join(' et '))}`);
  for (const f of m.families) { const fam = v.families.find(x => x.id === f); if (fam) t.push(esc(fam.name)); }
  if (!m.canLogin) t.push('ne se connecte pas');
  else if (v.admin) t.push(m.lastSeen ? `vu ${esc(lastSeen(m.lastSeen))}` : 'jamais connecté·e');
  return t.map(x => `<span class="tag">${x}</span>`).join('');
}

/** Ce qu'un gestionnaire modifie d'un membre : nom, courriel, rôle, conjoint, parents, actif ; ou le retirer. */
function editor(m: Membre, v: Gestion): string {
  const others = v.members.filter(x => x.id !== m.id && x.active);
  const parents = others.filter(x => x.canLogin);
  const lock = m.owner && !v.members.find(x => x.id === v.me)?.owner;
  return `<form class="edit stack" data-edit="${esc(m.id)}" autocomplete="off">
    <div class="cols" style="gap:12px"><div><label class="f">Nom</label><input type="text" name="name" value="${esc(m.name)}" maxlength="60" required></div>
     <div><label class="f">Courriel</label><input type="email" name="email" value="${esc(m.email || '')}" maxlength="200" placeholder="Pour se connecter"></div></div>
    <label class="chk"><input type="checkbox" name="admin" ${m.admin ? 'checked' : ''} ${lock ? 'disabled' : ''}><span>Gestionnaire du groupe<small>Gère les membres, les familles et les piges (et les repas dans Potluck). Il faut un courriel.${lock ? ' Seul le propriétaire peut se retirer ce rôle.' : ''}</small></span></label>
    <div><label class="f">Conjoint·e</label><select name="partner"><option value="">Aucun·e</option>${others.map(x => `<option value="${esc(x.id)}" ${x.id === m.partner ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
     <p class="hint">Un couple ne se pige jamais. Chacun gère aussi les listes de l'autre dans Potluck.</p></div>
    ${parents.length ? `<fieldset class="fams"><legend>Parents responsables (pour un enfant qui ne se connecte pas)</legend>
      ${parents.map(x => `<label class="chk"><input type="checkbox" name="parent" value="${esc(x.id)}" ${m.parents.includes(x.id) ? 'checked' : ''}><span>${esc(x.name)}</span></label>`).join('')}</fieldset>` : ''}
    <label class="chk"><input type="checkbox" name="active" ${m.active ? 'checked' : ''} ${lock || m.memory ? 'disabled' : ''}><span>Actif<small>Un membre inactif ne voit plus le groupe et n'est plus proposé pour les piges et les repas.</small></span></label>
    <p class="err" role="alert"></p>
    <div class="row"><button class="btn sm">Enregistrer</button><button type="button" class="btn sm ghost" data-cancel>Annuler</button>
     ${m.owner ? '' : `<button type="button" class="btn sm ghost danger" data-remove="${esc(m.id)}">Retirer du groupe</button>`}</div>
  </form>`;
}

function familiesCard(v: Gestion): string {
  const row = (f: { id: string; name: string; members: string[] }) => `<div class="fam" data-wid="${esc(f.id)}">
    <div class="row"><span class="grip" tabindex="0" role="button" aria-label="Déplacer ${esc(f.name)}" title="Glisser pour déplacer">⠿</span>
     <input type="text" class="famName" value="${esc(f.name)}" maxlength="40" placeholder="Nom de la famille" aria-label="Nom de la famille">
     <button type="button" class="btn sm ghost" data-delfam title="Supprimer cette famille">Supprimer</button></div>
    <div class="checks">${v.members.filter(m => m.active).map(m => `<label class="chk"><input type="checkbox" value="${esc(m.id)}" ${f.members.includes(m.id) ? 'checked' : ''}><span>${esc(m.name)}</span></label>`).join('')}</div></div>`;
  return `<section class="card" id="famCard"><h2>Familles</h2>
    <p class="hint">Des sous-ensembles du groupe, par exemple un couple et ses enfants. Une personne peut être dans plusieurs familles. Dans une pige, on peut empêcher les membres d'une même famille de se piger ; dans Potluck, on invite des familles à un repas.</p>
    <div class="fams-list mt" id="fams">${v.families.map(row).join('')}</div>
    <template id="famTpl">${row({ id: '', name: '', members: [] })}</template>
    <div class="row mt"><button type="button" class="btn sm ghost" id="addFam">Ajouter une famille</button><button type="button" class="btn sm" id="saveFams">Enregistrer les familles</button></div>
    <p class="err" id="eFams" role="alert"></p></section>`;
}

/** #gerer=… : la page de gestion d'un groupe. Ceux qui ne le gèrent pas voient ses membres, sans rien changer. */
export async function viewManage(gid: string, open?: string): Promise<void> {
  let v: Gestion;
  try { v = await api<Gestion>('GET', url(gid, '/gestion')); } catch (e) { return fatal((e as Error).message); }
  document.title = `Gérer ${v.name} · Pigeon`;
  const active = v.members.filter(m => m.active), gone = v.members.filter(m => !m.active);
  const li = (m: Membre) => `<li data-mid="${esc(m.id)}">${av(m.name, m.id)}<b>${esc(m.name)}</b>${tags(m, v)}
    ${v.admin ? `<button type="button" class="btn sm ghost" data-open="${esc(m.id)}">Modifier</button>` : ''}
    ${v.admin && open === m.id ? editor(m, v) : ''}</li>`;
  app.innerHTML = top(`<a class="l" href="#groupe=${esc(v.id)}">← ${esc(v.name)}</a>`) + `<main class="wrap stack">
   <h1>Gérer le groupe</h1>
   <p class="hint">Le même groupe que dans Potluck : ce que vous changez ici s'y voit aussi.</p>
   ${v.admin ? `<form class="card row" id="fName" autocomplete="off"><label class="f" for="gName" style="flex:1 1 100%">Nom du groupe</label>
     <input type="text" id="gName" value="${esc(v.name)}" maxlength="80" required style="flex:1"><button class="btn sm">Renommer</button></form>` : ''}
   <section class="card"><h2>Membres · ${active.length}</h2>
    <ul class="people mt">${active.map(li).join('')}</ul>
    ${v.admin ? `<form class="stack mt" id="fAdd" autocomplete="off"><h3>Ajouter un membre</h3>
      <div class="cols" style="gap:12px"><div><label class="f" for="aName">Nom</label><input type="text" id="aName" maxlength="60" required></div>
       <div><label class="f" for="aEmail">Courriel</label><input type="email" id="aEmail" maxlength="200" placeholder="Facultatif : pour se connecter"></div></div>
      <p class="hint">Avec son courriel, la personne se connecte à Pigeon et à Potluck et retrouve le groupe. Sans courriel (un enfant), un parent responsable s'en occupe.</p>
      <p class="err" id="eAdd" role="alert"></p><div class="row"><button class="btn sm">Ajouter</button></div></form>` : ''}
   </section>
   ${gone.length ? `<section class="card"><details><summary>Anciens membres · ${gone.length}</summary><ul class="people mt">${gone.map(li).join('')}</ul></details></section>` : ''}
   ${v.admin ? familiesCard(v) : v.families.length ? `<section class="card"><h2>Familles</h2><ul class="people mt">${v.families.map(f => `<li><b>${esc(f.name)}</b><span class="hint">${esc(f.members.map(id => v.members.find(m => m.id === id)?.name).filter(Boolean).join(', '))}</span></li>`).join('')}</ul></section>` : ''}
  </main>${FOOTER}`;
  if (v.admin) bind(v);
}

function bind(v: Gestion): void {
  const again = (open?: string) => viewManage(v.id, open);
  const fail = (el: Element | null, e: unknown) => { if (el) el.textContent = (e as Error).message; };
  $('#fName')?.addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('PUT', url(v.id), { name: val('#gName') }); toast('Groupe renommé.'); again(); } catch (x) { toast((x as Error).message, 4000); }
  });
  $('#fAdd')?.addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('POST', url(v.id, '/membres'), { name: val('#aName'), email: val('#aEmail') || null }); toast('Membre ajouté.'); again(); }
    catch (x) { fail($('#eAdd'), x); }
  });
  $$<HTMLButtonElement>('[data-open]').forEach(b => b.onclick = () => again(b.dataset.open));
  $$<HTMLButtonElement>('[data-cancel]').forEach(b => b.onclick = () => again());
  $$<HTMLButtonElement>('[data-remove]').forEach(b => b.onclick = async () => {
    const m = v.members.find(x => x.id === b.dataset.remove)!;
    if (!confirm(`Retirer ${m.name} du groupe ? Dans Pigeon comme dans Potluck. S'il a déjà pris part à une pige ou apporté un plat, il reste dans l'historique, inactif.`)) return;
    try { const r = await api<{ kept: boolean }>('DELETE', url(v.id, `/membres/${encodeURIComponent(m.id)}`)); toast(r.kept ? `${m.name} est maintenant inactif.` : `${m.name} est retiré du groupe.`); again(); }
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
      try { await api('PATCH', url(v.id, `/membres/${encodeURIComponent(m.id)}`), body); toast('Enregistré.'); again(); }
      catch (x) { fail(f.querySelector('.err'), x); }
    });
  });
  // Familles : renommer, cocher, ajouter, supprimer, et l'ordre au glisser-déposer. Un seul enregistrement.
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
    try { await api('PUT', url(v.id, '/familles'), { families }); toast('Familles enregistrées.'); again(); } catch (x) { fail($('#eFams'), x); }
  };
}

/** Le formulaire « Créer un groupe », sur « Mes groupes ». */
export const newGroupForm = (): string => `<details class="card" id="newGroup"><summary><b>Créer un groupe</b></summary>
  <form class="stack mt" id="fGroup" autocomplete="off">
   <p class="hint">Un groupe : une famille, des amis, des collègues. Vous en serez le propriétaire ; vous y ajoutez ensuite les membres, les couples et les familles. Il sera aussi dans Potluck, pour les repas.</p>
   <div class="cols" style="gap:12px"><div><label class="f" for="ngName">Nom du groupe</label><input type="text" id="ngName" maxlength="80" required placeholder="Famille Tremblay"></div>
    <div><label class="f" for="ngMe">Votre nom dans ce groupe</label><input type="text" id="ngMe" maxlength="60" required></div></div>
   <p class="err" id="eGroup" role="alert"></p><div class="row"><button class="btn sm">Créer le groupe</button></div></form></details>`;
export function bindNewGroup(): void {
  $('#fGroup')?.addEventListener('submit', async e => {
    e.preventDefault();
    try { const c = await api<{ id: string }>('POST', '/groupes', { name: val('#ngName'), memberName: val('#ngMe') }); toast('Groupe créé. Ajoutez-y ses membres.'); go('gerer=' + c.id); }
    catch (x) { $('#eGroup').textContent = (x as Error).message; }
  });
}
