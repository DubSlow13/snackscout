# Prototype 3 delivery and verification checklist

**Existing deployed URL (do not change):**
https://main.d39hdrwy67cf5f.amplifyapp.com/

**API:** https://nc6u169mg9.execute-api.us-east-2.amazonaws.com

This document records reproducible code artifacts and the manual checks that
still need live confirmation. A deployment URL or a committed test is not
proof that the live database migration and all interactions have passed.

## Reproducible setup

1. In Supabase SQL Editor, run `db/01_schema.sql`, `db/02_seed.sql`,
   `db/03_spec3.sql`, then **`db/04_catalog.sql`** in order on a clean
   demo database. The existing live database already has 19 products and
   27 reports (verified by read-only GitHub Actions checks on Dec 4, 2026);
   **do not run 04 on the live instance**.
2. `04_catalog.sql` is a reproducible demo data script for a **fresh** database,
   not a migration to apply on the existing live database. It is rerunnable
   on that fresh demo database and does not delete records. It supplies 15 additional snack/drink products, 30 sample reports
   across the existing four fictional branches, and examples of verified
   and unverified statuses. Pending remains the default for other reports.
3. On a clean setup, expect at least 19 products, 35 reports, 8
   verifications, 4 stores, and 8 seeded store ratings. See the count query
   at the bottom of 04. **Do not interpret a code commit as proof this was
   applied to the live Supabase instance.**
4. Environment variables are configured outside Git:
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the Lambda API;
   `VITE_API_URL` in Amplify should remain set to the existing API Gateway
   origin. Never put the service-role key in the browser or GitHub.

## Prototype 3 functionality — manual acceptance pass

| Flow | Expected outcome |
| --- | --- |
| Open Home logged out | App loads live data; search/comparisons are public |
| Find Products → Search Results | Product-name, brand, category filters; previous/next card navigation |
| Search `mountain` and `mt dew` | Finds Mtn Dew when expanded catalog is applied |
| Product Details → Compare Stores | Prices from most recent report per store; cheapest-first default |
| Compare filters | In-stock filter, high/low price, near/far distance; fallback location identified |
| Compare store information | Star rating, reported availability, age/date, verification badge, history |
| Log In → Saved Products | General and store-specific favorites persist on reload |
| Restock Alert Settings | Restock and price-change preferences persist; new matching report changes appear in the in-app inbox (Saved Products) |
| Report Product → Confirmation | Valid report creates a new record without overwriting earlier reports |
| Employee: Casey | Can verify reports for approved SnackStop Campus store only |
| Employee: Taylor | Can verify approved Downtown / South Chico stores only |
| Shopper or unapproved employee | Verification denied by the API, not only hidden in the UI |
| Small/mobile browser | Screen controls remain usable around 375px width |

## Read-only deployed API checks

These GET requests do **not** mutate the demo database:

```sh
API=https://nc6u169mg9.execute-api.us-east-2.amazonaws.com
curl -fsS "$API/api/health"
curl -fsS "$API/api/products"
curl -fsS "$API/api/stores"
curl -fsS "$API/api/reports"
```

The project also has `tests/smoke.sh` for full write-path testing.
**Do not run it against the shared live database** unless test data is
acceptable: it submits a permanent new report and verification event.
Its favorite and session cleanup does not remove the report.

## Code quality and submission evidence

- GitHub Actions workflow `.github/workflows/ci.yml` installs/builds
  the React client, checks API syntax, validates the smoke-test shell,
  and checks the API health endpoint with no secrets.
- Review the CI result on the pull request before merging.
- Keep `README.md`, `api/openapi.yaml`, `docs/DEPLOYMENT.md`,
  the SQL scripts, and `SnackScout_Page_Screenshots.pdf` with the
  submission. Recheck screenshots against the final deployed UI.
- Email, SMS, and push notifications and employee self-provisioning are
  intentionally not implemented; in-app event notifications are derived from
  the preserved report history. See `README.md` known gaps.
