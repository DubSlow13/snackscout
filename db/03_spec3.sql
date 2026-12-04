-- SnackScout Prototype 3
-- Level 3 Specification migration: run AFTER db/01_schema.sql and db/02_seed.sql.
-- Adds: product images, user passwords (login), sessions, store ratings,
-- and normalizes report verification statuses to unverified/pending/verified.

BEGIN;

-- 1. Product images -------------------------------------------------------
-- Product cards display images; the files ship in client/public/products/.
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS image_url TEXT;

UPDATE public.products SET image_url = '/products/doritos-nacho-cheese.svg' WHERE name = 'Doritos Nacho Cheese';
UPDATE public.products SET image_url = '/products/red-bull-original.svg'    WHERE name = 'Red Bull Energy Drink';
UPDATE public.products SET image_url = '/products/takis-fuego.svg'          WHERE name = 'Takis Fuego';
UPDATE public.products SET image_url = '/products/monster-original.svg'     WHERE name = 'Monster Energy';

-- 2. User passwords --------------------------------------------------------
-- scrypt format: scrypt:<salt_hex>:<hash_hex> (verified by api/index.js).
-- Every seeded demo account uses the password 'scout123' (see README).
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS password_hash TEXT;

UPDATE public.users SET password_hash = 'scrypt:57877e0ab1abcc63123dffacad07a2e0:2604e7619c9aa8f5e859d241951281695d51753463bc92f5726e31e43a61afccc3df4a055fa3366ae8513d1d0dd85d278de69e9023824c06ce44d3a0579f91c8' WHERE email = 'alex@example.com';
UPDATE public.users SET password_hash = 'scrypt:07576c0cf238558360930194323f0205:7beaf46b24926cb3a00bd52909952a92c5175da12b96a97c31e0a8faf2b3f9ca52dd05d722798577cd0ccac2107cbb77b7227ae633df20be55d7ad27ed707aec' WHERE email = 'jordan@example.com';
UPDATE public.users SET password_hash = 'scrypt:01490d39b78960f5c5a6b9e77e656fc9:f9ee6f900800bd0c3f42d69d53e7917e6a243438e4a43627c8ffa1f4a2236e1b99edec64537c616b0022775a3f34b4356ca9a7c4eabb866a600c067756663ceb' WHERE email = 'casey@example.com';
UPDATE public.users SET password_hash = 'scrypt:89b6a6f6da717300a027d866b989ae60:83ccec3494a0c44b66678d2d591fe68778173d9cf4d49abc532751708136b03208102abf61bf6d92c9f53f4e0e7ff644b9e63614b5986b47f81f43d1f28f9ea7' WHERE email = 'taylor@example.com';

-- 3. Login sessions --------------------------------------------------------
-- Bearer tokens issued by POST /api/auth/login and /api/auth/signup.
CREATE TABLE IF NOT EXISTS public.sessions (
    token TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

-- 4. Store ratings (new Level 3 entity) -------------------------------------
CREATE TABLE IF NOT EXISTS public.store_ratings (
    rating_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(store_id),
    rating_value NUMERIC(2,1) NOT NULL CHECK (rating_value BETWEEN 0 AND 5),
    rating_source TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seeded community ratings. QuickMart South Chico intentionally has none so
-- the UI demonstrates both rated and unrated stores (Spec 3 rule 32).
INSERT INTO public.store_ratings (store_id, rating_value, rating_source) VALUES
('99999999-9999-4999-8999-999999999999', 4.5, 'community_reviews'),
('99999999-9999-4999-8999-999999999999', 4.3, 'community_reviews'),
('99999999-9999-4999-8999-999999999999', 4.6, 'community_reviews'),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 3.6, 'community_reviews'),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 3.9, 'community_reviews'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 4.7, 'community_reviews'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 4.8, 'community_reviews'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 4.5, 'community_reviews')
ON CONFLICT DO NOTHING;

-- 5. Normalize report verification statuses ----------------------------------
-- Level 3 statuses: unverified (red), pending (yellow), verified (green).
-- Prototype 2 seeds used 'confirmed'; migrate them to 'verified'.
UPDATE public.report_verifications
SET verification_status = 'verified'
WHERE verification_status = 'confirmed';

ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_ratings ENABLE ROW LEVEL SECURITY;

COMMIT;
