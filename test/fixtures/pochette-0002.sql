-- COPY of Pochette's migrations/0002_ask_release.sql (github.com/jocgir/pochette), for the tests: test/reservations.test.ts
-- compares them when both repositories are side by side.
-- Asking whoever took an idea to free it (server/rules.ts, rule 4). Both belong to the reservation: whatever frees the idea
-- clears them. asked_at: when it was asked. refused_at: when its holder answered no; a new request clears it.
ALTER TABLE gift_ideas ADD COLUMN asked_at TEXT;
ALTER TABLE gift_ideas ADD COLUMN refused_at TEXT;
