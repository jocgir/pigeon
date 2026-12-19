// Copy of descaps-common (groups/). Do not edit here: change descaps-common, then copy again.
// The user-facing text of the group rules, in French and English: refusals, guest-list labels, default dish categories.
// Code never carries a sentence: it carries a key (and params), and each app shows message(key, params, lang).

export type Lang = 'fr' | 'en';
export const LANGS: readonly Lang[] = ['fr', 'en'];
/** French is the default and the fallback. */
export const DEFAULT_LANG: Lang = 'fr';

const fr = {
  // Refusals
  'group.notMember': 'Tu ne fais pas partie de ce groupe. Demande une invitation à son organisateur.',
  'group.gone': 'Ce groupe n\'existe plus',
  'group.adminOnly': 'Réservé aux organisateurs du groupe',
  'group.nameRequired': 'Donne un nom à ton groupe',
  'group.tooManyToday': 'Trop de groupes créés aujourd\'hui. Réessaie demain.',
  'group.full': 'Ce groupe a atteint {max} membres',
  'member.notFound': 'Membre introuvable',
  'member.nameRequired': 'Il faut un nom',
  'member.yourNameRequired': 'Indique ton nom',
  'member.emailInvalid': 'Ce courriel ne semble pas valide',
  'member.emailTaken': 'Ce courriel est déjà utilisé par {name}',
  'member.unsetMemoryFirst': 'Retire d\'abord la mention « en mémoire »',
  'member.ownerOnly': 'Seul le propriétaire du groupe peut se retirer le rôle d\'organisateur ou se désactiver.',
  'member.lastAdmin': 'Il doit rester au moins un organisateur',
  'member.ownerStays': 'Le propriétaire du groupe ne peut pas en être retiré.',
  'member.parentCannotLogin': '{name} ne peut pas être responsable : il faut un membre actif qui se connecte',
  'partner.self': 'Une personne ne peut pas être son propre conjoint',
  'partner.inactive': 'Le conjoint doit être un membre actif',
  'family.nameRequired': 'Chaque famille doit avoir un nom',
  // Guest-list labels (audienceText)
  'audience.people.one': '{n} personne',
  'audience.people.other': '{n} personnes',
  'audience.wholeGroup': 'Tout le groupe',
  'audience.somePeople': 'Quelques personnes',
  'audience.and': ' et ',
  'audience.except': ' (sauf {n})',
  // Default dish categories of a new group
  'category.starters': 'Entrées',
  'category.mains': 'Plats principaux',
  'category.sides': 'Accompagnements',
  'category.salads': 'Salades',
  'category.desserts': 'Desserts',
  'category.drinks': 'Boissons',
  'category.other': 'Autres'
};

export type MessageKey = keyof typeof fr;
export type Params = Record<string, string | number>;

const en: Record<MessageKey, string> = {
  'group.notMember': 'You are not part of this group. Ask its organizer for an invitation.',
  'group.gone': 'This group no longer exists',
  'group.adminOnly': 'Only the group\'s organizers can do this',
  'group.nameRequired': 'Give your group a name',
  'group.tooManyToday': 'Too many groups created today. Try again tomorrow.',
  'group.full': 'This group has reached {max} members',
  'member.notFound': 'Member not found',
  'member.nameRequired': 'A name is required',
  'member.yourNameRequired': 'Enter your name',
  'member.emailInvalid': 'This email does not look valid',
  'member.emailTaken': 'This email is already used by {name}',
  'member.unsetMemoryFirst': 'First remove the “in memory” mention',
  'member.ownerOnly': 'Only the group\'s owner can drop their own organizer role or deactivate themselves.',
  'member.lastAdmin': 'At least one organizer must remain',
  'member.ownerStays': 'The group\'s owner cannot be removed from it.',
  'member.parentCannotLogin': '{name} cannot be a responsible parent: it takes an active member who logs in',
  'partner.self': 'A person cannot be their own partner',
  'partner.inactive': 'The partner must be an active member',
  'family.nameRequired': 'Each family needs a name',
  'audience.people.one': '{n} person',
  'audience.people.other': '{n} people',
  'audience.wholeGroup': 'The whole group',
  'audience.somePeople': 'Some people',
  'audience.and': ' and ',
  'audience.except': ' (except {n})',
  'category.starters': 'Starters',
  'category.mains': 'Main dishes',
  'category.sides': 'Sides',
  'category.salads': 'Salads',
  'category.desserts': 'Desserts',
  'category.drinks': 'Drinks',
  'category.other': 'Other'
};

/** The catalogs, one per language, each with every key. */
export const MESSAGES: Record<Lang, Record<MessageKey, string>> = { fr, en };

export const isLang = (x: unknown): x is Lang => typeof x === 'string' && (LANGS as readonly string[]).includes(x);

/** The text of a key in a language, `{param}` replaced. Falls back to French, then to the key itself. */
export function message(key: MessageKey, params: Params = {}, lang: Lang = DEFAULT_LANG): string {
  const text = MESSAGES[lang]?.[key] ?? MESSAGES[DEFAULT_LANG][key] ?? key;
  return text.replace(/\{(\w+)\}/g, (m, p: string) => (p in params ? String(params[p]) : m));
}

/**
 * The language of a request: the `lang` cookie (fr or en) first, then the best of fr/en in Accept-Language,
 * else French. Shared by the apps so they all choose the same way.
 */
export function pickLang(req: Request): Lang {
  const cookie = req.headers.get('Cookie') || '';
  const c = /(?:^|;\s*)lang=([^;]*)/.exec(cookie)?.[1]?.trim().toLowerCase();
  if (isLang(c)) return c;
  let best: Lang | null = null, bestQ = 0;
  for (const part of (req.headers.get('Accept-Language') || '').split(',')) {
    const [tag, ...attrs] = part.trim().split(';');
    const base = tag.trim().toLowerCase().split('-')[0];
    if (!isLang(base)) continue;
    const qAttr = attrs.map(a => a.trim()).find(a => a.startsWith('q='));
    const q = qAttr ? Number(qAttr.slice(2)) : 1;
    if (Number.isFinite(q) && q > bestQ) { best = base; bestQ = q; }
  }
  return best ?? DEFAULT_LANG;
}
