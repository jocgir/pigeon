// A participant's space: who they drew, the lists, their own list, exclusions and anonymous messages.
import type { MeView, Message, PublicGroup, AvoidResponse } from '../../shared/api.ts';
import { $, $$, val, esc, app, store, toast, base, av, copy, fmtDate, daysTo, when } from './dom.ts';
import { api, type Auth } from './api.ts';
import { top, PIGEON, FOOTER, fatal } from './layout.ts';
import { wishList, mineList } from './wishes.ts';

let M: MeView | null = null, meTok: string | null = null;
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
const revealedKey = (m: MeView): string => `pigeon-seen-${m.group.id}-${m.group.edition}-${m.recipient?.id}`;

function renderMe(welcome?: boolean): void {
  const m = M as MeView, g = m.group, rec = m.recipient, d = daysTo(g.date);
  // Pige manuelle : la pige a été faite ailleurs ; chacun connaît déjà son nom, pas d'enveloppe à ouvrir.
  const manual = !!g.opts.manualDraw, drawn = g.drawn || manual;
  document.title = g.name + ' · Pigeon';
  let seen = manual; try { seen = seen || localStorage.getItem(revealedKey(m)) === '1'; } catch {}
  const recList = rec && m.lists.find(l => l.id === rec.id);
  const others = m.lists.filter(l => !rec || l.id !== rec.id);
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
   ${drawn && rec ? (seen
     ? `<div class="reveal"><small>Vous avez pigé</small><div class="who${manual ? '' : ' open'}">${esc(rec.name)}</div>${facts(g, d)}</div>${manual && !g.drawn ? `<p class="hint center">${g.declared} participants sur ${g.count} ont indiqué leur pige.</p>` : ''}`
     : `<button class="reveal closed" id="bReveal"><div style="max-width:160px;margin:0 auto">${PIGEON}</div><div class="env">Votre pigeon est arrivé !</div><small>Touchez pour découvrir qui vous avez pigé. Assurez-vous que personne ne regarde.</small></button>`)
    : drawn ? '' : `<div class="reveal"><div style="max-width:160px;margin:0 auto">${PIGEON}</div><div class="env">La pige n'est pas encore faite</div><small>Vous verrez votre nom ici dès que l'organisateur lance la pige. En attendant, remplissez votre liste !</small>${facts(g, d)}</div>`}
   ${g.message ? `<div class="note"><b>Mot de l'organisateur</b><br>${esc(g.message).replace(/\n/g, '<br>')}</div>` : ''}

   ${rec && seen ? `<section class="card"><h2>Les idées de ${esc(rec.name)}</h2>${wishList(recList?.wishes || [], rec.name || '')}</section>` : ''}

   ${drawn && rec && seen ? `<section class="card"><h2>Écrire à ${esc(rec.name)}</h2><p class="hint">Anonyme : ${esc(rec.name)} ne saura pas que c'est vous, et peut vous répondre. Une taille, une couleur préférée, une allergie ?</p>${chat(m.toRecipient, true, rec.name)}<form class="row" data-to="recipient"><input type="text" maxlength="1000" placeholder="Votre message" style="flex:1" aria-label="Message à ${esc(rec.name)}"><button class="btn">Envoyer</button></form></section>` : ''}
   ${drawn && m.hasSanta ? `<section class="card"><h2>Votre père Noël secret</h2><p class="hint">La personne qui vous a pigé peut vous écrire ici. Vous pouvez lui répondre, sans savoir qui c'est.</p>${chat(m.fromSanta, false)}<form class="row" data-to="santa"><input type="text" maxlength="1000" placeholder="Écrire à votre père Noël secret" style="flex:1" aria-label="Message à votre père Noël secret"><button class="btn">Envoyer</button></form></section>` : ''}

   <section class="card" id="mine"><h2>Ma liste de souhaits</h2><p class="hint">Vous ne verrez jamais si une idée a été réservée : la surprise reste entière.</p>
    ${mineList(m.mine)}
    <form id="fWish" class="mt" autocomplete="off">
     <label class="f" for="wTitle">Une idée de cadeau</label><input type="text" id="wTitle" maxlength="140" placeholder="Un livre de recettes végé" required>
     <div class="cols" style="gap:12px"><div><label class="f" for="wUrl">Lien (facultatif)</label><input type="text" id="wUrl" maxlength="600" placeholder="https://…" inputmode="url"></div><div><label class="f" for="wPrice">Prix approx.</label><input type="text" id="wPrice" maxlength="30" placeholder="25 $"></div></div>
     <label class="f" for="wNote">Précisions</label><input type="text" id="wNote" maxlength="400" placeholder="Taille M, couleur foncée…">
     <button class="btn mt">Ajouter à ma liste</button>
    </form>
   </section>

   ${avoidCard(m)}

   ${others.length ? `<section class="card"><h2>Les listes des autres</h2><p class="hint">Pour un cadeau hors pige ou un cadeau de groupe. Réservez une idée pour éviter les doublons ; son auteur ne le verra pas.</p>${others.map(l => `<details class="lst"><summary>${av(l.name, l.id)}${esc(l.name)}<span class="tag">${l.wishes.length} idée${l.wishes.length > 1 ? 's' : ''}</span></summary>${wishList(l.wishes, l.name)}</details>`).join('')}</section>` : ''}

   <section class="card"><h2>Sur un autre appareil</h2><p class="hint">Ce lien ouvre votre espace personnel. Gardez-le pour vous : il donne accès à votre pige.</p>
    <div class="copy mt"><input type="text" readonly value="${esc(base() + '#me=' + meTok)}" aria-label="Votre lien personnel"><button class="btn ghost" id="cpMe">Copier</button></div></section>
  </main>${FOOTER}`;

  const T = auth();
  ($('#bReveal') as HTMLElement | null)?.addEventListener('click', () => { try { localStorage.setItem(revealedKey(m), '1'); } catch {} renderMe(); });
  ($('#okChange') as HTMLElement | null)?.addEventListener('click', async () => { await api('POST', '/me/seen-change', null, T).catch(() => {}); m.me.changed = false; renderMe(); });
  $('#cpMe').onclick = () => copy(base() + '#me=' + meTok);
  $$<HTMLFormElement>('form[data-to]', app).forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault(); const i = $<HTMLInputElement>('input', f); if (!i.value.trim()) return;
    try { await api('POST', '/me/messages', { to: f.dataset.to, body: i.value }, T); await reload(); toast('Message envoyé'); } catch (err) { toast((err as Error).message, 4000); }
  }));
  $('#fWish').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('POST', '/me/wishes', { title: val('#wTitle'), url: val('#wUrl'), price: val('#wPrice'), note: val('#wNote') }, T);
      await reload(); ($('#wTitle') as HTMLElement | null)?.focus(); toast('Ajouté à votre liste');
    } catch (err) { toast((err as Error).message, 4000); }
  });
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
/** Budget and countdown, under the name drawn. */
function facts(g: PublicGroup, d: number | null): string {
  const f: string[] = []; if (g.budget) f.push(`Budget ${esc(g.budget)}`);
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
  if (t.closest('[data-delw]')) { await api('DELETE', `/me/wishes/${wid}`, null, T).catch(err => toast(err.message)); await reload(); return; }
  const mv = t.closest<HTMLElement>('[data-mv]');
  if (mv) {
    const m = M, ids = m.mine.map(w => w.id), i = ids.indexOf(wid), j = i + Number(mv.dataset.mv);
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    m.mine = ids.map(id => m.mine.find(w => w.id === id)).filter(w => !!w);
    renderMe(); api('POST', '/me/wishes-order', { ids }, T).catch(err => toast(err.message));
  }
}
