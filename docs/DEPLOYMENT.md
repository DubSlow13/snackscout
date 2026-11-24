# SnackScout — Deployment Guide (Prototype 3)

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

## Step 1 — Deploy the API to Lambda (gets you the public API URL)

Prereqs: an AWS account, AWS credentials configured locally
(`aws configure` or an IAM user with `AWS_ACCESS_KEY_ID` /
`AWS_SECRET_ACCESS_KEY` exported).

```sh
cd api
npm install -g serverless        # one time; or use: npx serverless
cp .env.example .env             # fill in SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
serverless deploy
```

`serverless deploy` prints the HTTP endpoint, e.g.
`https://abc123.execute-api.us-east-1.amazonaws.com`.
Test it:

```sh
BASE_URL=https://abc123.execute-api.us-east-1.amazonaws.com ./tests/smoke.sh
```

Optional hardening (once the Amplify URL exists): set
`ALLOWED_ORIGINS=https://main.<app>.amplifyapp.com` in `api/.env` and
redeploy so browsers can only call the API from our frontend.

## Step 2 — Deploy the frontend to Amplify (gets you the public app URL)

1. AWS Console → **Amplify** → *Create new app* → **Host web app** → GitHub.
2. Pick `DubSlow13/snackscout`, branch `main`.
3. Amplify detects `amplify.yml` at the repo root — it builds `client/` and
   publishes `client/dist`.
4. Before the first deploy, add the environment variable under
   *App settings → Environment variables*:
   `VITE_API_URL=https://abc123.execute-api.us-east-1.amazonaws.com`
5. Deploy. The public URL is `https://main.<app-id>.amplifyapp.com`.

Order matters: deploy the API first so `VITE_API_URL` is known before the
frontend build runs. (You can also redeploy the frontend afterward —
*Amplify → Redeploy this version*.)

## Step 3 — Verify end to end

- Open the Amplify URL: products, stores, and reports should load (all
  fetched from Supabase through the Lambda API).
- Submit a report from the UI and confirm it appears in Compare Stores.
- `/api/health` on the API URL should return `"database": "configured"`.

## Rollback

Amplify keeps prior deployments (*Deployments → previous version*).
`serverless remove` tears down the Lambda + API Gateway when the project
ends (stops any AWS charges).

## Costs

All of this sits inside AWS free tier for a class demo: Amplify hosting,
API Gateway, and Lambda all have generous free allowances. Remember to run
`serverless remove` and delete the Amplify app when the semester ends.
