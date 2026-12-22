-- A participant (one slot of the draw) has one or more members of the Potluck group: a couple can take part
-- together, giving one gift and receiving one. This replaces people.member_id; a solo participant has one member.
CREATE TABLE IF NOT EXISTS people_members (
  person_id TEXT NOT NULL,             -- people.id: the slot
  member_id TEXT NOT NULL,             -- members.id of Potluck
  name TEXT NOT NULL,                  -- the member's name, kept in step with Potluck (server/manage.ts)
  PRIMARY KEY (person_id, member_id)
);
CREATE INDEX IF NOT EXISTS people_members_member ON people_members(member_id);
INSERT INTO people_members (person_id, member_id, name) SELECT id, member_id, name FROM people WHERE member_id IS NOT NULL;

-- The members of each slot when an edition ended (written by « next edition »), so « not the same person as last
-- year » follows the people when a couple joins or splits between two editions.
CREATE TABLE IF NOT EXISTS edition_members (
  group_id TEXT NOT NULL,
  edition INTEGER NOT NULL,
  person_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  PRIMARY KEY (group_id, edition, person_id, member_id)
);
INSERT INTO edition_members (group_id, edition, person_id, member_id)
  SELECT p.group_id, g.edition - 1, p.id, p.member_id FROM people p JOIN groups g ON g.id = p.group_id
  WHERE p.member_id IS NOT NULL AND g.edition > 1;

DROP INDEX IF EXISTS people_member;
ALTER TABLE people DROP COLUMN member_id;

-- An idea of a shared list can be for one of its members (members.id), or for both (NULL).
ALTER TABLE wishes ADD COLUMN for_member TEXT;
