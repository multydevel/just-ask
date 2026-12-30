-- Adds seeded example listings for demo mode.
--
-- WARNING: this also overwrites the contact of every existing listing with 'demo-contact' and makes
-- existing listings expire within 23 hours. The old values are not kept. If you run your own board
-- with real listings, remove the two UPDATE statements before applying.

ALTER TABLE listings ADD COLUMN is_example INTEGER NOT NULL DEFAULT 0;

UPDATE listings SET contact_type = 'other', contact_value = 'demo-contact';

UPDATE listings SET expires_at = MIN(expires_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+23 hours'));

-- Fictional examples. No dates, so they do not go stale; an empty edit code hash matches no code.
INSERT OR IGNORE INTO listings
  (id, origin, edit_code_hash, kind, category, country, city, area, title, description, language,
   price_amount, currency, price_unit, contact_type, contact_value, created_at, expires_at, is_example)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'example', '', 'offer', 'room', 'CA', 'toronto', 'Annex', '[Example] Bright room near Spadina station', 'Furnished room in a quiet shared flat.', 'en', 60, 'CAD', 'night', 'other', 'demo-contact', '2026-01-01T00:00:00.012Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000002', 'example', '', 'request', 'room', 'CA', 'toronto', 'Downtown', '[Example] Looking for a room, up to 70 CAD a night', 'Visiting student, quiet and tidy.', 'en', 70, 'CAD', 'night', 'other', 'demo-contact', '2026-01-01T00:00:00.011Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000003', 'example', '', 'offer', 'repair', 'CA', 'toronto', 'East York', '[Example] Plumber free this week', 'Leaks, taps, toilets and blocked drains.', 'en', 80, 'CAD', 'hour', 'other', 'demo-contact', '2026-01-01T00:00:00.010Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000004', 'example', '', 'request', 'repair', 'CA', 'toronto', 'Leslieville', '[Example] Need a plumber for a leaking pipe', 'Slow leak under the kitchen sink.', 'en', NULL, NULL, 'negotiable', 'other', 'demo-contact', '2026-01-01T00:00:00.009Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000005', 'example', '', 'offer', 'beauty', 'CA', 'toronto', 'Little Italy', '[Example] Haircuts at a home studio', 'Cuts for all hair lengths, about 45 minutes.', 'en', 35, 'CAD', 'job', 'other', 'demo-contact', '2026-01-01T00:00:00.008Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000006', 'example', '', 'offer', 'art_and_handmade', 'CA', 'toronto', 'Parkdale', '[Example] Landscape painting for sale', 'Original acrylic of a northern lake, 60 by 90 cm.', 'en', 120, 'CAD', 'job', 'other', 'demo-contact', '2026-01-01T00:00:00.007Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000007', 'example', '', 'request', 'art_and_handmade', 'CA', 'toronto', 'Liberty Village', '[Example] Looking for art for an empty wall', 'A painting or print for a living room.', 'en', 150, 'CAD', 'job', 'other', 'demo-contact', '2026-01-01T00:00:00.006Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000008', 'example', '', 'offer', 'for_sale', 'CA', 'toronto', 'North York', '[Example] Wooden desk for sale', 'Solid pine, a few scratches. Pick up only.', 'en', 40, 'CAD', 'job', 'other', 'demo-contact', '2026-01-01T00:00:00.005Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000009', 'example', '', 'offer', 'room', 'CA', 'montreal', 'Plateau', '[Example] Room in a shared apartment', 'Furnished, close to the metro.', 'en', 750, 'CAD', 'month', 'other', 'demo-contact', '2026-01-01T00:00:00.004Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000010', 'example', '', 'request', 'tutoring', 'CA', 'montreal', 'Outremont', '[Example] Looking for a French tutor', 'Conversation practice twice a week.', 'en', 30, 'CAD', 'hour', 'other', 'demo-contact', '2026-01-01T00:00:00.003Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000011', 'example', '', 'offer', 'apartment', 'US', 'new-york', 'Astoria', '[Example] Studio apartment for short stays', 'Small, bright studio near the subway.', 'en', 140, 'USD', 'night', 'other', 'demo-contact', '2026-01-01T00:00:00.002Z', '9999-12-31T00:00:00.000Z', 1),
  ('00000000-0000-4000-8000-000000000012', 'example', '', 'request', 'moving', 'US', 'new-york', 'Brooklyn', '[Example] Need help moving a one-bedroom', 'Two people and a van for half a day.', 'en', 300, 'USD', 'job', 'other', 'demo-contact', '2026-01-01T00:00:00.001Z', '9999-12-31T00:00:00.000Z', 1);
