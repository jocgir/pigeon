// A participant's space: who they drew, the lists, their own list, exclusions and anonymous messages.
import { budgetLines, budgetShort, othersLocked } from '../../shared/budget.ts';
import type { MeView, Message, PublicGroup, AvoidResponse } from '../../shared/api.ts';
import { $, $$, val, esc, app, store, toast, base, av, copy, fmtDate, daysTo, when } from './dom.ts';
import { api, type Auth } from './api.ts';
import { top, PIGEON, FOOTER, fatal } from './layout.ts';
import { wishList, mineList } from './wishes.ts';
import { sortable } from './sortable.ts';
import { MAX_LINKS, type Wish } from '../../shared/api.ts';

let M: MeView | null = null, meTok: string | null = null;
/** The wish being edited in the form (null: the form adds a new one). */
let editing: Wish | null = null;
/** An imported picture has no address to show: the field stays empty, and empty keeps it. */
const imageField = (w: Wish): string => w.image && !w.image.startsWith('/api/') ? w.image : '';
const auth = (): Auth => ({ me: meTok as string });
const reload = async (): Promise<void> => { M = await api<MeView>('GET', '/me', null, auth()); renderMe(); };

/** fromLink: opened from a #me=… link, which becomes #g=… ; welcome: just joined. */
export async function viewMe(token: string, fromLink?: boolean, welcome?: boolean): Promise<void> {
  meTok = token;
  try { M = await api<MeView>('GET', '/me', null, { me: token }); } catch (e) { return fatal((e as Error).message); }
  store.put(M.group.id, { name: M.group.name, me: token });
  if (fromLink) history.replaceState(null, '', '#g=' + M.group.id);
  renderMe(welcome);
}
// Whether this device already revealed the name drawn (the envelope opens once).
// Discrétion : le nom de la personne pigée n'est jamais affiché d'office. On le demande, on confirme que personne
// ne regarde, il s'affiche ; « Cacher », ou quitter la page, le cache de nouveau. Rien n'est retenu sur l'appareil.
let reveal: 'hidden' | 'asking' | 'shown' = 'hidden';
// Les listes ouvertes, le temps de la visite : tout se replie quand on quitte la page ou l'onglet.
const openLists = new Set<string>();
const hideName = (): void => { if (reveal !== 'hidden' || openLists.size) { reveal = 'hidden'; openLists.clear(); if (M) renderMe(); } };
document.addEventListener('visibilitychange', () => { if (document.hidden) hideName(); });
addEventListener('hashchange', () => { reveal = 'hidden'; openLists.clear(); });

