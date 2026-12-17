-- Un échange peut appartenir à un groupe de Potluck (même base ou base liée, binding PL) :
-- ses gestionnaires gèrent l'échange, et chaque participant relié à un membre Potluck
-- le retrouve en se connectant, sans lien d'invitation.
ALTER TABLE groups ADD COLUMN pl_group TEXT;      -- groups.id de Potluck
ALTER TABLE people ADD COLUMN member_id TEXT;     -- members.id de Potluck
CREATE INDEX IF NOT EXISTS people_member ON people(member_id);
CREATE INDEX IF NOT EXISTS groups_pl ON groups(pl_group);
