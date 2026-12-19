-- Copy of descaps-common (groups/). Do not edit here: change descaps-common, then copy again.
-- The group database: Potluck's schema (a copy of potluck/schema.sql). The shared code and the apps' tests use it.

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created TEXT NOT NULL,
  created_by TEXT,                     -- the creator's account
  mail_key TEXT,                       -- the group's Resend key, encrypted (AES-GCM with CONFIG_KEY)
  mail_from TEXT,                      -- sender address, e.g. "Tremblay Family <meals@tremblay.test>"
  platform_mail INTEGER NOT NULL DEFAULT 0  -- 1 = may use the app's Resend key (our own groups only)
);

-- A group creation waiting for its creator to confirm their email.
CREATE TABLE IF NOT EXISTS pending_groups (
  email TEXT PRIMARY KEY,
  payload TEXT NOT NULL,               -- JSON; the Resend key in it is encrypted
  hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  last_sent INTEGER NOT NULL
);

-- An account = a person who logs in, with or without an email.
-- It is created at the first login: by a code received by email, or by a personal link.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,                   -- confirmed by a code; NULL if logged in by link only
  created TEXT NOT NULL
);

-- Members of a group. The same person can be a member of several groups.
-- One enters a group by email (if the group sends emails) or by a personal link,
-- which the organizer passes on however they like (text message, Messenger…).
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT,                          -- lowercase; used to log in by email
  account_id TEXT,                     -- the account linked by a personal link or by email
  link_hash TEXT,                      -- SHA-256 of the personal link not used yet
  link_created TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  in_memory INTEGER NOT NULL DEFAULT 0,
  diet TEXT,                           -- dietary needs (JSON); the group only sees their anonymous summary. in_memory = a deceased person: 🕊️ next to their name, no more invitations
  active INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL,
  invited TEXT,
  last_seen TEXT,
  avatar TEXT,                         -- an emoji, or a small square photo (data:image/jpeg;base64,…)
  avatar_v TEXT                        -- photo version (for the browser cache)
);
CREATE INDEX IF NOT EXISTS members_group ON members(group_id);
CREATE UNIQUE INDEX IF NOT EXISTS members_group_email ON members(group_id, email);
CREATE INDEX IF NOT EXISTS members_email ON members(email);

-- Responsible parents of a member who does not log in (a child): they manage the child's dishes and needs.
CREATE TABLE IF NOT EXISTS guardians (
  child_id TEXT NOT NULL,
  parent_id TEXT NOT NULL,
  PRIMARY KEY (child_id, parent_id)
);
CREATE INDEX IF NOT EXISTS guardians_parent ON guardians(parent_id);

-- Partners: each can manage the other's attendance, dishes and dietary needs.
-- One row each way; at most one partner per member. Only organizers declare them.
CREATE TABLE IF NOT EXISTS partners (
  member_id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS partners_partner ON partners(partner_id);

-- Families inside a group (e.g. a blended family): used to choose a meal's guests.
CREATE TABLE IF NOT EXISTS families (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  pos INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS families_group ON families(group_id);
CREATE TABLE IF NOT EXISTS member_families (
  member_id TEXT NOT NULL,
  family_id TEXT NOT NULL,
  PRIMARY KEY (member_id, family_id)
);
CREATE INDEX IF NOT EXISTS member_families_family ON member_families(family_id);

-- Organizers of a meal (its creator and co-organizers), in addition to the group's organizers.
CREATE TABLE IF NOT EXISTS event_owners (
  event_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  PRIMARY KEY (event_id, member_id)
);
CREATE INDEX IF NOT EXISTS event_owners_member ON event_owners(member_id);

-- Each guest's attendance at a meal: yes, no or maybe.
CREATE TABLE IF NOT EXISTS attendance (
  event_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  status TEXT NOT NULL,
  updated TEXT NOT NULL,
  PRIMARY KEY (event_id, member_id)
);
CREATE INDEX IF NOT EXISTS attendance_member ON attendance(member_id);
CREATE INDEX IF NOT EXISTS members_account ON members(account_id);
CREATE UNIQUE INDEX IF NOT EXISTS members_link ON members(link_hash);

-- Login codes (only one valid at a time per email), never stored in clear.
CREATE TABLE IF NOT EXISTS login_codes (
  email TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  last_sent INTEGER NOT NULL
);

-- Email sending limits (per IP address, per day) to protect the quota.
CREATE TABLE IF NOT EXISTS throttle (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  start INTEGER NOT NULL
);

-- Logged-in devices: the token is in an HttpOnly cookie, only its SHA-256 is kept here.
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created TEXT NOT NULL,
  seen TEXT NOT NULL,
  agent TEXT
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);

-- "Connect another device": a single-use link, valid 15 minutes.
CREATE TABLE IF NOT EXISTS device_links (
  hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires INTEGER NOT NULL
);

-- A meal: a holiday dinner, a sugar shack, a team lunch…
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  title TEXT NOT NULL,
  theme TEXT NOT NULL DEFAULT 'neutre',
  date TEXT,                           -- YYYY-MM-DD
  place TEXT,
  note TEXT,
  locked INTEGER NOT NULL DEFAULT 0,
  audience TEXT,                       -- guests (JSON); NULL = the whole group
  confidential INTEGER NOT NULL DEFAULT 0, -- 1 = only guests (and their parents) see this meal
  created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_group ON events(group_id);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  emoji TEXT,
  pos INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS categories_group ON categories(group_id);

CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  category_id TEXT,
  real_name TEXT,                      -- what it really is
  fancy TEXT,                          -- the fancy name
  note TEXT,
  tags TEXT,                           -- comma-separated list
  url TEXT,                            -- link to the original recipe (http/https)
  created TEXT NOT NULL,
  updated TEXT,
  created_by TEXT,                     -- member who added it (may be an organizer or a parent)
  updated_by TEXT                      -- member who last changed it
);
CREATE INDEX IF NOT EXISTS dishes_event ON dishes(event_id);
CREATE INDEX IF NOT EXISTS dishes_group ON dishes(group_id);
CREATE INDEX IF NOT EXISTS dishes_member ON dishes(member_id);

CREATE TABLE IF NOT EXISTS reactions (
  dish_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (dish_id, member_id, emoji)
);
