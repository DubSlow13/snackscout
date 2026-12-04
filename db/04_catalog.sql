-- SnackScout Prototype 3: reproducible expanded demo catalog
-- Use ONLY when reproducing a new, clean demo database, AFTER
-- 01_schema.sql, 02_seed.sql, and 03_spec3.sql.
-- Do NOT run against the existing live database, which already contains
-- an expanded catalog and user/community reports: this adds fictional reports.
-- Safe to rerun: products are matched by name+brand and reports/verification
-- rows use stable UUID primary keys. All stores and users are fictional.
-- This is a seed/data migration; it does not change schema or delete user data.
BEGIN;

-- 15 additional products, 19 total on a clean demo database.
WITH catalog (product_id, name, brand, flavor, category, image_url) AS (
  VALUES
  ('40000000-0000-4000-8000-000000000001', 'Mtn Dew', 'Mountain Dew', 'Original', 'Soft Drinks', '/products/mtn-dew.svg'),
  ('40000000-0000-4000-8000-000000000002', 'Pepsi', 'Pepsi', 'Original', 'Soft Drinks', '/products/pepsi.svg'),
  ('40000000-0000-4000-8000-000000000003', 'Coca-Cola Classic', 'Coca-Cola', 'Classic', 'Soft Drinks', '/products/coca-cola-classic.svg'),
  ('40000000-0000-4000-8000-000000000004', 'Dr Pepper', 'Dr Pepper', 'Original', 'Soft Drinks', '/products/dr-pepper.svg'),
  ('40000000-0000-4000-8000-000000000005', 'Sprite', 'Sprite', 'Lemon-Lime', 'Soft Drinks', '/products/sprite.svg'),
  ('40000000-0000-4000-8000-000000000006', 'Gatorade Cool Blue', 'Gatorade', 'Cool Blue', 'Sports Drinks', '/products/gatorade-cool-blue.svg'),
  ('40000000-0000-4000-8000-000000000007', 'Arizona Green Tea', 'Arizona', 'Green Tea', 'Tea', '/products/arizona-green-tea.svg'),
  ('40000000-0000-4000-8000-000000000008', 'Lay''s Classic', 'Lay''s', 'Classic', 'Chips', '/products/lays-classic.svg'),
  ('40000000-0000-4000-8000-000000000009', 'Cheetos Crunchy', 'Cheetos', 'Crunchy', 'Chips', '/products/cheetos-crunchy.svg'),
  ('40000000-0000-4000-8000-000000000010', 'Pringles Original', 'Pringles', 'Original', 'Chips', '/products/pringles-original.svg'),
  ('40000000-0000-4000-8000-000000000011', 'Oreo Original', 'Oreo', 'Original', 'Cookies', '/products/oreo-original.svg'),
  ('40000000-0000-4000-8000-000000000012', 'Snickers', 'Snickers', 'Original', 'Candy Bars', '/products/snickers.svg'),
  ('40000000-0000-4000-8000-000000000013', 'Skittles Original', 'Skittles', 'Original', 'Candy', '/products/skittles-original.svg'),
  ('40000000-0000-4000-8000-000000000014', 'Sour Patch Kids', 'Sour Patch Kids', 'Original', 'Candy', '/products/sour-patch-kids.svg'),
  ('40000000-0000-4000-8000-000000000015', 'M&M''s Peanut', 'M&M''s', 'Peanut', 'Candy', '/products/mms-peanut.svg')
)
INSERT INTO public.products (product_id, name, brand, flavor, category, image_url)
SELECT c.product_id, c.name, c.brand, c.flavor, c.category, c.image_url
FROM catalog c
WHERE NOT EXISTS (
  SELECT 1 FROM public.products p
  WHERE LOWER(p.name) = LOWER(c.name) AND LOWER(p.brand) = LOWER(c.brand)
)
ON CONFLICT (product_id) DO NOTHING;

