-- Copie de descaps-commun (groupes/). Ne pas modifier ici : modifier descaps-commun, puis recopier.
-- La base des groupes : le schéma de Potluck (copie de potluck/schema.sql). Le code commun et les tests des apps s’en servent.

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created TEXT NOT NULL,
  created_by TEXT,                     -- compte du créateur
  mail_key TEXT,                       -- clé Resend du groupe, chiffrée (AES-GCM avec CONFIG_KEY)
  mail_from TEXT,                      -- adresse d'envoi, ex. « Famille Tremblay <repas@tremblay.ca> »
  platform_mail INTEGER NOT NULL DEFAULT 0  -- 1 = peut utiliser la clé Resend de l'app (nos groupes seulement)
);

-- Création d'un groupe en attente de confirmation du courriel de son créateur.
CREATE TABLE IF NOT EXISTS pending_groups (
  email TEXT PRIMARY KEY,
  payload TEXT NOT NULL,               -- JSON ; la clé Resend y est chiffrée
  hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  last_sent INTEGER NOT NULL
);

-- Un compte = une personne qui se connecte, avec ou sans courriel.
-- Il se crée à la première connexion : par un code reçu par courriel, ou par un lien personnel.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,                   -- confirmé par un code ; NULL si connecté seulement par lien
  created TEXT NOT NULL
);

-- Membres d'un groupe. Une même personne peut être membre de plusieurs groupes.
-- On entre dans un groupe par son courriel (si le groupe envoie des courriels) ou par son
-- lien personnel, que l'organisateur transmet comme il veut (texto, Messenger…).
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT,                          -- en minuscules ; sert à la connexion par courriel
  account_id TEXT,                     -- le compte lié par un lien personnel ou par courriel
  link_hash TEXT,                      -- SHA-256 du lien personnel non encore utilisé
  link_created TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  in_memory INTEGER NOT NULL DEFAULT 0,
  diet TEXT,                           -- besoins alimentaires (JSON) ; le groupe n'en voit que le résumé anonyme -- personne décédée : 🕊️ à côté de son nom, plus d'invitation possible
  active INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL,
  invited TEXT,
  last_seen TEXT,
  avatar TEXT,                         -- un emoji, ou une petite photo carrée (data:image/jpeg;base64,…)
  avatar_v TEXT                        -- version de la photo (pour le cache du navigateur)
);
CREATE INDEX IF NOT EXISTS members_group ON members(group_id);
CREATE UNIQUE INDEX IF NOT EXISTS members_group_email ON members(group_id, email);
CREATE INDEX IF NOT EXISTS members_email ON members(email);

-- Parents responsables d'un membre qui ne se connecte pas (un enfant) : ils gèrent ses plats et ses besoins.
CREATE TABLE IF NOT EXISTS guardians (
  child_id TEXT NOT NULL,
  parent_id TEXT NOT NULL,
  PRIMARY KEY (child_id, parent_id)
);
CREATE INDEX IF NOT EXISTS guardians_parent ON guardians(parent_id);

-- Conjoints : chacun peut gérer la présence, les plats et les besoins alimentaires de l'autre.
-- Une ligne dans chaque sens ; au plus un conjoint par membre. Seuls les organisateurs les déclarent.
CREATE TABLE IF NOT EXISTS partners (
  member_id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS partners_partner ON partners(partner_id);

-- Familles à l'intérieur d'un groupe (ex. une famille recomposée) : servent à choisir les invités d'un repas.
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

-- Présence de chaque invité à un repas : oui, non ou peut-etre.
-- Organisateurs d'un repas (son créateur et ses co-organisateurs), en plus des organisateurs du groupe.
CREATE TABLE IF NOT EXISTS event_owners (
  event_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  PRIMARY KEY (event_id, member_id)
);
CREATE INDEX IF NOT EXISTS event_owners_member ON event_owners(member_id);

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

-- Codes de connexion (un seul valide à la fois par courriel), jamais gardés en clair.
CREATE TABLE IF NOT EXISTS login_codes (
  email TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  last_sent INTEGER NOT NULL
);

-- Limites d'envoi de courriels (par adresse IP, par jour) pour protéger le quota.
CREATE TABLE IF NOT EXISTS throttle (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  start INTEGER NOT NULL
);

-- Appareils connectés : le jeton est dans un témoin HttpOnly, seul son SHA-256 est gardé ici.
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created TEXT NOT NULL,
  seen TEXT NOT NULL,
  agent TEXT
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);

-- « Connecter un autre appareil » : lien à usage unique, valide 15 minutes.
CREATE TABLE IF NOT EXISTS device_links (
  hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires INTEGER NOT NULL
);

-- Un repas : un réveillon, une cabane à sucre, un dîner d'équipe…
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  title TEXT NOT NULL,
  theme TEXT NOT NULL DEFAULT 'neutre',
  date TEXT,                           -- AAAA-MM-JJ
  place TEXT,
  note TEXT,
  locked INTEGER NOT NULL DEFAULT 0,
  audience TEXT,                       -- invités (JSON) ; NULL = tout le groupe
  confidential INTEGER NOT NULL DEFAULT 0, -- 1 = seuls les invités (et leurs parents) voient ce repas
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
  real_name TEXT,                      -- ce que c'est vraiment
  fancy TEXT,                          -- le nom pompeux
  note TEXT,
  tags TEXT,                           -- liste séparée par des virgules
  url TEXT,                            -- lien vers la recette originale (http/https)
  created TEXT NOT NULL,
  updated TEXT,
  created_by TEXT,                     -- membre qui l'a ajouté (peut être un organisateur ou un parent)
  updated_by TEXT                      -- membre qui l'a modifié en dernier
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
