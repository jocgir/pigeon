// Copie de descaps-commun (groupes/). Ne pas modifier ici : modifier descaps-commun, puis recopier.
// Petits outils sans dépendance : erreurs, identifiants, textes.

/** Un refus à montrer tel quel à la personne (statut HTTP et message). Les apps le renvoient en JSON. */
export class Refus extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}
export function refuse(status: number, msg: string): never { throw new Refus(status, msg); }

export const now = (): string => new Date().toISOString();
export const rid = (n = 12): string => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const clip = (s: unknown, n: number): string | null => (s == null ? null : String(s).trim().slice(0, n)) || null;
export const normEmail = (e: unknown): string => String(e || '').trim().toLowerCase();
export const validEmail = (e: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
/** « ?,?,? » pour une liste SQL. */
export const marks = (n: number): string => Array(n).fill('?').join(',');

/** Les catégories de plats d'un nouveau groupe : il est prêt pour Potluck, d'où qu'il ait été créé. */
export const DEFAULT_CATEGORIES: [string, string][] = [
  ['Entrées', '🥗'], ['Plats principaux', '🍲'], ['Accompagnements', '🥔'], ['Salades', '🥬'],
  ['Desserts', '🍰'], ['Boissons', '🥤'], ['Autres', '🧺']
];
