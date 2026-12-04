# SnackScout API

Express backend for SnackScout (Prototype 3 / Level 3 Specification). It
talks to the project's Supabase PostgreSQL database with the **service-role
key**, which stays on the server only — the React client always goes
through this API and never connects to Supabase directly.

## Install

```sh
cd api
npm install
```

## Environment variables

Copy `.env.example` to `.env` and fill in the real values:

| Variable | Required | Description |
|----------|----------|-------------|
| `PORT` | No | API port, defaults to `3001` |
| `SUPABASE_URL` | Yes | Project URL, e.g. `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Service-role key from Supabase dashboard |
| `ALLOWED_ORIGINS` | No | Comma-separated CORS allowlist (deployed) |

Find both in the Supabase dashboard under
**Project Settings → API** ("Project URL" and the `service_role` secret
key — not the anon key).

```sh
cp .env.example .env
# edit .env with the real values
```

`.env` is gitignored. **Never commit it** — the service-role key bypasses
row level security on every table.

## Database setup

Run these files in the Supabase **SQL Editor**, in order:

1. `db/01_schema.sql` — tables + RLS
2. `db/02_seed.sql` — demo products, stores, users, reports
3. `db/03_spec3.sql` — Level 3 migration (store ratings, sessions,
   passwords, product images, normalized verification statuses)
4. `db/04_catalog.sql` — reproducible expanded demo products, reports, and verification examples **for a fresh database only**. Do not rerun this demo data script against the existing live instance.

## Authentication

The API issues bearer session tokens (stored in the `sessions` table,
7-day expiry). Send `Authorization: Bearer <token>` on protected routes.

- `POST /api/auth/signup` — create a shopper account (employees are
  provisioned, never self-registered)
- `POST /api/auth/login` — returns `{ token, user }`
- `POST /api/auth/logout` — ends the session
- `GET /api/auth/me` — current user + approved store ids (employees)

**Seeded demo accounts** (all use password `scout123`):

| Email | Role | Approved stores |
|-------|------|-----------------|
| `alex@example.com` | shopper | — |
| `jordan@example.com` | shopper | — |
| `casey@example.com` | employee | SnackStop — Campus |
| `taylor@example.com` | employee | Campus Corner Market — Downtown, QuickMart — South Chico |

## Run

```sh
npm run dev    # node --watch, reloads on file changes
npm start      # plain node
```

## Try the endpoints

```sh
# Health
curl http://localhost:3001/api/health

# Public browsing (no login): products, brands, categories, stores+ratings, reports
curl 'http://localhost:3001/api/products?search=red&category=Energy%20Drinks'
curl http://localhost:3001/api/stores
curl 'http://localhost:3001/api/reports?product_id=<product_id>'

# Log in (seeded shopper) -> token
TOKEN=$(curl -s -X POST http://localhost:3001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"alex@example.com","password":"scout123"}' | jq -r .token)

# Submit a report (201 on success; requires login)
curl -X POST http://localhost:3001/api/reports \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{
    "product_id": "<product_id>",
    "store_id": "<store_id>",
    "price": 3.19,
    "availability_status": "in_stock",
    "description": "Optional note"
  }'

# Save a favorite / manage alerts
curl -X POST http://localhost:3001/api/favorites \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"product_id":"<product_id>","store_id":null}'
curl -X PUT http://localhost:3001/api/alerts \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"product_id":"<product_id>","alert_type":"restock","is_enabled":true}'

# Employee verification (403 unless the employee is approved for that store)
curl -X POST http://localhost:3001/api/reports/<report_id>/verification \
  -H "Authorization: Bearer $EMP_TOKEN" -H 'Content-Type: application/json' \
  -d '{"status":"verified","notes":"Confirmed on shelf"}'
```

## Automated smoke test

With the API running:

```sh
BASE_URL=http://localhost:3001 ./tests/smoke.sh
```

It covers public reads, signup/login/logout, authenticated writes,
duplicate-favorite rejection, and employee verification scope, and exits
nonzero on any failure.

## Notes

- If the env vars are missing the server still starts, but database
  routes return `503` and `/api/health` reports
  `"database": "not configured"`.
- Report writes are rate-limited (20 per 15 min per IP); auth endpoints
  are limited too (30 per 15 min).
- Route documentation lives in `openapi.yaml` (OpenAPI 3.0).
- The same code runs on AWS Lambda via `serverless-http`
  (`api/serverless.yml`); see `docs/DEPLOYMENT.md`.
