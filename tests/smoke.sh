#!/usr/bin/env bash
# SnackScout API smoke test (Prototype 3 / Level 3).
# Usage: BASE_URL=http://localhost:3001 ./tests/smoke.sh
# Optional env: DEMO_EMAIL / DEMO_PASSWORD (seeded shopper login),
#               EMPLOYEE_EMAIL / EMPLOYEE_PASSWORD (seeded employee login).
# Exits nonzero if any check fails.
#
# Note: JSON bodies are built in variables before each curl call because
# macOS ships bash 3.2, which mangles nested quotes inside "$(...)".

BASE_URL="${BASE_URL:-http://localhost:3001}"
DEMO_EMAIL="${DEMO_EMAIL:-alex@example.com}"
DEMO_PASSWORD="${DEMO_PASSWORD:-scout123}"
EMPLOYEE_EMAIL="${EMPLOYEE_EMAIL:-casey@example.com}"
EMPLOYEE_PASSWORD="${EMPLOYEE_PASSWORD:-scout123}"
UUID_RE='[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
FAILURES=0

check() {
  local name="$1" expected_status="$2" actual_status="$3" body="$4" grep_for="${5:-}"
  if [ "$actual_status" != "$expected_status" ]; then
    echo "FAIL: $name -> HTTP $actual_status (expected $expected_status)"
    FAILURES=$((FAILURES + 1))
    return
  fi
  if [ -n "$grep_for" ] && ! printf '%s' "$body" | grep -q "$grep_for"; then
    echo "FAIL: $name -> response did not contain '$grep_for'"
    FAILURES=$((FAILURES + 1))
    return
  fi
  echo "PASS: $name -> HTTP $actual_status"
}

get() { curl -s -w '\n%{http_code}' "$BASE_URL$1"; }
authed() { curl -s -w '\n%{http_code}' -H "Authorization: Bearer $TOKEN" "$@"; }
split() { STATUS=$(printf '%s' "$1" | tail -1); BODY=$(printf '%s' "$1" | sed '$d'); }
json_field() { printf '%s' "$2" | grep -oE "\"$1\":\"[^\"]*\"" | head -1 | cut -d'"' -f4; }

echo "Smoke testing SnackScout API at $BASE_URL"

# --- Public reads -----------------------------------------------------------
split "$(get /api/health)"
check "GET /api/health" 200 "$STATUS" "$BODY" '"status":"ok"'

split "$(get /api/products)"
check "GET /api/products" 200 "$STATUS" "$BODY" '"product_id"'
PRODUCT_ID=$(printf '%s' "$BODY" | grep -oE "$UUID_RE" | head -1)

split "$(get '/api/products?search=red')"
check "GET /api/products?search=red" 200 "$STATUS" "$BODY" 'Red Bull'

split "$(get "/api/products/$PRODUCT_ID")"
check "GET /api/products/{id}" 200 "$STATUS" "$BODY" "\"product_id\":\"$PRODUCT_ID\""

split "$(get /api/categories)"
check "GET /api/categories" 200 "$STATUS" "$BODY" 'Chips'

split "$(get /api/stores)"
check "GET /api/stores" 200 "$STATUS" "$BODY" '"rating_average"'
STORE_ID=$(printf '%s' "$BODY" | grep -oE "$UUID_RE" | head -1)

split "$(get /api/reports)"
check "GET /api/reports" 200 "$STATUS" "$BODY" '"verification_status"'

# --- Auth required ----------------------------------------------------------
split "$(get /api/favorites)"
check "GET /api/favorites (no auth)" 401 "$STATUS" "$BODY" '"error"'

REPORT_BODY="{\"product_id\":\"$PRODUCT_ID\",\"store_id\":\"$STORE_ID\",\"price\":1.99,\"availability_status\":\"in_stock\"}"
split "$(curl -s -w '\n%{http_code}' -X POST "$BASE_URL/api/reports" \
  -H 'Content-Type: application/json' -d "$REPORT_BODY")"
check "POST /api/reports (no auth)" 401 "$STATUS" "$BODY" '"error"'

LOGIN_BODY="{\"email\":\"$DEMO_EMAIL\",\"password\":\"$DEMO_PASSWORD\"}"
split "$(curl -s -w '\n%{http_code}' -X POST "$BASE_URL/api/auth/login" \
  -H 'Content-Type: application/json' -d "$LOGIN_BODY")"
check "POST /api/auth/login" 200 "$STATUS" "$BODY" '"token"'
TOKEN=$(json_field token "$BODY")

BAD_LOGIN_BODY="{\"email\":\"$DEMO_EMAIL\",\"password\":\"wrong-password\"}"
split "$(curl -s -w '\n%{http_code}' -X POST "$BASE_URL/api/auth/login" \
  -H 'Content-Type: application/json' -d "$BAD_LOGIN_BODY")"
