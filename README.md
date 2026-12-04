# SnackScout

A mobile-first web app that helps shoppers find snacks and drinks, compare
community-reported prices and availability, check store ratings, and save
favorite products with restock/price-change alerts. Approved store
employees verify community reports from a dedicated dashboard.

## Project structure

```
snackscout/
├── client/       React frontend (Vite)
├── api/          Node.js backend (Express + Supabase, Lambda-ready)
├── db/           Database schema, seed, and Level 3 migration scripts
├── tests/        API smoke tests
└── docs/         Project documentation
```

## What the app does

- **Browse without an account:** search products by name/brand/category,
  swipe through product cards, compare community-reported prices across
  stores with sorting (price, distance) and availability filtering, and
  see store ratings.
- **Shopper account (log in):** save favorites — generally or at a
  specific store — manage restock/price-change alert preferences, and
  submit price/availability reports with an optional photo. Reports are
  append-only: corrections go in as new reports and history is preserved.
- **Employee account:** the Employee Dashboard lists reports for the
  employee's *approved* stores only, with red/yellow/green status
  indicators (Unverified / Pending / Verified). Verification is enforced
  server-side through employee-store associations.

## Demo accounts

Seeded accounts share the password **`scout123`**:

| Email | Role | Notes |
|-------|------|-------|
| `alex@example.com` | shopper | has seeded favorites + alerts |
| `jordan@example.com` | shopper | — |
| `casey@example.com` | employee | approved for SnackStop — Campus |
| `taylor@example.com` | employee | approved for Campus Corner Market + QuickMart |

You can also create your own shopper account from the Log In screen.

## Prerequisites

- Node.js 18+ and npm
- A Supabase project: for a **new/demo** database, initialize with
  `db/01_schema.sql`, `db/02_seed.sql`, `db/03_spec3.sql`, and
  `db/04_catalog.sql` (run in order in the SQL Editor). **Do not run**
  the additional demo-seed script against the existing live database.

## Running locally

The API needs Supabase credentials — copy `api/.env.example` to `api/.env`
and fill in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (see
[`api/README.md`](api/README.md) for details). Then start the API
(port 3001):

```sh
cd api
npm install
npm run dev
```

In a second terminal, start the client (port 5173):

```sh
cd client
npm install
npm run dev
```

The Vite dev server proxies `/api/*` requests to `http://localhost:3001`.
A health check is available at `http://localhost:3001/api/health`.

## Testing

With the API running:

```sh
BASE_URL=http://localhost:3001 ./tests/smoke.sh
```

API routes are documented in [`api/openapi.yaml`](api/openapi.yaml).

## Prototype 3 — deployment

**Live app:** https://main.d39hdrwy67cf5f.amplifyapp.com

The React frontend is hosted on AWS Amplify; its API calls go to an
independently running AWS Lambda + API Gateway backend
(`https://nc6u169mg9.execute-api.us-east-2.amazonaws.com`), which talks to
the live Supabase database. See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
for how it's wired and how to redeploy. The [Prototype 3 checklist](docs/PROTOTYPE3_CHECKLIST.md) covers reproducible setup and acceptance checks.

The API runs both locally (`npm run dev`) and as an AWS Lambda function
(`api/serverless.yml`, `serverless-http` adapter). The frontend build reads
`VITE_API_URL` to reach the deployed API; see `client/.env.example`.

### Known gaps

- In-app notifications appear in Saved Products when new community reports
  indicate a restock or price change after a saved alert preference is enabled.
  Read state is stored in this browser; email, SMS, and push delivery are not implemented.
- Product images are illustrative placeholders
  (`client/public/products/*.svg`), not real product photography.
- Distance sorting uses the browser's geolocation when allowed, otherwise
  a fixed Chico campus reference point — distances are straight-line.
- Store ratings come from seeded community-review data; shoppers cannot
  submit ratings (not a confirmed requirement in the spec).
- Employee accounts must be provisioned manually (insert a user with role
  `employee` plus an `approved` row in `employee_store_associations`).
- `POST /api/reports` and auth endpoints are rate-limited per IP; CORS can
  be locked to the Amplify domain via `ALLOWED_ORIGINS`.