-- If the expanded catalog was previously inserted by hand, fill image paths
-- without replacing custom photos.
UPDATE public.products p SET image_url = images.image_url
FROM (VALUES
    ('Mtn Dew', 'Mountain Dew', '/products/mtn-dew.svg'),
    ('Pepsi', 'Pepsi', '/products/pepsi.svg'),
    ('Coca-Cola Classic', 'Coca-Cola', '/products/coca-cola-classic.svg'),
    ('Dr Pepper', 'Dr Pepper', '/products/dr-pepper.svg'),
    ('Sprite', 'Sprite', '/products/sprite.svg'),
    ('Gatorade Cool Blue', 'Gatorade', '/products/gatorade-cool-blue.svg'),
    ('Arizona Green Tea', 'Arizona', '/products/arizona-green-tea.svg'),
    ('Lay''s Classic', 'Lay''s', '/products/lays-classic.svg'),
    ('Cheetos Crunchy', 'Cheetos', '/products/cheetos-crunchy.svg'),
    ('Pringles Original', 'Pringles', '/products/pringles-original.svg'),
    ('Oreo Original', 'Oreo', '/products/oreo-original.svg'),
    ('Snickers', 'Snickers', '/products/snickers.svg'),
    ('Skittles Original', 'Skittles', '/products/skittles-original.svg'),
    ('Sour Patch Kids', 'Sour Patch Kids', '/products/sour-patch-kids.svg'),
    ('M&M''s Peanut', 'M&M''s', '/products/mms-peanut.svg')
) AS images(name, brand, image_url)
WHERE LOWER(p.name) = LOWER(images.name)
  AND LOWER(p.brand) = LOWER(images.brand)
  AND (p.image_url IS NULL OR p.image_url IN ('', '/products/default.svg'));

