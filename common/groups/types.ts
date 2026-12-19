// Copy of descaps-common (groups/). Do not edit here: change descaps-common, then copy again.
// The group tables (Potluck's database, which the other apps of descaps.ca use too) and what the rules
// receive and return.

export interface GroupRow {
  id: string;
  name: string;
  created: string;
  created_by: string | null;   // the account of the group's owner (who created it)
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
/** A logged-in account (Potluck: accounts). A member belongs to it by account_id or by their email. */
export interface Account {
  id: string;
  email: string | null;
}
/** Who acts, in which group. */
export interface Ctx {
  g: GroupRow;
  m: MemberRow;
}
/** What can change on a member. The rest (dietary needs, avatar…) belongs to each app. */
export interface MemberChange {
  name?: unknown;
  email?: unknown;
  admin?: unknown;
  active?: unknown;
  memory?: unknown;    // "in memory": a deceased person; they can no longer come back by mistake
  parents?: unknown;   // ids of the responsible parents (for a child, who does not log in)
  partner?: unknown;   // the partner's id, or null
}
export interface FamilyChange {
  id?: unknown;
  name?: unknown;
  members?: unknown;
}

/** A group as its members see it to manage it. Managers also see emails and logins. */
export interface GroupView {
  id: string;
  name: string;
  me: string;              // my member id
  admin: boolean;          // I am a manager
  owner: string | null;    // the owner's member id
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
  canLogin: boolean;       // an email or a linked account: the person logs in themselves
  email?: string | null;   // managers only
  lastSeen?: string | null;
  invited?: string | null;
  linked?: boolean;
  linkPending?: boolean;
}
