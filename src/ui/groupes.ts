// Starting from Potluck's groups: « Mes groupes » (home, once logged in), a group's page with its piges and
// members, and « Nouvelle pige » for its managers, ticking who takes part. Managing the group itself: gerer.ts.
import type { SessionView, MyGroup, GroupPige, GroupView, GroupMember } from '../../shared/api.ts';
import { REGIONS, budgetShort } from '../../shared/budget.ts';
import { $, $$, val, esc, app, store, toast, av, fmtDate, lastSeen } from './dom.ts';
import { api } from './api.ts';
import { top, FOOTER, fatal } from './layout.ts';
import { go } from './nav.ts';
import { newGroupForm, bindNewGroup } from './gerer.ts';

/** This device remembers the piges, like links it opened: their pages then work as before. */
export const remember = (ps: GroupPige[]): void =>
  ps.forEach(p => store.put(p.id, { name: p.name, ...(p.me ? { me: p.me } : {}), ...(p.admin ? { admin: p.admin } : {}) }));

const when = (p: GroupPige): string => [p.date ? fmtDate(p.date) : '', p.budget ? `Budget ${p.budget}` : ''].filter(Boolean).join(' · ');
/** One pige in a list: open it (I take part), organize it (I manage it). */
const pigeRow = (p: GroupPige): string => `<div class="pige"><div><b>${esc(p.name)}</b>${when(p) ? `<small>${esc(when(p))}</small>` : ''}</div>
  <div class="row">${p.me ? `<a class="btn sm" href="#g=${esc(p.id)}">Ouvrir</a>` : ''}${p.admin ? `<a class="btn sm ghost" href="#admin=${esc(p.admin)}">Organiser</a>` : ''}
  ${!p.me && !p.admin ? '<span class="hint">Vous n\'y participez pas</span>' : ''}</div></div>`;

