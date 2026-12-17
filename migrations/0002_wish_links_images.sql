-- Souhaits : plusieurs liens (les commerces locaux d'abord) et une image.
-- links : JSON, [{"url": "https://…", "suggested": true?}] ; suggested = trouvé par quelqu'un d'autre, à confirmer par le propriétaire.
-- image : une adresse https://…, ou une petite image importée (data:image/…) ; image_suggested : idem.
ALTER TABLE wishes ADD COLUMN links TEXT NOT NULL DEFAULT '[]';
ALTER TABLE wishes ADD COLUMN image TEXT;
ALTER TABLE wishes ADD COLUMN image_suggested INTEGER NOT NULL DEFAULT 0;
UPDATE wishes SET links = json_array(json_object('url', url)) WHERE url IS NOT NULL;
ALTER TABLE wishes DROP COLUMN url;