check "POST /api/auth/login (bad password)" 401 "$STATUS" "$BODY" '"error"'

split "$(authed "$BASE_URL/api/auth/me")"
check "GET /api/auth/me" 200 "$STATUS" "$BODY" "$DEMO_EMAIL"

# --- Authenticated writes ---------------------------------------------------
REPORT_BODY="{\"product_id\":\"$PRODUCT_ID\",\"store_id\":\"$STORE_ID\",\"price\":1.99,\"availability_status\":\"in_stock\",\"description\":\"smoke.sh automated test\"}"
split "$(authed -X POST "$BASE_URL/api/reports" \
  -H 'Content-Type: application/json' -d "$REPORT_BODY")"
check "POST /api/reports (authed)" 201 "$STATUS" "$BODY" '"verification_status":"pending"'
NEW_REPORT_ID=$(json_field report_id "$BODY")

split "$(authed -X POST "$BASE_URL/api/reports" \
  -H 'Content-Type: application/json' \
  -d '{"product_id":"not-a-uuid","price":-5}')"
check "POST /api/reports (invalid)" 400 "$STATUS" "$BODY" '"error"'

FAV_BODY="{\"product_id\":\"$PRODUCT_ID\"}"
split "$(authed -X POST "$BASE_URL/api/favorites" \
  -H 'Content-Type: application/json' -d "$FAV_BODY")"
check "POST /api/favorites" 201 "$STATUS" "$BODY" '"favorite_id"'
FAVORITE_ID=$(json_field favorite_id "$BODY")

split "$(authed -X POST "$BASE_URL/api/favorites" \
  -H 'Content-Type: application/json' -d "$FAV_BODY")"
check "POST /api/favorites (duplicate)" 409 "$STATUS" "$BODY" '"error"'

ALERT_BODY="{\"product_id\":\"$PRODUCT_ID\",\"alert_type\":\"restock\",\"is_enabled\":true}"
split "$(authed -X PUT "$BASE_URL/api/alerts" \
  -H 'Content-Type: application/json' -d "$ALERT_BODY")"
check "PUT /api/alerts" 201 "$STATUS" "$BODY" '"alert_type":"restock"'

split "$(authed "$BASE_URL/api/alerts")"
check "GET /api/alerts" 200 "$STATUS" "$BODY" '"alert_id"'

# --- Employee verification scope --------------------------------------------
split "$(authed -X POST "$BASE_URL/api/reports/$NEW_REPORT_ID/verification" \
  -H 'Content-Type: application/json' -d '{"status":"verified"}')"
check "POST verification (shopper denied)" 403 "$STATUS" "$BODY" '"error"'

EMP_LOGIN_BODY="{\"email\":\"$EMPLOYEE_EMAIL\",\"password\":\"$EMPLOYEE_PASSWORD\"}"
split "$(curl -s -w '\n%{http_code}' -X POST "$BASE_URL/api/auth/login" \
  -H 'Content-Type: application/json' -d "$EMP_LOGIN_BODY")"
EMP_TOKEN=$(json_field token "$BODY")
if [ -z "$EMP_TOKEN" ]; then
  echo "SKIP: employee login (no seeded employee credentials)"
else
  # Verify succeeds only when the report's store is in the employee's
  # approved associations; otherwise the API must enforce 403.
  split "$(curl -s -w '\n%{http_code}' -H "Authorization: Bearer $EMP_TOKEN" "$BASE_URL/api/auth/me")"
  APPROVED=$(printf '%s' "$BODY" | grep -o "$STORE_ID")
  EXPECTED=403
  [ -n "$APPROVED" ] && EXPECTED=201
  split "$(curl -s -w '\n%{http_code}' -X POST "$BASE_URL/api/reports/$NEW_REPORT_ID/verification" \
    -H "Authorization: Bearer $EMP_TOKEN" -H 'Content-Type: application/json' \
    -d '{"status":"verified","notes":"smoke.sh"}')"
  check "POST verification (employee, store scope)" "$EXPECTED" "$STATUS" "$BODY"
fi

# --- Cleanup ----------------------------------------------------------------
split "$(authed -X DELETE "$BASE_URL/api/favorites/$FAVORITE_ID")"
check "DELETE /api/favorites/{id}" 200 "$STATUS" "$BODY" '"ok"'

split "$(authed -X POST "$BASE_URL/api/auth/logout")"
check "POST /api/auth/logout" 200 "$STATUS" "$BODY" '"ok"'

split "$(authed "$BASE_URL/api/auth/me")"
check "GET /api/auth/me (after logout)" 401 "$STATUS" "$BODY" '"error"'

echo
if [ "$FAILURES" -gt 0 ]; then
  echo "$FAILURES smoke test(s) FAILED"
  exit 1
fi
echo "All smoke tests passed"
