-- Pigeon : schéma initial de la base D1 (SQLite). Les migrations suivantes le font évoluer.
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  admin TEXT NOT NULL UNIQUE,          -- jeton secret de l'organisateur
  join_code TEXT NOT NULL UNIQUE,      -- lien d'inscription du groupe
  name TEXT NOT NULL,
  date TEXT,                           -- AAAA-MM-JJ
  budget TEXT,
  message TEXT,
  opts TEXT NOT NULL DEFAULT '{}',     -- {noSpouse,noMutual,noRepeat,hideLists,openJoin,selfExcl,manualDraw} (shared/api.ts)
  edition INTEGER NOT NULL DEFAULT 1,
  drawn INTEGER NOT NULL DEFAULT 0,    -- 1 quand la pige est faite
  created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  invite TEXT UNIQUE,                  -- lien d'invitation à usage unique (NULL une fois utilisé)
  token TEXT UNIQUE,                   -- session personnelle (créée à l'ouverture de l'invitation)
  spouse TEXT,                         -- id du conjoint
  excl TEXT,                           -- nom du groupe d'exclusion
  active INTEGER NOT NULL DEFAULT 1,
  is_admin INTEGER NOT NULL DEFAULT 0,
  joined TEXT,
  seen TEXT,
  changed TEXT,                        -- la personne pigée a changé depuis la dernière visite
  pos INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS people_group ON people(group_id);
CREATE TABLE IF NOT EXISTS draws (
  group_id TEXT NOT NULL,
  edition INTEGER NOT NULL,
  giver TEXT NOT NULL,
  receiver TEXT NOT NULL,
  PRIMARY KEY (group_id, edition, giver)
);
-- Une personne n'est pigée qu'une fois par édition (vérifié aussi quand chacun indique sa pige manuelle).
CREATE UNIQUE INDEX IF NOT EXISTS draws_receiver ON draws(group_id, edition, receiver);
CREATE TABLE IF NOT EXISTS wishes (
  id TEXT PRIMARY KEY,
  person TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT,
  price TEXT,
  note TEXT,
  pos INTEGER NOT NULL DEFAULT 0,
  reserved_by TEXT,                    -- jamais montré au propriétaire de la liste
  created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS wishes_person ON wishes(person);
-- Exclusions personnelles : « je préfère ne pas donner à other » (à sens unique, jamais montrées à personne)
CREATE TABLE IF NOT EXISTS avoid (
  person TEXT NOT NULL,
  other TEXT NOT NULL,
  PRIMARY KEY (person, other)
);
CREATE INDEX IF NOT EXISTS avoid_other ON avoid(other);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  edition INTEGER NOT NULL,
  giver TEXT NOT NULL,
  receiver TEXT NOT NULL,
  from_giver INTEGER NOT NULL,
  body TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_pair ON messages(group_id, edition, giver, receiver);
