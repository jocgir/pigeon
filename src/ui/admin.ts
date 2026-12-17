// The organizer's space: participants and their links, sign-up link, draw rules, details, next edition.
import { REGIONS, budgetLines, cleanRule, type BudgetRule } from '../../shared/budget.ts';
import type { AdminView, AdminPerson } from '../../shared/api.ts';
import { $, $$, val, esc, app, store, toast, base, av, copy, share, lastSeen } from './dom.ts';
import { api, type Auth } from './api.ts';
import { top, FOOTER, fatal } from './layout.ts';

/** The organizer's view, with the organizer link it was loaded with. */
let A: AdminView & { token: string };

export async function viewAdmin(token: string): Promise<void> {
  try { A = { ...(await api<AdminView>('GET', '/admin', null, { admin: token })), token }; }
  catch (e) { return fatal((e as Error).message); }
  const me = A.people.find(p => p.is_admin);
  store.put(A.group.id, { name: A.group.name, admin: token, ...(me?.token ? { me: me.token } : {}) });
  renderAdmin();
}
/** A button that asks once more before acting: returns true on the second click. */
function sure(b: HTMLElement, text: string): boolean {
  if (b.dataset.sure) return true;
  b.dataset.sure = '1'; b.textContent = text; return false;
}
function renderAdmin(note?: string | null): void {
  const g = A.group, P = A.people, act = P.filter(p => p.active), joined = act.filter(p => p.joined).length;
  document.title = g.name + ' · Pigeon';
  const step = g.drawn ? 3 : act.length >= 3 ? 2 : 1;
  const inviteMsg = (p: AdminPerson) => `Salut ${p.name} ! Voici ton lien pour la pige « ${g.name} » :`;
  const me = P.find(p => p.is_admin);
  const lock = g.drawn ? 'disabled' : '';
  const manual = !!g.opts.manualDraw;
  // Pige d'un groupe : chacun y entre en se connectant. Aucun lien à envoyer, copier ou refaire.
  const grp = g.potluck;
  // Pige d'un groupe : le couple et les familles de chacun, tels qu'ils sont dans le groupe (lus dans Potluck, jamais copiés).
  const famName = new Map((A.families || []).map(f => [f.id, f.name]));
  const ties = (p: AdminPerson) => {
    const t = [p.partner ? `en couple avec ${esc(p.partner)}` : '', ...(p.families || []).map(f => esc(famName.get(f) || ''))].filter(Boolean);
    return t.length ? `<small class="ties">${t.join(' · ')}</small>` : '';
  };
  app.innerHTML = top(`<a class="btn sm gold" href="#g=${esc(g.id)}" id="toMe">Mon espace</a>`) + `
  <main class="wrap narrow stack">
   <section>
    <p class="hint" style="margin:0">Espace organisateur · édition ${g.edition}</p>
    <h1 style="font-size:clamp(30px,5vw,44px);margin-top:4px">${esc(g.name)}</h1>
    <div class="steps"><div class="${step > 1 ? 'done' : 'on'}"><b>1</b>${grp ? 'Participants' : 'Inviter'}</div><div class="${step === 2 ? 'on' : step > 2 ? 'done' : ''}"><b>2</b>Piger</div><div class="${step === 3 ? 'on' : ''}"><b>3</b>Échanger</div></div>
   </section>
   ${note ? `<div class="banner" role="status">${esc(note)}</div>` : ''}
   <section class="card">
    <div class="row"><h2 style="margin-right:auto">Participants · ${act.length}</h2><span class="tag ${joined === act.length ? 'ok' : 'wait'}">${joined} sur ${act.length} ${grp ? 'se sont connectés' : 'ont ouvert leur lien'}</span></div>
    <p class="hint">${grp ? 'Chacun voit cette pige en se connectant avec son compte : rien à envoyer. Vous ne voyez jamais qui a pigé qui.' : 'Envoyez à chacun <b>son</b> lien. Il ne sert qu\'une fois : ensuite, seule cette personne a accès à son espace. Vous ne pouvez donc pas voir qui elle a pigé.'}</p>
    <ul class="ppl mt">${P.map(p => `<li data-id="${esc(p.id)}">
      <div class="pn">${av(p.name, p.id)}<span class="nm">${esc(p.name)}${p.is_admin ? ' <span class="tag">vous</span>' : ''}${!p.active ? ' <span class="tag">ne participe pas</span>' : ''}${grp ? ties(p) : ''}</span>
       ${p.is_admin || !p.active ? '' : p.joined || p.seen ? `<span class="tag ok" ${p.seen ? `title="Dernière connexion : ${esc(lastSeen(p.seen))}"` : ''}>${p.seen ? `vu ${esc(lastSeen(p.seen))}` : grp ? 's\'est connecté·e' : 'a rejoint'}${p.wishes ? ` · ${p.wishes} idée${p.wishes > 1 ? 's' : ''}` : ''}</span>` : `<span class="tag wait">${grp ? 'jamais connecté·e' : 'lien pas encore ouvert'}</span>`}
       ${manual && p.active ? (p.declared ? '<span class="tag ok">a indiqué qui il a pigé</span>' : '<span class="tag wait">n\'a pas encore indiqué qui il a pigé</span>') : ''}
       ${!grp && !p.is_admin && p.invite ? `<button class="btn sm" data-act="share">Envoyer le lien</button>` : ''}
       <button class="ib" data-act="more" aria-label="Réglages de ${esc(p.name)}" aria-expanded="false">⋯</button>
      </div>
      <div class="more" hidden>
       ${grp ? '' : `<div><label for="sp-${esc(p.id)}">Conjoint·e (ne se pigent pas)</label><select id="sp-${esc(p.id)}" data-act="spouse" ${lock}><option value="">Aucun</option>${P.filter(q => q.id !== p.id).map(q => `<option value="${esc(q.id)}" ${p.spouse === q.id ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select></div>
       <div><label for="ex-${esc(p.id)}">Groupe d'exclusion</label><input type="text" id="ex-${esc(p.id)}" data-act="excl" value="${esc(p.excl || '')}" placeholder="ex. Enfants" maxlength="40" ${lock}></div>`}
       <div class="row">
        <label class="chk" style="border:0;padding:0;align-items:center"><input type="checkbox" data-act="active" ${p.active ? 'checked' : ''}><span>Participe</span></label>
        ${!grp && !p.is_admin && p.invite ? `<button class="btn sm ghost" data-act="copy">Copier le lien</button>` : ''}
        ${manual && p.declared ? `<button class="btn sm ghost" data-act="undeclare" title="En cas d'erreur : la personne indiquera de nouveau sa pige">Effacer sa pige</button>` : ''}
        ${!p.is_admin ? `${grp ? '' : '<button class="btn sm ghost" data-act="reinvite" title="Le lien actuel cessera de fonctionner">Nouveau lien</button>'}<button class="btn sm ghost" data-act="del">Retirer</button>` : ''}
       </div>
       ${g.drawn && !grp ? '<p class="hint" style="grid-column:1/-1">Conjoints et exclusions sont verrouillés pendant la pige.</p>' : ''}
      </div>
     </li>`).join('')}</ul>
    ${grp ? (A.candidates?.length ? `<form class="row mt" id="fAdd"><select id="addMember" style="flex:1;min-width:180px"><option value="">Ajouter un membre du groupe…</option>${A.candidates.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select><button class="btn">Ajouter</button></form>` : '<p class="hint mt">Tous les membres du groupe participent.</p>')
      : '<form class="row mt" id="fAdd"><input type="text" id="addName" placeholder="Ajouter un prénom" maxlength="60" style="flex:1;min-width:180px"><button class="btn">Ajouter</button></form>'}
    ${g.drawn ? '<p class="hint">Ajouter ou retirer quelqu\'un maintenant ne change le nom que d\'une seule personne.</p>' : ''}
   </section>

   ${grp ? '' : `<section class="card">
    <h2>Lien d'inscription</h2>
    <p class="hint">Plus simple pour un grand groupe : partagez ce lien dans la conversation de famille. Chacun choisit son prénom dans la liste ou s'ajoute lui-même${g.drawn ? ' (l\'ajout est fermé après la pige)' : ''}.</p>
    <div class="copy mt"><input type="text" readonly value="${esc(base() + '#join=' + g.join_code)}" aria-label="Lien d'inscription"><button class="btn ghost" id="cpJoin">Copier</button></div>
    <label class="chk mt" style="border:0;padding:6px 0 0"><input type="checkbox" id="oJoin" ${g.opts.openJoin !== false ? 'checked' : ''}><span>Inscriptions ouvertes</span></label>
   </section>`}

   <section class="card">
    <h2>La pige</h2>
    <label class="chk"><input type="checkbox" data-opt="manualDraw" ${manual ? 'checked' : ''} ${lock}><span>La pige a déjà été faite ailleurs<small>Par exemple dans Pikkado, ou dans un chapeau. Chaque participant indique, dans son espace, la personne qu'il a pigée ; il ne peut plus la changer ensuite, mais vous pouvez effacer une réponse en cas d'erreur. Pigeon vérifie que chacun donne à une seule personne et que personne n'est pigé deux fois. Vous ne voyez jamais qui a pigé qui.</small></span></label>
    ${manual ? '' : `<label class="chk"><input type="checkbox" data-opt="noSpouse" ${g.opts.noSpouse !== false ? 'checked' : ''} ${lock}><span>Les conjoints ne se pigent pas<small>${grp ? 'Les couples du groupe, tels qu\'ils sont dans le groupe.' : 'Définissez les couples dans les réglages ⋯ de chaque personne.'}</small></span></label>
    ${grp && A.families?.length ? `<fieldset class="fams"><legend>Les membres d'une même famille ne se pigent pas, pour ces familles :</legend>
      ${A.families.map(f => `<label class="chk"><input type="checkbox" data-fam="${esc(f.id)}" ${(g.opts.families || []).includes(f.id) ? 'checked' : ''} ${lock}><span>${esc(f.name)}<small>${esc(P.filter(p => p.active && p.families?.includes(f.id)).map(p => p.name.split(' ')[0]).join(', ') || 'aucun participant')}</small></span></label>`).join('')}
      <p class="hint">Les familles du groupe. Cochez plutôt les petites familles (un couple et ses enfants) : avec les grandes, presque personne ne pourrait piger personne.</p></fieldset>` : ''}
    <label class="chk"><input type="checkbox" data-opt="noMutual" ${g.opts.noMutual ? 'checked' : ''} ${lock}><span>Pas de réciprocité<small>Si Marc pige Sophie, Sophie ne pige pas Marc.</small></span></label>
    <label class="chk"><input type="checkbox" data-opt="noRepeat" ${g.opts.noRepeat !== false ? 'checked' : ''} ${lock}><span>Pas la même personne que l'an dernier<small>S'applique à partir de la deuxième édition du groupe.</small></span></label>
    <label class="chk"><input type="checkbox" data-opt="selfExcl" ${g.opts.selfExcl !== false ? 'checked' : ''} ${lock}><span>Exclusions personnelles<small>Chacun peut nommer, dans son espace, des personnes à qui il préfère ne pas donner : jusqu'à la moitié des autres participants (au moins 2). Personne ne voit ces choix, pas même vous.${g.opts.selfExcl !== false ? ` ${g.avoidCount ? `${g.avoidCount} exclusion${g.avoidCount > 1 ? 's' : ''} personnelle${g.avoidCount > 1 ? 's' : ''} pour l'instant.` : 'Aucune pour l\'instant.'}` : ''}</small></span></label>
`}
    <label class="chk"><input type="checkbox" data-opt="hideLists" ${g.opts.hideLists ? 'checked' : ''}><span>Chacun voit seulement la liste de la personne pigée<small>Sinon, toutes les listes sont visibles (pratique pour les cadeaux hors pige).</small></span></label>
    <p class="hint">Personne ne voit ces réglages, ni les exclusions.</p>
    <div class="row mt">${manual
      ? (g.drawn
        ? `<span class="tag ok" style="font-size:14px;padding:6px 12px">Pige complète ✓</span><span class="hint">Chacun donne à une personne et reçoit d'une personne.</span><button class="btn ghost" id="bCancel">Effacer toutes les réponses</button>`
        : `<span class="tag ${g.declared ? 'ok' : 'wait'}" style="font-size:14px;padding:6px 12px">${g.declared} sur ${act.length} ont indiqué leur pige</span>${g.declared ? '<button class="btn ghost" id="bCancel">Effacer toutes les réponses</button>' : ''}`)
      : g.drawn
      ? `<span class="tag ok" style="font-size:14px;padding:6px 12px">Pige faite ✓</span><button class="btn ghost" id="bRedo">Refaire la pige</button><button class="btn ghost" id="bCancel">Annuler la pige</button>`
      : `<button class="btn big gold" id="bDraw" ${act.length < 3 ? 'disabled' : ''}>Lancer la pige</button>${act.length < 3 ? '<span class="hint">Il faut au moins trois participants.</span>' : joined < act.length ? `<span class="hint">${act.length - joined} personne${act.length - joined > 1 ? 's ne se sont' : ' ne s\'est'} jamais connectée${act.length - joined > 1 ? 's' : ''} ; vous pouvez piger quand même.</span>` : ''}`}</div>
    <p class="err" id="eDraw" role="alert"></p>
   </section>

   <form class="card" id="fSet">
    <h2>Détails de l'échange</h2>
    <label class="f" for="sName">Nom du groupe</label><input type="text" id="sName" value="${esc(g.name)}" maxlength="80">
    <div class="cols" style="gap:12px"><div><label class="f" for="sDate">Date</label><input type="date" id="sDate" value="${esc(g.date || '')}"></div><div><label class="f" for="sBudget">Budget</label><input type="text" id="sBudget" value="${esc(g.budget || '')}" placeholder="40 $" maxlength="30"></div></div>
    <div class="cols" style="gap:12px">
     <div><label class="f" for="sTaxes">Le montant comprend</label><select id="sTaxes">
      <option value="avant" ${g.opts.taxes === 'avant' ? 'selected' : ''}>Avant taxes (le prix affiché)</option>
      <option value="incluses" ${g.opts.taxes === 'incluses' ? 'selected' : ''}>Taxes incluses (le total à la caisse)</option>
      <option value="" ${g.opts.taxes ? '' : 'selected'}>Sans précision</option></select></div>
     <div><label class="f" for="sRegion">Taxes de la région</label><select id="sRegion"><option value="">Autre (taux à entrer)</option>${REGIONS.map(r => `<option value="${r.code}" ${g.opts.taxRegion === r.code ? 'selected' : ''}>${esc(r.name)} · ${String(r.rate).replace('.', ',')} %</option>`).join('')}</select></div>
    </div>
    <div id="sRateRow" ${g.opts.taxRegion ? 'hidden' : ''}><label class="f" for="sRate">Taux de taxes (%)</label><input type="text" id="sRate" inputmode="decimal" maxlength="6" placeholder="Ex. 8,875" value="${g.opts.taxRegion || !g.opts.taxRate ? '' : esc(String(g.opts.taxRate).replace('.', ','))}"></div>
    <p class="hint" id="sBudgetHint"></p>
    <label class="f" for="sReserve">Réserver dans les listes des autres à partir du</label><input type="date" id="sReserve" value="${esc(g.opts.reserveFrom || '')}">
    <p class="hint">Avant cette date, chacun ne peut réserver que dans la liste de la personne qu'il a pigée : personne ne prend les plus belles idées d'une liste avant celui qui l'a pigée. Laissez vide pour permettre les réservations en tout temps.</p>
    <label class="f" for="sMsg">Mot de l'organisateur</label><textarea id="sMsg" maxlength="500" placeholder="On se retrouve chez grand-maman à 17 h. Cadeaux faits main bienvenus !">${esc(g.message || '')}</textarea>
    <div class="row mt"><button class="btn">Enregistrer</button></div>
   </form>

   ${g.drawn ? `<section class="card"><h2>L'an prochain</h2><p class="hint">Gardez le même groupe : les participants, les couples et les listes restent, et Pigeon évitera de redonner la même personne.</p><button class="btn ghost mt" id="bEdition">Commencer l'édition ${g.edition + 1}</button></section>` : ''}

   ${grp ? '' : `<section class="card"><h2>Votre lien d'organisateur</h2><p class="hint">Gardez-le pour revenir ici depuis un autre appareil. Ne le partagez pas.</p>
    <div class="copy mt"><input type="text" readonly value="${esc(base() + '#admin=' + A.token)}" aria-label="Lien d'organisateur"><button class="btn ghost" id="cpAdmin">Copier</button></div></section>`}

   <details class="card danger"><summary><h2 style="display:inline">Supprimer cette pige</h2></summary>
    <form id="fDelete" autocomplete="off">
     <p class="hint">Tout disparaît, pour de bon : les participants, leurs listes de souhaits, la pige, les messages, et les éditions des années passées. Personne ne pourra plus l'ouvrir. On ne peut pas revenir en arrière.</p>
     <label class="f" for="dName">Pour confirmer, tapez le nom de la pige : <b>${esc(g.name)}</b></label><input type="text" id="dName" maxlength="80">
     <p class="err" id="eDelete" role="alert"></p>
     <button class="btn danger mt">Supprimer définitivement</button>
    </form></details>
  </main>${FOOTER}`;

  const T: Auth = { admin: A.token };
  // Calls the API, then draws the new view it returns (with its note about the draw, if any).
  const run = async (fn: () => Promise<AdminView>, errEl?: HTMLElement): Promise<void> => {
    try { const d = await fn(); if (d && d.group) { A = { ...d, token: A.token }; renderAdmin(d.note); } }
    catch (e) { if (errEl) errEl.textContent = (e as Error).message; else toast((e as Error).message, 4000); }
  };
  const ppl = $('.ppl', app);
  ppl.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-act]'); if (!b) return;
    const li = b.closest('li') as HTMLElement, p = A.people.find(x => x.id === li.dataset.id) as AdminPerson;
    const link = p.invite ? base() + '#invite=' + p.invite : '';
    if (b.dataset.act === 'more') { const m = $('.more', li); m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden)); }
    if (b.dataset.act === 'share') share(inviteMsg(p), link, 'Pigeon');
    if (b.dataset.act === 'copy') copy(link);
    if (b.dataset.act === 'reinvite') run(() => api('POST', `/admin/people/${p.id}/invite`, null, T)).then(() => toast(`Nouveau lien pour ${p.name}. L'ancien ne fonctionne plus.`));
    if (b.dataset.act === 'del' && sure(b, 'Confirmer ?')) run(() => api('DELETE', `/admin/people/${p.id}`, null, T));
    if (b.dataset.act === 'undeclare' && sure(b, 'Confirmer : effacer sa pige ?')) run(() => api('POST', `/admin/people/${p.id}/undeclare`, null, T)).then(() => toast(`${p.name} pourra indiquer de nouveau sa pige.`));
  });
  ppl.addEventListener('change', e => {
    const el = e.target as HTMLInputElement, li = el.closest('li'); if (!li) return; const id = li.dataset.id as string;
    const k = el.dataset.act; if (!k) return;
    const body = k === 'spouse' ? { spouse: el.value || null } : k === 'excl' ? { excl: el.value } : k === 'active' ? { active: el.checked } : null;
    // After a change, the person's settings stay open.
    if (body) run(() => api('PATCH', `/admin/people/${id}`, body, T)).then(() => { const l = $(`li[data-id="${CSS.escape(id)}"]`, app); if (l && k !== 'active') $('.more', l).hidden = false; });
  });
  $('#fAdd')?.addEventListener('submit', e => {
    e.preventDefault();
    if (grp) { const m = val('#addMember'); if (m) run(() => api('POST', '/admin/people', { member: m }, T)); return; }
    const n = val('#addName').trim(); if (n) run(() => api('POST', '/admin/people', { name: n }, T));
  });
  const cpJoin = $('#cpJoin') as HTMLElement | null; if (cpJoin) cpJoin.onclick = () => copy(base() + '#join=' + g.join_code);
  const cpAdmin = $('#cpAdmin') as HTMLElement | null; if (cpAdmin) cpAdmin.onclick = () => copy(base() + '#admin=' + A.token);
  const oJoin = $('#oJoin') as HTMLInputElement | null; if (oJoin) oJoin.onchange = e => run(() => api('PATCH', '/admin', { opts: { openJoin: (e.target as HTMLInputElement).checked } }, T));
  $$<HTMLInputElement>('[data-fam]', app).forEach(c => c.onchange = () =>
    run(() => api('PATCH', '/admin', { opts: { families: $$<HTMLInputElement>('[data-fam]', app).filter(x => x.checked).map(x => x.dataset.fam) } }, T)));
  $$<HTMLInputElement>('[data-opt]', app).forEach(c => c.onchange = () => {
    // Revenir à une pige faite par Pigeon efface les réponses déjà données.
    if (c.dataset.opt === 'manualDraw' && !c.checked && g.declared && !confirm(`Les ${g.declared} réponses déjà données seront effacées. Continuer ?`)) { c.checked = true; return; }
    run(() => api('PATCH', '/admin', { opts: { [c.dataset.opt as string]: c.checked } }, T));
  });
  $('#fSet').addEventListener('submit', e => {
    e.preventDefault();
    run(() => api('PATCH', '/admin', { name: val('#sName'), date: val('#sDate') || null, budget: val('#sBudget'), message: val('#sMsg'), opts: { ...budgetRule(), reserveFrom: val('#sReserve') || null } }, T)).then(() => toast('Enregistré'));
  });
  // Le budget tel que les participants le liront, à mesure qu'on le règle.
  // null plutôt que rien : « Sans précision » ou « Autre » doivent aussi effacer l'ancien réglage.
  const budgetRule = (): Record<keyof BudgetRule, string | number | null> => {
    const region = REGIONS.find(r => r.code === val('#sRegion'));
    return { taxes: val('#sTaxes') || null, taxRegion: region?.code ?? null, taxRate: region ? region.rate : Number(val('#sRate').replace(',', '.')) || null };
  };
  const preview = () => {
    $('#sRateRow').hidden = !!val('#sRegion');
    const b = budgetLines(val('#sBudget'), cleanRule(budgetRule()));
    $('#sBudgetHint').textContent = b ? `Les participants liront : ${b.main}.${b.guide ? ' ' + b.guide : ''}` : '';
  };
  ['#sBudget', '#sTaxes', '#sRegion', '#sRate'].forEach(s => $(s).addEventListener('input', preview));
  preview();
  const draw = (b: HTMLButtonElement) => {
    b.disabled = true;
    run(() => api('POST', '/admin/draw', null, T), $('#eDraw')).then(() => { if (A.group.drawn) toast('Pige faite ! Chacun peut maintenant découvrir son nom.', 3500); b.disabled = false; });
  };
  const btn = (s: string) => $<HTMLButtonElement>(s) as HTMLButtonElement | null;
  const bDraw = btn('#bDraw'); if (bDraw) bDraw.onclick = () => draw(bDraw);
  const bRedo = btn('#bRedo'); if (bRedo) bRedo.onclick = () => { if (sure(bRedo, 'Tout le monde changera de nom. Confirmer ?')) draw(bRedo); };
  const bCancel = btn('#bCancel'); if (bCancel) bCancel.onclick = () => {
    if (sure(bCancel, manual ? 'Tout le monde devra indiquer sa pige de nouveau. Confirmer ?' : 'Confirmer l\'annulation ?')) run(() => api('DELETE', '/admin/draw', null, T));
  };
  const bEdition = btn('#bEdition'); if (bEdition) bEdition.onclick = () => {
    if (sure(bEdition, 'Confirmer : nouvelle pige à faire')) run(() => api('POST', '/admin/edition', null, T)).then(() => toast('Nouvelle édition prête. Lancez la pige quand vous voulez.'));
  };
  if (!me?.token) $('#toMe').remove();
  $('#fDelete').addEventListener('submit', async e => {
    e.preventDefault();
    const b = $<HTMLButtonElement>('#fDelete button'); b.disabled = true; $('#eDelete').textContent = '';
    try {
      await api('POST', '/admin/supprimer', { confirm: val('#dName') }, T);
      const s = store.get(); delete s.groups[g.id]; store.set(s); // cet appareil oublie la pige
      location.hash = ''; toast(`La pige « ${g.name} » est supprimée.`);
    } catch (err) { $('#eDelete').textContent = (err as Error).message; b.disabled = false; }
  });
}
