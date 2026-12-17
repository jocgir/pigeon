// Copie de descaps-commun (groupes/). Ne pas modifier ici : modifier descaps-commun, puis recopier.
// Les tables des groupes (la base de Potluck, que les autres apps de descaps.ca utilisent aussi) et ce que
// les règles reçoivent et rendent.

export interface GroupRow {
  id: string;
  name: string;
  created: string;
  created_by: string | null;   // le compte du propriétaire du groupe (celui qui l'a créé)
}
export interface MemberRow {
  id: string;
  group_id: string;
  name: string;
  email: string | null;
  account_id: string | null;
  link_hash: string | null;
  is_admin: number;
  in_memory: number;
  active: number;
  created: string;
  invited: string | null;
  last_seen: string | null;
}
/** Un compte connecté (Potluck : accounts). Un membre lui appartient par account_id ou par son courriel. */
export interface Account {
  id: string;
  email: string | null;
}
/** Qui agit, dans quel groupe. */
export interface Ctx {
  g: GroupRow;
  m: MemberRow;
}
/** Ce qu'on peut changer d'un membre. Le reste (besoins alimentaires, avatar…) appartient à chaque app. */
export interface MemberChange {
  name?: unknown;
  email?: unknown;
  admin?: unknown;
  active?: unknown;
  memory?: unknown;    // « en mémoire » : une personne décédée ; elle ne revient plus par erreur
  parents?: unknown;   // ids des parents responsables (pour un enfant, qui ne se connecte pas)
  partner?: unknown;   // id du conjoint, ou null
}
export interface FamilyChange {
  id?: unknown;
  name?: unknown;
  members?: unknown;
}

/** Un groupe tel que ses membres le voient pour le gérer. Les gestionnaires voient aussi les courriels et les connexions. */
export interface GroupView {
  id: string;
  name: string;
  me: string;              // mon id de membre
  admin: boolean;          // je suis gestionnaire
  owner: string | null;    // l'id de membre du propriétaire
  members: GroupMemberView[];
  families: { id: string; name: string; members: string[] }[];
}
export interface GroupMemberView {
  id: string;
  name: string;
  active: boolean;
  memory: boolean;
  admin: boolean;
  owner: boolean;
  partner: string | null;
  parents: string[];
  families: string[];
  canLogin: boolean;       // un courriel ou un compte lié : la personne se connecte elle-même
  email?: string | null;   // gestionnaires seulement
  lastSeen?: string | null;
  invited?: string | null;
  linked?: boolean;
  linkPending?: boolean;
}
