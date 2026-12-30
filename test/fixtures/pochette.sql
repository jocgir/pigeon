-- COPY of Pochette's migrations/0001_initial.sql, for the tests: test/reservations.test.ts compares the two when both
-- repositories are side by side. Pigeon never applies it.
-- Pochette's tables. They live in Pigeon's database, so every name starts with « gift_ », and they are tracked apart
-- (migrations_table = pochette_migrations). Nothing here touches a table of Pigeon's.
-- An account, a group, a family and a member are descaps.ca's (the shared database, Potluck's): only their ids are kept.

-- child: 1 for a child's list, 0 for the owner's own. word: sizes, tastes. hide: the managers of a child's list chose
-- not to see who takes care of what (« keep the surprise »).
CREATE TABLE gift_lists (
  id      TEXT PRIMARY KEY,
  owner   TEXT NOT NULL,
  name    TEXT NOT NULL,
  child   INTEGER NOT NULL DEFAULT 0,
  word    TEXT,
  hide    INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL
);
CREATE INDEX gift_lists_owner ON gift_lists(owner);

-- The child's member rows: one per group the child is in. Their responsible parents (Potluck's guardians) manage the list.
CREATE TABLE gift_list_people (
  list_id   TEXT NOT NULL REFERENCES gift_lists(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  PRIMARY KEY (list_id, member_id)
);
CREATE INDEX gift_list_people_member ON gift_list_people(member_id);

-- Whom a list is shared with. Who is in a group is read in Potluck's database each time, so leaving ends the access.
CREATE TABLE gift_shares (
  list_id  TEXT NOT NULL REFERENCES gift_lists(id) ON DELETE CASCADE,
  kind     TEXT NOT NULL CHECK (kind IN ('group', 'family', 'member')),
  target   TEXT NOT NULL,
  group_id TEXT NOT NULL,
  PRIMARY KEY (list_id, target)
);
CREATE INDEX gift_shares_target ON gift_shares(target);

-- Someone without an account: a personal link each. Its token is computed from id and version (server/links.ts), never
-- kept; a new version replaces the link. revoked: when it was taken back (the row stays, for the name).
CREATE TABLE gift_links (
  id      TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES gift_lists(id) ON DELETE CASCADE,
  name    TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  revoked TEXT,
  created TEXT NOT NULL
);
CREATE INDEX gift_links_list ON gift_links(list_id);

-- An idea and its one reservation, the same for Pochette and for every exchange of Pigeon.
-- holder_kind: account (accounts.id), link (gift_links.id) or person (a participant of Pigeon, people.id).
-- exchange: the exchange of Pigeon (groups.id) it was reserved in, if any.
-- received_on: set once the gift is received; the idea is then in the archive, with given_by and thanks.
-- photo, memory: the version of each photo (gift_photos), 0 without one.
CREATE TABLE gift_ideas (
  id          TEXT PRIMARY KEY,
  list_id     TEXT NOT NULL REFERENCES gift_lists(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  links       TEXT NOT NULL DEFAULT '[]',
  price       TEXT,
  note        TEXT,
  pos         INTEGER NOT NULL DEFAULT 0,
  photo       INTEGER NOT NULL DEFAULT 0,
  holder_kind TEXT CHECK (holder_kind IN ('account', 'link', 'person')),
  holder_id   TEXT,
  exchange    TEXT,
  reserved_at TEXT,
  received_on TEXT,
  given_by    TEXT,
  thanks      TEXT,
  memory      INTEGER NOT NULL DEFAULT 0,
  created     TEXT NOT NULL,
  CHECK ((holder_kind IS NULL) = (holder_id IS NULL))
);
CREATE INDEX gift_ideas_list ON gift_ideas(list_id);
CREATE INDEX gift_ideas_holder ON gift_ideas(holder_id);
CREATE INDEX gift_ideas_exchange ON gift_ideas(exchange);

-- kind: idea (the shop's photo) or memory (the gift, once received).
CREATE TABLE gift_photos (
  idea_id TEXT NOT NULL REFERENCES gift_ideas(id) ON DELETE CASCADE,
  kind    TEXT NOT NULL CHECK (kind IN ('idea', 'memory')),
  type    TEXT NOT NULL,
  data    BLOB NOT NULL,
  PRIMARY KEY (idea_id, kind)
);

-- What someone who had reserved an idea must know. what: removed (from the list), released (a parent freed it, or put it
-- back in the list) or exchange (the exchange was cancelled). title, list_name, own: kept, as the idea may be gone.
-- exchange: where the reservation was made, kept so that taking the idea again says no more than before.
CREATE TABLE gift_notices (
  id          TEXT PRIMARY KEY,
  holder_kind TEXT NOT NULL,
  holder_id   TEXT NOT NULL,
  what        TEXT NOT NULL CHECK (what IN ('removed', 'released', 'exchange')),
  idea_id     TEXT,
  title       TEXT NOT NULL,
  list_name   TEXT NOT NULL,
  own         INTEGER NOT NULL DEFAULT 0,
  exchange    TEXT,
  created     TEXT NOT NULL
);
CREATE INDEX gift_notices_holder ON gift_notices(holder_id);
