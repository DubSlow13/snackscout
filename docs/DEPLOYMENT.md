# SnackScout — Deployment Guide (Prototype 3)

Before deploying, make sure the Supabase project is **unpaused** (free
projects may pause when idle) and its schema is up to date. A **fresh** demo
project uses `db/01_schema.sql`, `db/02_seed.sql`, `db/03_spec3.sql`, then
`db/04_catalog.sql` in order. **Do not apply `db/04_catalog.sql` to the
existing live database**: it already contains an expanded catalog and reports,
and the script would add additional fictional reports.

Target architecture for the public deployment:

```
Browser
  ├── React frontend      → AWS Amplify (static hosting, builds client/)
  └── /api/* requests     → AWS API Gateway → AWS Lambda (this Express app)
                                  │
                                  └── Supabase PostgreSQL (service-role key,
                                      stored in Lambda env vars only)
```

Local development is unchanged: `npm run dev` in `api/` listens on :3001 and
the Vite proxy forwards `/api/*`. Lambda mode activates automatically when
AWS sets `LAMBDA_TASK_ROOT`.

## Current deployment (live)

- **Frontend:** https://main.d39hdrwy67cf5f.amplifyapp.com
  (Amplify app `d39hdrwy67cf5f`, region us-east-2, auto-builds on push to `main`)
- **API:** https://nc6u169mg9.execute-api.us-east-2.amazonaws.com
  (`snackscout-api-dev`, Lambda `nodejs22.x`, us-east-2)

## AWS credentials (School profile / Learner Lab)

The `School` profile uses the new `aws login` flow, which stores credentials
in `~/.aws/login` — invisible to Serverless Framework's credential chain.
Export them into the environment before deploying:

```sh
aws login --profile School          # once, when the session expires
eval "$(aws configure export-credentials --profile School --format env)"
```

## Deploy the API to Lambda

```sh
cd api
npm install                       # installs serverless@3 locally (dev dep)
eval "$(aws configure export-credentials --profile School --format env)"
set -a && . ./.env && set +a      # load SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
node_modules/.bin/serverless deploy
```

`serverless deploy` prints the HTTP endpoint, e.g.
`https://nc6u169mg9.execute-api.us-east-2.amazonaws.com`.
Test it:

```sh
BASE_URL=https://nc6u169mg9.execute-api.us-east-2.amazonaws.com ./tests/smoke.sh
```

Optional hardening: set `ALLOWED_ORIGINS=https://main.d39hdrwy67cf5f.amplifyapp.com`
in `api/.env` and redeploy so browsers can only call the API from our frontend.

## Deploy the frontend to Amplify

The app was created via the AWS CLI using the `gh` OAuth token:

```sh
aws amplify create-app --name snackscout \
  --repository https://github.com/DubSlow13/snackscout \
  --oauth-token "$(gh auth token)" --platform WEB --region us-east-2

aws amplify create-branch --app-id <APP_ID> --branch-name main \
  --enable-auto-build --region us-east-2 \
  --environment-variables "VITE_API_URL=<API_GATEWAY_URL>"

aws amplify start-job --app-id <APP_ID> --branch-name main \
  --job-type RELEASE --region us-east-2
```

Amplify reads `amplify.yml` from the repo root — it builds `client/` and
publishes `client/dist`. `VITE_API_URL` is baked into the frontend build, so
redeploy the branch after changing it (`aws amplify start-job ...`).

## Verify end to end

- Open the Amplify URL: products, stores, and reports should load (all
  fetched from Supabase through the Lambda API).
- Log in (`alex@example.com` / `scout123`), submit a report, confirm it
  appears in Compare Stores with a Pending chip.
- `/api/health` on the API URL should return `"database": "configured"`.

## Rollback

Amplify keeps prior deployments (*Deployments → previous version*).
`serverless remove` tears down the Lambda + API Gateway when the project
ends (stops any AWS charges).

## Costs

All of this sits inside AWS free tier / Learner Lab limits for a class
demo: Amplify hosting, API Gateway, and Lambda all have generous free
allowances. Remember to run `serverless remove` and delete the Amplify app
when the semester ends.
