-- Blank vinyl prices become 0 (gift) and their givers become "amigo".
-- Databases that already did this at startup carry the flag and are left alone.
UPDATE items SET price = 0
 WHERE collection = 'vinyl' AND price IS NULL
   AND NOT EXISTS (SELECT 1 FROM settings WHERE key IN ('migrated_gifts_v1'));

UPDATE stores SET kind = 'amigo', owner = ''
 WHERE kind != 'amigo'
   AND name COLLATE NOCASE IN (SELECT store FROM items WHERE collection = 'vinyl' AND price = 0 AND store IS NOT NULL AND store != '')
   AND NOT EXISTS (SELECT 1 FROM settings WHERE key IN ('migrated_gifts_v1'));
