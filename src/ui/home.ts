// The home page: what Pigeon is, creating a group, and the groups this device knows.
import { renderGroups, remember } from './groupes.ts';
import { REGIONS } from '../../shared/budget.ts';
import type { CreateGroupResponse, SessionView } from '../../shared/api.ts';
import { $, val, esc, app, store, toast } from './dom.ts';
import { api } from './api.ts';
import { top, PIGEON, FOOTER } from './layout.ts';
import { go } from './nav.ts';

/** Logging in goes through Potluck, which comes back here; silencieux: just check, without a login page. */
const loginUrl = (s: SessionView, silent = false): string =>
  `${s.login}/api/auth/partage?retour=${encodeURIComponent(location.origin + '/' + location.hash)}${silent ? '&silencieux=1' : ''}`;
let session: SessionView | null = null;
/** Potluck's cookie only reaches Pigeon on the same domain (e.g. both on descaps.ca): elsewhere (pages.dev, localhost) no login through it. */
const sameDomain = (url: string): boolean => {
  const tail = (h: string) => h.split('.').slice(-2).join('.');
  try { return tail(new URL(url).hostname) === tail(location.hostname); } catch { return false; }
};

export async function viewHome(): Promise<void> {
  document.title = 'Pigeon · la pige de cadeaux';
  if (!session) {
    session = await api<SessionView>('GET', '/session').catch(() => null);
    // Sur une autre adresse (pages.dev…), la connexion de Potluck ne vaut pas : on va à celle de Pigeon sur son domaine.
    if (session?.enabled && session.login && !sameDomain(session.login) && session.site && new URL(session.site).origin !== location.origin) {
      location.replace(session.site + '/' + location.hash); return;
    }
    if (!session) {
      // Pigeon ne répond pas : surtout pas le formulaire de création, qui laisserait croire qu'il faut s'inscrire.
      app.innerHTML = top('') + `<main class="wrap narrow"><div class="card center"><h2>Pigeon ne répond pas</h2>
        <p class="hint">Vérifiez votre connexion Internet, puis réessayez.</p><button class="btn mt" id="retry">Réessayer</button></div></main>${FOOTER}`;
      $('#retry').onclick = () => location.reload(); return;
    }
    if (!(session.login && sameDomain(session.login))) session = { ...session, enabled: false };
    const back = new URLSearchParams(location.search);
    if (back.has('pl')) history.replaceState(null, '', location.pathname + location.hash); // retour de Potluck sans session
    // Une seule vérification silencieuse par visite : déjà connecté dans Potluck ? On revient connecté, sans rien voir.
    else if (session?.enabled && session.login && !session.email && !sessionStorage.getItem('pigeon-pl')) {
      sessionStorage.setItem('pigeon-pl', '1'); location.replace(loginUrl(session, true)); return;
    }
    // Les échanges du compte : retenus sur cet appareil, comme un lien ouvert.
    for (const e of session?.exchanges || []) store.put(e.id, { name: e.name, ...(e.me ? { me: e.me } : {}), ...(e.admin ? { admin: e.admin } : {}) });
    for (const g of session?.groups || []) remember(g.piges);
    // Une adresse #g=… qui n'était pas connue ici l'est peut-être maintenant : on l'ouvre.
    const gid = new URLSearchParams(location.hash.slice(1)).get('g');
    if (gid && store.get().groups[gid]) { dispatchEvent(new HashChangeEvent('hashchange')); return; }
  }
  const s = session;
  // Connecté : on part de ses groupes.
  if (s?.email) { renderGroups(s); return; }
  // Pas encore connecté, sur un Pigeon relié à Potluck : on se connecte, et c'est tout. Aucun lien à recevoir.
  if (s?.enabled && s.login) {
    document.title = 'Pigeon · la pige de cadeaux';
    app.innerHTML = top('', `<div class="hero"><div>
      <h1>La pige de cadeaux, sans casse-tête.</h1>
      <p>Pigeon tire les noms en respectant vos règles, garde les secrets et aide chacun à trouver le bon cadeau. Vos groupes, vos familles et vos couples sont les mêmes que dans Potluck.</p>
      <ul class="pts"><li>Conjoints exclus</li><li>Listes de souhaits</li><li>Messages anonymes</li><li>Plusieurs piges par groupe</li></ul>
    </div><div class="art">${PIGEON}</div></div>`) + `<main class="wrap narrow"><div class="card center">
      <h2>Connectez-vous</h2>
      <p class="hint">Avec votre compte de famille, le même que dans Potluck. Si vous l'êtes déjà, il n'y a rien à faire : vos groupes et vos piges s'affichent.</p>
      <a class="btn big mt" href="${esc(loginUrl(s))}">Me connecter</a></div></main>${FOOTER}`;
    return;
  }
  const gs = Object.entries(store.get().groups);
  const account = s?.enabled && s.login ? (s.email
    ? `<p class="hint">Connecté avec votre compte Potluck (${esc(s.email)}).</p>`
    : `<div class="card"><h2>Votre famille utilise Potluck ?</h2><p class="hint">Connectez-vous avec le même compte : vos piges vous attendent, sans lien à recevoir.</p><a class="btn mt" href="${esc(loginUrl(s))}">Me connecter</a></div>`) : '';
  app.innerHTML = top(gs.length ? `<a class="l" href="#mes-groupes">Mes piges</a>` : '', `<div class="hero"><div>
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
      <div class="cols" style="gap:12px">
        <div><label class="f" for="gTaxes">Le montant comprend</label><select id="gTaxes"><option value="">Choisir…</option><option value="avant">Avant taxes (le prix affiché)</option><option value="incluses">Taxes incluses (le total à la caisse)</option></select></div>
        <div><label class="f" for="gRegion">Taxes de la région</label><select id="gRegion"><option value="">Aucune ou autre</option>${REGIONS.map(r => `<option value="${r.code}">${esc(r.name)} · ${String(r.rate).replace('.', ',')} %</option>`).join('')}</select></div>
      </div>
      <p class="hint">Les taxes varient d'un endroit à l'autre : dites si le montant les comprend. Le taux de votre région sert à montrer l'autre montant, à titre indicatif.</p>
      <p class="err" id="eNew" role="alert"></p>
      <button class="btn big" style="width:100%">Créer le groupe</button>
    </form>
    <div class="stack">
      ${gs.length ? `<div class="card" id="mes-groupes"><h2>Mes piges</h2><div class="groups mt">${gs.map(([id, g]) => `<a href="#g=${esc(id)}">${esc(g.name || 'Groupe')}<span>${g.me && g.admin ? 'participant · organisateur' : g.admin ? 'organisateur' : 'participant'}</span></a>`).join('')}</div></div>` : ''}
      ${account}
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
    if (val('#gBudget').trim() && !val('#gTaxes')) { $('#eNew').textContent = 'Le budget comprend-il les taxes ? Choisissez « Avant taxes » ou « Taxes incluses ».'; $<HTMLSelectElement>('#gTaxes').focus(); return; }
    const b = ((e as SubmitEvent).submitter || $('#fNew button')) as HTMLButtonElement; b.disabled = true; $('#eNew').textContent = '';
    try {
      const d = await api<CreateGroupResponse>('POST', '/groups', {
        name: val('#gName'), organizer: val('#gOrg'), plays: $<HTMLInputElement>('#gPlays').checked,
        people: val('#gPeople').split(/\n|,/).map(s => s.trim()).filter(Boolean), date: val('#gDate') || null, budget: val('#gBudget'),
        taxes: val('#gTaxes') || undefined, taxRegion: val('#gRegion') || undefined
      });
      store.put(d.id, { name: d.name, admin: d.admin, me: d.me });
      go('admin=' + d.admin); toast('Groupe créé ! Envoyez maintenant les liens.');
    } catch (err) { $('#eNew').textContent = (err as Error).message; b.disabled = false; }
  });
}
