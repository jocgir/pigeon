// The home page: what Pigeon is, creating a group, and the groups this device knows.
import type { CreateGroupResponse } from '../../shared/api.ts';
import { $, val, esc, app, store, toast } from './dom.ts';
import { api } from './api.ts';
import { top, PIGEON, FOOTER } from './layout.ts';
import { go } from './nav.ts';

export function viewHome(): void {
  document.title = 'Pigeon · la pige de cadeaux';
  const gs = Object.entries(store.get().groups);
  app.innerHTML = top(gs.length ? `<a class="l" href="#mes-groupes">Mes groupes</a>` : '', `<div class="hero"><div>
    <h1>La pige de cadeaux, sans casse-tête.</h1>
    <p>Pigeon tire les noms en respectant vos règles, garde les secrets et aide chacun à trouver le bon cadeau. Aucun mot de passe, aucune publicité : un lien par personne, à envoyer par texto ou par courriel.</p>
    <ul class="pts"><li>Conjoints exclus</li><li>Listes de souhaits</li><li>Messages anonymes</li><li>D'une année à l'autre</li></ul>
  </div><div class="art">${PIGEON}</div></div>`) + `
  <main class="wrap">
   <div class="cols">
    <form class="card" id="fNew" autocomplete="off">
      <h2>Organiser une pige</h2>
      <label class="f" for="gName">Nom du groupe</label><input type="text" id="gName" placeholder="Famille Tremblay, Noël 2026" required maxlength="80">
      <label class="f" for="gOrg">Votre prénom</label><input type="text" id="gOrg" placeholder="Julie" required maxlength="60">
      <label class="chk" style="border:0;padding:8px 0 0"><input type="checkbox" id="gPlays" checked><span>Je participe à la pige<small>Décochez si vous organisez seulement.</small></span></label>
      <label class="f" for="gPeople">Les autres participants</label><textarea id="gPeople" placeholder="Un prénom par ligne&#10;Marc&#10;Sophie&#10;Léa"></textarea>
      <p class="hint">Vous pourrez aussi partager un lien d'inscription et ajouter des gens plus tard.</p>
      <div class="cols" style="gap:12px">
        <div><label class="f" for="gDate">Date de l'échange</label><input type="date" id="gDate"></div>
        <div><label class="f" for="gBudget">Budget</label><input type="text" id="gBudget" placeholder="40 $" maxlength="30"></div>
      </div>
      <p class="err" id="eNew" role="alert"></p>
      <button class="btn big" style="width:100%">Créer le groupe</button>
    </form>
    <div class="stack">
      ${gs.length ? `<div class="card" id="mes-groupes"><h2>Mes groupes</h2><div class="groups mt">${gs.map(([id, g]) => `<a href="#g=${esc(id)}">${esc(g.name || 'Groupe')}<span>${g.admin ? 'organisateur' : 'participant'}</span></a>`).join('')}</div></div>` : ''}
      <div class="card"><h2>Comment ça marche</h2>
       <ol style="padding-left:20px;margin:12px 0 0">
        <li><b>Créez le groupe</b> et ajoutez les prénoms.</li>
        <li><b>Envoyez à chacun son lien</b> par texto, Messenger ou courriel. Un clic, et la personne est dedans.</li>
        <li><b>Lancez la pige</b> : chacun découvre qui il a pigé, et personne d'autre ne le sait, pas même vous.</li>
        <li><b>Remplissez vos listes</b> et réservez les idées des autres pour éviter les doublons.</li>
       </ol></div>
    </div>
   </div>
   <div class="feat">
    <div><h3>Des règles qui tiennent</h3><p>Pas son conjoint, pas de réciprocité, pas la même personne que l'an dernier, groupes d'exclusion pour les enfants ou les chicanes.</p></div>
    <div><h3>Des changements sans drame</h3><p>Quelqu'un s'ajoute ou se désiste après la pige ? Pigeon ne change le nom que d'une seule personne, et la prévient.</p></div>
    <div><h3>Des secrets bien gardés</h3><p>Écrivez à votre pigé ou à votre père Noël secret, qui peut vous répondre, sans jamais révéler qui vous êtes.</p></div>
   </div>
  </main>${FOOTER}`;
  $('#fNew').addEventListener('submit', async e => {
    e.preventDefault();
    const b = ((e as SubmitEvent).submitter || $('#fNew button')) as HTMLButtonElement; b.disabled = true; $('#eNew').textContent = '';
    try {
      const d = await api<CreateGroupResponse>('POST', '/groups', {
        name: val('#gName'), organizer: val('#gOrg'), plays: $<HTMLInputElement>('#gPlays').checked,
        people: val('#gPeople').split(/\n|,/).map(s => s.trim()).filter(Boolean), date: val('#gDate') || null, budget: val('#gBudget')
      });
      store.put(d.id, { name: d.name, admin: d.admin, me: d.me });
      go('admin=' + d.admin); toast('Groupe créé ! Envoyez maintenant les liens.');
    } catch (err) { $('#eNew').textContent = (err as Error).message; b.disabled = false; }
  });
}