function renderMe(welcome?: boolean): void {
  const m = M as MeView, g = m.group, rec = m.recipient, d = daysTo(g.date);
  // Pige manuelle : la pige a été faite ailleurs ; chacun connaît déjà son nom, pas d'enveloppe à ouvrir.
  const manual = !!g.opts.manualDraw, drawn = g.drawn || manual;
  document.title = g.name + ' · Pigeon';
  const seen = !!rec; // ses idées et les messages restent sous un titre neutre : seul l'encadré peut montrer le nom
  const recList = rec && m.lists.find(l => l.id === rec.id);
  // Toutes les listes, la sienne comprise : qu'une liste manque trahirait la personne pigée.
  // « Chacun voit seulement la liste de sa personne pigée » : le serveur n'envoie que celle-là ; la montrer sous son nom la trahirait.
  const others = g.opts.hideLists ? [] : m.lists;
  // Avant la date de l'organisateur, on ne réserve que dans la liste de sa personne pigée (plus haut, sous un titre neutre).
  const locked = othersLocked(g.opts) ? new Date(g.opts.reserveFrom + 'T12:00:00').toLocaleDateString('fr-CA', { day: 'numeric', month: 'long' }) : '';
  const saved = store.get().groups[g.id] || {};
  app.innerHTML = top(saved.admin ? `<a class="btn sm gold" href="#admin=${esc(saved.admin)}">Organiser</a>` : '') + `
  <main class="wrap narrow stack">
   ${welcome ? `<div class="banner">Bienvenue, ${esc(m.me.name)} ! Ajoutez cette page à vos favoris ou à l'écran d'accueil pour y revenir.</div>` : ''}
   ${m.me.changed && rec ? `<div class="banner">Petit changement : la personne que vous avez pigée n'est plus la même. Voici votre nouveau nom.<button class="btn sm ghost" id="okChange">Compris</button></div>` : ''}
   <section>
    <p class="hint" style="margin:0">Salut ${esc(m.me.name)} · ${g.count} participants</p>
    <h1 style="font-size:clamp(30px,5vw,44px);margin-top:4px">${esc(g.name)}</h1>
   </section>
   ${!m.me.active ? `<div class="note">Vous ne participez pas à la pige de cette édition, mais vous pouvez consulter les listes.</div>` : ''}
   ${manual && !rec && m.me.active ? declareCard(m) : ''}
   ${drawn && rec ? (reveal === 'shown'
     ? `<div class="reveal"><small>Vous avez pigé</small><div class="who open">${esc(rec.name)}</div>${facts(g, d)}<button class="btn sm ghost mt" id="bHide">Cacher le nom</button></div>`
     : reveal === 'asking'
     ? `<div class="reveal"><div class="env">Personne ne regarde votre écran ?</div><small>Le nom va s'afficher en grand.</small><div class="row mt" style="justify-content:center"><button class="btn gold" id="bShow">Oui, afficher</button><button class="btn ghost" id="bHide">Annuler</button></div></div>`
     : `<button class="reveal closed" id="bReveal"><div style="max-width:160px;margin:0 auto">${PIGEON}</div><div class="env">${manual ? 'Votre pige est enregistrée' : 'Votre pigeon est arrivé !'}</div><small>Le nom reste caché, par discrétion. Touchez ici pour le voir.</small>${facts(g, d)}</button>`)
     + (manual && !g.drawn ? `<p class="hint center">${g.declared} participants sur ${g.count} ont indiqué leur pige.</p>` : '')
    : drawn ? '' : `<div class="reveal"><div style="max-width:160px;margin:0 auto">${PIGEON}</div><div class="env">La pige n'est pas encore faite</div><small>Vous verrez votre nom ici dès que l'organisateur lance la pige. En attendant, remplissez votre liste !</small>${facts(g, d)}</div>`}
   ${budgetNote(g)}
   ${g.message ? `<div class="note"><b>Mot de l'organisateur</b><br>${esc(g.message).replace(/\n/g, '<br>')}</div>` : ''}

   ${rec && seen ? `<section class="card"><details class="lst" data-lst="pige"><summary>Les idées de votre personne pigée<span class="tag">${recList?.wishes.length || 0} idée${(recList?.wishes.length || 0) > 1 ? 's' : ''}</span></summary>${wishList(recList?.wishes || [], 'Votre personne pigée')}</details></section>` : ''}

   ${drawn && rec && seen ? `<section class="card"><h2>Écrire à votre personne pigée</h2><p class="hint">Anonyme : elle ne saura pas que c'est vous, et peut vous répondre. Une taille, une couleur préférée, une allergie ?</p>${chat(m.toRecipient, true, 'Votre personne pigée')}<form class="row" data-to="recipient"><input type="text" maxlength="1000" placeholder="Votre message" style="flex:1" aria-label="Message à votre personne pigée"><button class="btn">Envoyer</button></form></section>` : ''}
   ${drawn && m.hasSanta ? `<section class="card"><h2>Votre père Noël secret</h2><p class="hint">La personne qui vous a pigé peut vous écrire ici. Vous pouvez lui répondre, sans savoir qui c'est.</p>${chat(m.fromSanta, false)}<form class="row" data-to="santa"><input type="text" maxlength="1000" placeholder="Écrire à votre père Noël secret" style="flex:1" aria-label="Message à votre père Noël secret"><button class="btn">Envoyer</button></form></section>` : ''}

   <section class="card" id="mine"><h2>Ma liste de souhaits</h2><p class="hint">Vous ne verrez jamais si une idée a été réservée : la surprise reste entière.</p>
    ${mineList(m.mine)}
    <form id="fWish" class="mt" autocomplete="off">
     ${editing ? `<h3>Modifier « ${esc(editing.title)} »</h3>` : ''}
     <label class="f" for="wTitle">Une idée de cadeau</label><input type="text" id="wTitle" maxlength="140" placeholder="Un livre de recettes végé" required value="${esc(editing?.title || '')}">
     <label class="f" for="wLinks">Liens (facultatif, un par ligne, jusqu'à ${MAX_LINKS})</label><textarea id="wLinks" rows="2" style="min-height:60px" placeholder="https://www.renaud-bray.com/…&#10;Une librairie ou un commerce d'ici d'abord, si possible">${esc((editing?.links || []).map(l => l.url).join('\n'))}</textarea>
     <div class="cols" style="gap:12px"><div><label class="f" for="wImage">Image (adresse, facultatif)</label><input type="text" id="wImage" maxlength="600" placeholder="${editing?.image && !imageField(editing) ? 'Image importée : laissez vide pour la garder' : 'https://…/image.jpg'}" inputmode="url" value="${esc(editing ? imageField(editing) : '')}"></div><div><label class="f" for="wPrice">Prix approx.</label><input type="text" id="wPrice" maxlength="30" placeholder="25 $" value="${esc(editing?.price || '')}"></div></div>
     ${editing?.image ? '<label class="chk" style="border:0;padding:8px 0 0"><input type="checkbox" id="wNoImage"><span>Enlever l\'image</span></label>' : ''}
     <label class="f" for="wNote">Précisions</label><input type="text" id="wNote" maxlength="400" placeholder="Taille M, couleur foncée…" value="${esc(editing?.note || '')}">
     <div class="row mt"><button class="btn">${editing ? 'Enregistrer' : 'Ajouter à ma liste'}</button>${editing ? '<button type="button" class="btn ghost" id="wCancel">Annuler</button>' : ''}</div>
    </form>
   </section>

   ${avoidCard(m)}

   ${others.length ? `<section class="card"><h2>Toutes les listes</h2><p class="hint">Pour un cadeau hors pige ou un cadeau de groupe. Réservez une idée pour éviter les doublons ; son auteur ne le verra pas.${locked ? ` <b>Par respect pour chacun, on ne peut réserver ici qu'à partir du ${esc(locked)}</b> : d'ici là, les idées d'une liste vont d'abord à la personne qui l'a pigée.` : ''}</p>${others.map(l => `<details class="lst" data-lst="${esc(l.id)}"><summary>${av(l.name, l.id)}${esc(l.name)}<span class="tag">${l.wishes.length} idée${l.wishes.length > 1 ? 's' : ''}</span></summary>${wishList(l.wishes, l.name, locked)}</details>`).join('')}</section>` : ''}

   ${g.potluck ? '' : `<section class="card"><h2>Sur un autre appareil</h2><p class="hint">Ce lien ouvre votre espace personnel. Gardez-le pour vous : il donne accès à votre pige.</p>
    <div class="copy mt"><input type="text" readonly value="${esc(base() + '#me=' + meTok)}" aria-label="Votre lien personnel"><button class="btn ghost" id="cpMe">Copier</button></div></section>`}
  </main>${FOOTER}`;

  const T = auth();
  // Les listes restent repliées ; celles qu'on a ouvertes le restent quand la page se redessine (après « Je m'en occupe »).
  $$<HTMLDetailsElement>('details[data-lst]', app).forEach(d => {
    d.open = openLists.has(d.dataset.lst as string);
    d.ontoggle = () => { if (d.open) openLists.add(d.dataset.lst as string); else openLists.delete(d.dataset.lst as string); };
  });
  ($('#bReveal') as HTMLElement | null)?.addEventListener('click', () => { reveal = 'asking'; renderMe(); });
  ($('#bShow') as HTMLElement | null)?.addEventListener('click', () => { reveal = 'shown'; renderMe(); });
  ($('#bHide') as HTMLElement | null)?.addEventListener('click', hideName);
  ($('#okChange') as HTMLElement | null)?.addEventListener('click', async () => { await api('POST', '/me/seen-change', null, T).catch(() => {}); m.me.changed = false; renderMe(); });
  const cpMe = $('#cpMe') as HTMLElement | null; if (cpMe) cpMe.onclick = () => copy(base() + '#me=' + meTok);
  $$<HTMLFormElement>('form[data-to]', app).forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault(); const i = $<HTMLInputElement>('input', f); if (!i.value.trim()) return;
    try { await api('POST', '/me/messages', { to: f.dataset.to, body: i.value }, T); await reload(); toast('Message envoyé'); } catch (err) { toast((err as Error).message, 4000); }
  }));
  // Ma liste : glisser une idée pour changer l'ordre.
  const wl = $('#mine .wl') as HTMLElement | null;
  if (wl) sortable(wl, 'li[data-wid]', ids => {
    m.mine = ids.map(id => m.mine.find(w => w.id === id)).filter(w => !!w);
    api('POST', '/me/wishes-order', { ids }, T).catch(err => toast(err.message));
  });
  $('#fWish').addEventListener('submit', async e => {
    e.preventDefault();
    const body: Record<string, unknown> = { title: val('#wTitle'), links: val('#wLinks'), price: val('#wPrice'), note: val('#wNote') };
    const image = val('#wImage').trim();
    try {
      if (editing) {
        // Ce que le propriétaire enregistre n'est plus « suggéré ». L'image ne change que si on y touche.
        body.confirm = true;
        if (($('#wNoImage') as HTMLInputElement | null)?.checked) body.image = null;
        else if (image !== imageField(editing)) body.image = image || (editing.image?.startsWith('/api/') ? undefined : null);
        if (body.image === undefined) delete body.image;
        await api('PATCH', `/me/wishes/${editing.id}`, body, T);
        editing = null; await reload(); toast('Enregistré');
      } else {
        if (image) body.image = image;
        await api('POST', '/me/wishes', body, T);
        await reload(); ($('#wTitle') as HTMLElement | null)?.focus(); toast('Ajouté à votre liste');
      }
    } catch (err) { toast((err as Error).message, 4000); }
  });
  ($('#wCancel') as HTMLElement | null)?.addEventListener('click', () => { editing = null; renderMe(); });
  $$('.chat', app).forEach(c => c.scrollTop = c.scrollHeight);
  renderAvoid(m);
  const fDeclare = $('#fDeclare') as HTMLFormElement | null;
  fDeclare?.addEventListener('submit', async e => {
    e.preventDefault();
    const sel = $<HTMLSelectElement>('select', fDeclare), b = $<HTMLButtonElement>('button', fDeclare), err = $('.err', fDeclare);
    const who = sel.selectedOptions[0]?.textContent || '';
    if (!sel.value) { err.textContent = 'Choisissez la personne que vous avez pigée.'; return; }
    if (b.dataset.sure !== sel.value) { b.dataset.sure = sel.value; b.textContent = `Confirmer : j'ai pigé ${who}`; err.textContent = ''; return; }
    b.disabled = true;
    try { await api('PUT', '/me/draw', { receiver: sel.value }, T); await reload(); toast('C\'est noté !'); }
    catch (x) { err.textContent = (x as Error).message; b.disabled = false; delete b.dataset.sure; b.textContent = 'C\'est ma pige'; }
  });
  ($('#fAvoid') as HTMLElement | null)?.addEventListener('change', async e => {
    const boxes = $$<HTMLInputElement>('#fAvoid input[type=checkbox]', app);
    const ids = boxes.filter(c => c.checked).map(c => c.value);
    if (ids.length > m.me.maxAvoid) { (e.target as HTMLInputElement).checked = false; return toast(`Au plus ${m.me.maxAvoid} personnes.`); }
    boxes.forEach(c => c.disabled = true);
    try { const d = await api<AvoidResponse>('PUT', '/me/avoid', { ids }, T); m.me.avoid = d.avoid; toast('Enregistré. Personne ne le saura.'); }
    catch (err) { toast((err as Error).message, 4000); }
    renderAvoid(m);
  });
}
/** Pige manuelle : « Qui avez-vous pigé ? », une seule fois. */
function declareCard(m: MeView): string {
  const cand = m.people.filter(p => p.id !== m.me.id);
  return `<form class="card" id="fDeclare"><h2>Qui avez-vous pigé ?</h2>
   <p class="hint">La pige a déjà été faite (par exemple dans Pikkado). Indiquez la personne que vous avez pigée : vous ne pourrez plus la changer ensuite. Personne d'autre ne verra votre réponse, pas même l'organisateur.</p>
   <label class="f" for="dWho">J'ai pigé</label><select id="dWho"><option value="">Choisir…</option>${cand.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>
   <p class="err" role="alert"></p>
   <button class="btn mt">C'est ma pige</button></form>`;
}
function avoidCard(m: MeView): string {
  const g = m.group;
  if (g.opts.selfExcl === false || g.opts.manualDraw || !m.me.active) return '';
  const cand = m.people.filter(p => p.id !== m.me.id);
  if (!cand.length) return '';
  return `<section class="card" id="avoid"><h2>À qui je préfère ne pas donner</h2>
   <p class="hint">Facultatif. Si vous seriez vraiment mal à l'aise de piger quelqu'un, cochez son nom. C'est à sens unique et confidentiel : personne ne le saura, pas même l'organisateur.${g.drawn ? '' : ' Vos choix sont verrouillés dès que la pige est faite.'}</p>
   ${g.drawn ? '' : `<div class="note mt"><b>Avec modération, s'il vous plaît.</b> Chaque exclusion enlève des possibilités au tirage, et celles de tout le monde s'additionnent : si plusieurs personnes en cochent beaucoup, la pige peut devenir impossible pour tout le groupe. Gardez-les pour les vrais malaises. Vous ne connaissez pas quelqu'un ? Sa liste de souhaits et la messagerie anonyme sont là pour vous aider.</div>`}
   ${g.drawn ? `<p class="note mt">La pige est faite : ${m.me.avoid.length ? `vos exclusions (${m.me.avoid.map(id => esc(cand.find(p => p.id === id)?.name || '?')).join(', ')}) ont été respectées.` : 'vous n\'aviez exclu personne.'} Vous pourrez les changer à la prochaine pige.</p>`
    : `<form id="fAvoid" class="mt">${cand.map(p => `<label class="chk"><input type="checkbox" value="${esc(p.id)}"><span>${esc(p.name)}</span></label>`).join('')}</form><p class="hint" id="avoidCount" aria-live="polite"></p>`}
  </section>`;
}
function renderAvoid(m: MeView): void {
  const boxes = $$<HTMLInputElement>('#fAvoid input[type=checkbox]', app);
  const n = m.me.avoid.length;
  boxes.forEach(c => { c.checked = m.me.avoid.includes(c.value); c.disabled = !c.checked && n >= m.me.maxAvoid; });
  const el = $('#avoidCount') as HTMLElement | null; if (!el) return;
  el.className = n > 2 ? 'banner mt' : 'hint';
  el.textContent = n > 2 ? `Vous avez exclu ${n} personnes sur ${boxes.length}. C'est beaucoup : plus il y a d'exclusions, plus la pige risque d'être impossible. Ne gardez que celles qui comptent vraiment.`
    : n ? `${n} exclusion${n > 1 ? 's' : ''}.${n >= m.me.maxAvoid ? ' C\'est le maximum.' : ''}` : `Aucune exclusion. Maximum ${m.me.maxAvoid}, mais le moins possible.`;
}
/** The budget, always in sight: what it includes, and the other amount as a guide. */
function budgetNote(g: PublicGroup): string {
  const b = budgetLines(g.budget, g.opts);
  return b ? `<div class="note"><b>Budget : ${esc(b.main)}</b>${b.guide ? `<br>${esc(b.guide)}` : ''}</div>` : '';
}
/** Budget and countdown, under the name drawn. */
function facts(g: PublicGroup, d: number | null): string {
  const f: string[] = []; if (g.budget) f.push(`Budget ${esc(budgetShort(g.budget, g.opts))}`);
  if (g.date && d !== null) f.push(d > 1 ? `Dans ${d} jours · ${esc(fmtDate(g.date))}` : d === 1 ? 'C\'est demain !' : d === 0 ? 'C\'est aujourd\'hui !' : esc(fmtDate(g.date)));
  return f.length ? `<div class="facts">${f.map(x => `<span>${x}</span>`).join('')}</div>` : '';
}
/** A message thread. iAmGiver: the thread with the person I drew (named recipient), else with my secret Santa. */
function chat(ms: Message[], iAmGiver: boolean, recipient?: string): string {
  if (!ms.length) return '<p class="empty">Aucun message pour l\'instant.</p>';
  return `<div class="chat">${ms.map(x => {
    const mine = iAmGiver ? x.from_giver : !x.from_giver;
    return `<div class="msg ${mine ? 'me' : ''}">${esc(x.body)}<time>${mine ? 'Vous' : iAmGiver ? esc(recipient) : 'Père Noël secret'} · ${esc(when(x.at))}</time></div>`;
  }).join('')}</div>`;
}
/** Clicks in a participant's space: reserving an idea, deleting or moving one of mine. Registered once (main.ts). */
export async function onMeClick(e: MouseEvent): Promise<void> {
  if (!M || !meTok) return; const T = auth(), t = e.target as Element;
  const r = t.closest<HTMLElement>('[data-reserve]');
  if (r) { try { await api('POST', `/wishes/${r.dataset.reserve}/reserve`, null, T); await reload(); } catch (err) { toast((err as Error).message, 4000); } return; }
  const li = t.closest<HTMLElement>('[data-wid]'); if (!li) return;
  const wid = li.dataset.wid as string;
  if (t.closest('[data-editw]')) {
    editing = M.mine.find(w => w.id === wid) || null; renderMe();
    $('#fWish').scrollIntoView({ behavior: 'smooth', block: 'center' }); ($('#wTitle') as HTMLElement | null)?.focus({ preventScroll: true }); return;
  }
  if (t.closest('[data-okw]')) { await api('PATCH', `/me/wishes/${wid}`, { confirm: true }, T).catch(err => toast(err.message)); await reload(); toast('Merci !'); return; }
  if (t.closest('[data-delw]')) {
    // Le ✕ est petit et voisin du ✏️ : au doigt, on le touche sans le vouloir. On demande avant d'effacer.
    const w = M.mine.find(x => x.id === wid);
    if (!confirm(`Supprimer « ${w?.title || 'cette idée'} » de votre liste ?`)) return;
    await api('DELETE', `/me/wishes/${wid}`, null, T).catch(err => toast(err.message)); await reload(); return; }
}