-- Two historical, community-reported prices/availability records per product.
-- Look up by name to support existing manually-seeded product UUIDs.
WITH demo_reports (report_id, product_name, store_id, user_id, price, availability_status, days_ago) AS (
  VALUES
  ('50000000-0000-4000-8000-000000000001', 'Mtn Dew', '99999999-9999-4999-8999-999999999999', '11111111-1111-4111-8111-111111111111', 2.29, 'out_of_stock', 1),
  ('50000000-0000-4000-8000-000000000002', 'Mtn Dew', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 2.49, 'out_of_stock', 1),
  ('50000000-0000-4000-8000-000000000003', 'Pepsi', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 2.19, 'in_stock', 2),
  ('50000000-0000-4000-8000-000000000004', 'Pepsi', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 2.49, 'in_stock', 2),
  ('50000000-0000-4000-8000-000000000005', 'Coca-Cola Classic', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 2.25, 'in_stock', 3),
  ('50000000-0000-4000-8000-000000000006', 'Coca-Cola Classic', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', 2.59, 'in_stock', 3),
  ('50000000-0000-4000-8000-000000000007', 'Dr Pepper', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', 2.19, 'in_stock', 1),
  ('50000000-0000-4000-8000-000000000008', 'Dr Pepper', '99999999-9999-4999-8999-999999999999', '11111111-1111-4111-8111-111111111111', 2.39, 'in_stock', 4),
  ('50000000-0000-4000-8000-000000000009', 'Sprite', '99999999-9999-4999-8999-999999999999', '11111111-1111-4111-8111-111111111111', 2.19, 'in_stock', 2),
  ('50000000-0000-4000-8000-000000000010', 'Sprite', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 2.45, 'out_of_stock', 1),
  ('50000000-0000-4000-8000-000000000011', 'Gatorade Cool Blue', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 2.49, 'out_of_stock', 3),
  ('50000000-0000-4000-8000-000000000012', 'Gatorade Cool Blue', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 2.79, 'in_stock', 2),
  ('50000000-0000-4000-8000-000000000013', 'Arizona Green Tea', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 1.29, 'in_stock', 1),
  ('50000000-0000-4000-8000-000000000014', 'Arizona Green Tea', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', 1.59, 'in_stock', 3),
  ('50000000-0000-4000-8000-000000000015', 'Lay''s Classic', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', 3.29, 'in_stock', 2),
  ('50000000-0000-4000-8000-000000000016', 'Lay''s Classic', '99999999-9999-4999-8999-999999999999', '11111111-1111-4111-8111-111111111111', 3.79, 'in_stock', 4),
  ('50000000-0000-4000-8000-000000000017', 'Cheetos Crunchy', '99999999-9999-4999-8999-999999999999', '11111111-1111-4111-8111-111111111111', 3.49, 'in_stock', 3),
  ('50000000-0000-4000-8000-000000000018', 'Cheetos Crunchy', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 3.99, 'out_of_stock', 1),
  ('50000000-0000-4000-8000-000000000019', 'Pringles Original', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 2.89, 'in_stock', 1),
  ('50000000-0000-4000-8000-000000000020', 'Pringles Original', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 3.29, 'in_stock', 2),
  ('50000000-0000-4000-8000-000000000021', 'Oreo Original', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 3.79, 'out_of_stock', 2),
  ('50000000-0000-4000-8000-000000000022', 'Oreo Original', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', 4.29, 'in_stock', 3),
  ('50000000-0000-4000-8000-000000000023', 'Snickers', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', 1.79, 'in_stock', 3),
  ('50000000-0000-4000-8000-000000000024', 'Snickers', '99999999-9999-4999-8999-999999999999', '11111111-1111-4111-8111-111111111111', 2.09, 'in_stock', 4),
  ('50000000-0000-4000-8000-000000000025', 'Skittles Original', '99999999-9999-4999-8999-999999999999', '11111111-1111-4111-8111-111111111111', 1.99, 'in_stock', 1),
  ('50000000-0000-4000-8000-000000000026', 'Skittles Original', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 2.19, 'out_of_stock', 1),
  ('50000000-0000-4000-8000-000000000027', 'Sour Patch Kids', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 2.19, 'in_stock', 2),
  ('50000000-0000-4000-8000-000000000028', 'Sour Patch Kids', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 2.59, 'in_stock', 2),
  ('50000000-0000-4000-8000-000000000029', 'M&M''s Peanut', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 2.09, 'in_stock', 3),
  ('50000000-0000-4000-8000-000000000030', 'M&M''s Peanut', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', 2.39, 'in_stock', 3)
)
INSERT INTO public.product_reports
  (report_id, product_id, store_id, user_id, price, availability_status, description, submitted_at)
SELECT
  r.report_id, p.product_id, r.store_id, r.user_id, r.price,
  r.availability_status, 'Prototype 3 fictional demo report',
  NOW() - r.days_ago * INTERVAL '1 day'
FROM demo_reports r
JOIN LATERAL (
  SELECT product_id FROM public.products
  WHERE name = r.product_name ORDER BY product_id LIMIT 1
) p ON TRUE
ON CONFLICT (report_id) DO NOTHING;

-- Show all three Level 3 states (red / yellow / green).
-- The verification associations below exist and are approved in 02_seed.sql.
WITH demo_verifications (verification_id, report_id, association_id, verification_status, notes) AS (
  VALUES
  ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', '13131313-1313-4313-8313-131313131313', 'verified', 'Checked at Campus'),
  ('60000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000004', '15151515-1515-4515-8515-151515151515', 'unverified', 'Price tag did not match report'),
  ('60000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000006', '16161616-1616-4616-8616-161616161616', 'verified', 'Confirmed at South Chico'),
  ('60000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000025', '13131313-1313-4313-8313-131313131313', 'verified', 'Community report checked')
)
INSERT INTO public.report_verifications
  (verification_id, report_id, association_id, verification_status, notes)
SELECT v.verification_id, v.report_id, v.association_id, v.verification_status, v.notes
FROM demo_verifications v
JOIN public.product_reports r ON r.report_id = v.report_id
JOIN public.employee_store_associations a ON a.association_id = v.association_id
  AND a.store_id = r.store_id AND a.verification_status = 'approved'
ON CONFLICT (verification_id) DO NOTHING;

COMMIT;

-- Non-destructive verification. On a clean DB after all four scripts:
-- products >= 19, reports >= 35, verifications >= 8.
SELECT 'products' AS item, COUNT(*) AS total FROM public.products
UNION ALL SELECT 'product_reports', COUNT(*) FROM public.product_reports
UNION ALL SELECT 'report_verifications', COUNT(*) FROM public.report_verifications;
