-- « Pick from my list »: a wish can show an idea of Pochette (gift_ideas, another app's table in the same database)
-- instead of its own text. The idea is read live, and its one reservation is kept with it (server/gifts.ts), so taking it
-- anywhere takes it everywhere. NULL: a wish written by hand, as before.
-- No foreign key: Pochette's migrations are tracked apart, and its tables may not exist yet when this one runs.
ALTER TABLE wishes ADD COLUMN gift_idea_id TEXT;
-- An idea shows once per participant. Every wish of before has NULL, so nothing existing can break this.
CREATE UNIQUE INDEX wishes_gift ON wishes(person, gift_idea_id) WHERE gift_idea_id IS NOT NULL;