/** Home once logged in: my Potluck groups, and each one's piges. */
export function renderGroups(s: SessionView): void {
  document.title = 'Mes groupes · Pigeon';
  for (const g of s.groups) remember(g.piges);
  const card = (g: MyGroup) => `<section class="card"><div class="row" style="justify-content:space-between"><h2>${esc(g.name)}</h2>
     <div class="row">${g.admin ? `<a class="btn sm" href="#nouvelle=${esc(g.id)}">Nouvelle pige</a>` : ''}<a class="btn sm ghost" href="#groupe=${esc(g.id)}">Le groupe</a></div></div>
   ${g.piges.length ? `<div class="piges mt">${g.piges.map(pigeRow).join('')}</div>` : `<p class="empty mt">Aucune pige pour l'instant.${g.admin ? ' Créez-en une : vous choisirez qui y participe parmi les membres.' : ''}</p>`}</section>`;
  app.innerHTML = top(`<span class="l">${esc(s.email || '')}</span>`) + `<main class="wrap stack">
   <h1>Mes groupes</h1>
   <p class="hint">Vos groupes, avec leurs piges. Ce sont les mêmes groupes que dans Potluck.</p>
   ${s.groups.length ? s.groups.map(card).join('') : `<div class="card"><p>Vous ne faites encore partie d'aucun groupe. Créez-en un, ou demandez à un gestionnaire de vous y ajouter avec votre courriel.</p></div>`}
   ${newGroupForm()}
  </main>${FOOTER}`;
  bindNewGroup();
}

const tags = (m: GroupMember, v: GroupView): string => {
  const t: string[] = [];
  const partner = m.partner && v.members.find(x => x.id === m.partner);
  if (partner) t.push(`conjoint·e de ${esc(partner.name)}`);
  for (const f of m.families) { const fam = v.families.find(x => x.id === f); if (fam) t.push(esc(fam.name)); }
  if (m.child) t.push('enfant');
  if (!m.account) t.push('ne se connecte pas');
  else if (v.admin && m.lastSeen === null) t.push('jamais connecté·e');
  if (m.lastSeen) t.push(`vu ${esc(lastSeen(m.lastSeen))}`);
  return t.map(x => `<span class="tag">${x}</span>`).join('');
};

/** A group's page: its piges, and its members with their couples and families. With `creating`, the form for a new pige. */
export async function viewGroup(gid: string, creating = false): Promise<void> {
  let v: GroupView;
  try { v = await api<GroupView>('GET', '/groupes/' + encodeURIComponent(gid)); } catch (e) { return fatal((e as Error).message); }
  remember(v.piges);
  document.title = v.name + ' · Pigeon';
  const form = v.admin && creating;
  app.innerHTML = top(`<a class="l" href="#">Mes groupes</a>`) + `<main class="wrap stack">
   <h1>${esc(v.name)}</h1>
   ${form ? newPigeForm(v) : `<section class="card"><div class="row" style="justify-content:space-between"><h2>Piges</h2>${v.admin ? `<a class="btn sm" href="#nouvelle=${esc(v.id)}">Nouvelle pige</a>` : ''}</div>
     ${v.piges.length ? `<div class="piges mt">${v.piges.map(pigeRow).join('')}</div>` : '<p class="empty mt">Aucune pige pour l\'instant.</p>'}</section>`}
   <section class="card"><div class="row" style="justify-content:space-between"><h2>Membres · ${v.members.length}</h2>
    <a class="btn sm ghost" href="#gerer=${esc(v.id)}">${v.admin ? 'Gérer le groupe' : 'Familles et rôles'}</a></div>
    <ul class="people mt">${v.members.map(m => `<li>${av(m.name, m.id)}<b>${esc(m.name)}</b>${tags(m, v)}</li>`).join('')}</ul></section>
  </main>${FOOTER}`;
  if (form) bindNewPige(v);
}

function newPigeForm(v: GroupView): string {
  return `<form class="card" id="fPige" autocomplete="off"><h2>Nouvelle pige</h2>
   <label class="f" for="pName">Nom de la pige</label><input type="text" id="pName" required maxlength="80" placeholder="Noël ${new Date().getFullYear()}, pige à 20 $…">
   <div class="cols" style="gap:12px"><div><label class="f" for="pDate">Date de l'échange</label><input type="date" id="pDate"></div>
    <div><label class="f" for="pBudget">Budget</label><input type="text" id="pBudget" maxlength="30" placeholder="50 $"></div></div>
   <div class="cols" style="gap:12px">
    <div><label class="f" for="pTaxes">Le montant comprend</label><select id="pTaxes"><option value="">Choisir…</option><option value="avant">Avant taxes (le prix affiché)</option><option value="incluses">Taxes incluses (le total à la caisse)</option></select></div>
    <div><label class="f" for="pRegion">Taxes de la région</label><select id="pRegion"><option value="">Aucune ou autre</option>${REGIONS.map(r => `<option value="${r.code}" ${r.code === 'QC' ? 'selected' : ''}>${esc(r.name)} · ${String(r.rate).replace('.', ',')} %</option>`).join('')}</select></div></div>
   <p class="hint" id="pBudgetHint"></p>
   <label class="f" for="pReserve">Réserver dans les listes des autres à partir du</label><input type="date" id="pReserve" value="">
    <p class="hint">Avant cette date, chacun ne peut réserver que dans la liste de la personne qu'il a pigée : personne ne prend les plus belles idées d'une liste avant celui qui l'a pigée. Laissez vide pour permettre les réservations en tout temps.</p>

   <h3 class="mt">Qui participe ?</h3>
   <p class="hint">Les couples ne se pigent jamais entre eux.</p>
   <div class="row mt"><button type="button" class="btn sm ghost" id="pAll">Tout cocher</button><button type="button" class="btn sm ghost" id="pNone">Tout décocher</button><span class="hint" id="pCount"></span></div>
   <div class="checks mt">${v.members.map(m => `<label class="chk"><input type="checkbox" data-member="${esc(m.id)}" checked><span><b>${esc(m.name)}</b> ${tags(m, v)}</span></label>`).join('')}</div>

   <h3 class="mt">Règles</h3>
   ${v.families.length ? `<fieldset class="fams"><legend>Les membres d'une même famille ne se pigent pas, pour ces familles :</legend>
     ${v.families.map(f => `<label class="chk"><input type="checkbox" data-fam="${esc(f.id)}"><span>${esc(f.name)}<small>${esc(v.members.filter(m => m.families.includes(f.id)).map(m => m.name.split(' ')[0]).join(', '))}</small></span></label>`).join('')}
     <p class="hint">Cochez plutôt les petites familles (un couple et ses enfants) : avec les grandes, presque personne ne pourrait piger personne. Vous pourrez le changer ensuite.</p></fieldset>` : ''}
   <label class="chk"><input type="checkbox" id="pMutual"><span>Pas de réciprocité<small>Si A pige B, B ne pige pas A.</small></span></label>
   <label class="chk"><input type="checkbox" id="pManual"><span>La pige a déjà été faite ailleurs<small>Par exemple dans Pikkado : chacun indiquera la personne qu'il a pigée.</small></span></label>
   <p class="err" id="ePige" role="alert"></p>
   <div class="row mt"><button class="btn">Créer la pige</button><a class="btn ghost" href="#groupe=${esc(v.id)}">Annuler</a></div>
  </form>`;
}
function bindNewPige(v: GroupView): void {
  const boxes = $$<HTMLInputElement>('[data-member]');
  const count = () => { $('#pCount').textContent = `${boxes.filter(b => b.checked).length} sur ${boxes.length}`; };
  boxes.forEach(b => b.addEventListener('change', count)); count();
  $('#pAll').onclick = () => { boxes.forEach(b => b.checked = true); count(); };
  $('#pNone').onclick = () => { boxes.forEach(b => b.checked = false); count(); };
  const rule = () => ({ taxes: val('#pTaxes') || undefined, taxRegion: val('#pRegion') || undefined });
  const hint = () => { const t = budgetShort(val('#pBudget'), { ...rule(), taxRate: REGIONS.find(r => r.code === val('#pRegion'))?.rate } as never); $('#pBudgetHint').textContent = val('#pBudget') && val('#pTaxes') ? `Les participants liront : ${t}.` : ''; };
  ['#pBudget', '#pTaxes', '#pRegion'].forEach(s => $(s).addEventListener('input', hint));
  $('#fPige').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#ePige'); err.textContent = '';
    if (val('#pBudget').trim() && !val('#pTaxes')) { err.textContent = 'Le budget comprend-il les taxes ? Choisissez « Avant taxes » ou « Taxes incluses ».'; return; }
    const members = boxes.filter(b => b.checked).map(b => b.dataset.member);
    const b = $<HTMLButtonElement>('#fPige button.btn:not(.ghost)'); b.disabled = true;
    try {
      const c = await api<{ id: string; admin: string; name: string }>('POST', `/groupes/${encodeURIComponent(v.id)}/piges`, {
        name: val('#pName'), date: val('#pDate') || null, reserveFrom: val('#pReserve') || null, budget: val('#pBudget'), ...rule(), members,
        families: $$<HTMLInputElement>('[data-fam]').filter(x => x.checked).map(x => x.dataset.fam), noMutual: $<HTMLInputElement>('#pMutual').checked, manualDraw: $<HTMLInputElement>('#pManual').checked
      });
      store.put(c.id, { name: c.name, admin: c.admin });
      go('admin=' + c.admin); toast('Pige créée. Les participants la verront en se connectant.');
    } catch (x) { err.textContent = (x as Error).message; b.disabled = false; }
  });
}
