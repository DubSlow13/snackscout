# SnackScout

A mobile-first web app that helps shoppers find snacks and drinks, compare
community-reported prices and availability, and save favorite products.

## Project structure

```
snackscout/
├── client/       React frontend (Vite)
├── api/          Node.js backend (Express + Supabase)
├── db/           Database schema and seed scripts
├── supabase/     Database migrations and seed files
├── tests/        API smoke tests
└── docs/         Project documentation
```

## Prerequisites

- Node.js 18+ and npm
- A Supabase project initialized with `db/01_schema.sql` and `db/02_seed.sql`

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

**Live app:** _pending AWS Amplify deployment — see
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for step-by-step instructions._

The API runs both locally (`npm run dev`) and as an AWS Lambda function
(`api/serverless.yml`, `serverless-http` adapter). The frontend build reads
`VITE_API_URL` to reach the deployed API; see `client/.env.example`.

### Held for Specification 3 (placeholders — not built yet)

- Real login / authentication flow (demo account picker simulates it today)
- Final role-based behavior and any data-model changes
- Anything else the Analyst's Level 3 Specification approves or removes

### Known gaps

- Favorites and alert toggles persist in the browser only (demo accounts
  have no real auth).
- Employee verification of reports is simulated client-side; the API does
  not enforce roles yet.
- `POST /api/reports` is public but rate-limited (20 submissions per 15 min
  per IP) and CORS can be locked to the Amplify domain via
  `ALLOWED_ORIGINS`.
