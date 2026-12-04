import express from 'express'
import cors from 'cors'
import serverless from 'serverless-http'
import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const app = express()
const PORT = process.env.PORT || 3001

// CORS: when ALLOWED_ORIGINS is set (comma-separated list) only those
// origins may call the API. Otherwise reflect any origin, which keeps the
// prototype usable from localhost, Codespaces, and the Amplify domain.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

app.use(cors({ origin: ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS : true }))
// 2mb accommodates an optional compressed report photo sent as a data URL.
app.use(express.json({ limit: '2mb' }))

// Fixed-window rate limits for public write endpoints. These keep an
// unauthenticated-adjacent API from being flooded. Per-process state is
// acceptable for a class prototype (one Lambda container or one node).
const WINDOW_MS = 15 * 60 * 1000
const buckets = new Map()

function rateLimit(limit, message) {
  return (req, res, next) => {
    const now = Date.now()
    const key = `${req.path}:${req.ip}`
    const bucket = buckets.get(key) || { count: 0, resetAt: now + WINDOW_MS }
    if (now > bucket.resetAt) {
      bucket.count = 0
      bucket.resetAt = now + WINDOW_MS
    }
    if (bucket.count >= limit) {
      return res.status(429).json({ error: message })
    }
    bucket.count += 1
    buckets.set(key, bucket)
    next()
  }
}

const limitReports = rateLimit(20, 'Too many report submissions. Please try again later.')
const limitAuth = rateLimit(30, 'Too many attempts. Please try again later.')

const SUPABASE_URL = process.env.SUPABASE_URL
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

// The service-role key bypasses row level security, so this client must only
// ever exist on the server. It is never sent to the React frontend.
let supabase = null
if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })
} else {
  console.warn('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set - database routes will return 503')
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const AVAILABILITY_STATUSES = ['in_stock', 'out_of_stock']
const REPORT_STATUSES = ['unverified', 'pending', 'verified']
const ALERT_TYPES = ['restock', 'price_change']
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const PHOTO_MAX_LEN = 1_800_000 // ~1.8mb data URL cap (DB column is TEXT)

function requireDb(req, res, next) {
  if (!supabase) {
    return res.status(503).json({ error: 'Database is not configured on this server' })
  }
  next()
}

function badRequest(res, message) {
  return res.status(400).json({ error: message })
}

function sendDbError(res, error) {
  console.error(error)
  return res.status(500).json({ error: 'Database request failed' })
}

// ---------------------------------------------------------------------------
// Passwords (scrypt — Node built-in, format: scrypt:<salt_hex>:<hash_hex>)
// ---------------------------------------------------------------------------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${hash}`
}

function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt:')) return false
  const [, salt, hash] = stored.split(':')
  const candidate = crypto.scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)
}

// ---------------------------------------------------------------------------
// Sessions + auth middleware
// ---------------------------------------------------------------------------
async function approvedStores(userId) {
  const { data, error } = await supabase
    .from('employee_store_associations')
    .select('store_id')
    .eq('user_id', userId)
    .eq('verification_status', 'approved')
  if (error) throw error
  return data.map((row) => row.store_id)
}

function publicUser(row, approved = []) {
  return {
    user_id: row.user_id,
    name: row.name,
    email: row.email,
    role: row.role,
    created_at: row.created_at,
    approved_stores: approved,
  }
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex')
  const { error } = await supabase.from('sessions').insert({
    token,
    user_id: userId,
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  })
  if (error) throw error
  return token
}

// Parses `Authorization: Bearer <token>` and attaches req.user / req.sessionToken.
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) return res.status(401).json({ error: 'Authentication required' })

  const { data: session, error } = await supabase
    .from('sessions')
    .select('token, expires_at, users(user_id, name, email, role, created_at)')
    .eq('token', token)
    .maybeSingle()
  if (error) return sendDbError(res, error)
  if (!session || !session.users) return res.status(401).json({ error: 'Invalid or expired session' })
  if (new Date(session.expires_at) < new Date()) {
    await supabase.from('sessions').delete().eq('token', token)
    return res.status(401).json({ error: 'Invalid or expired session' })
  }

  req.sessionToken = token
  req.user = session.users
  try {
    req.user.approved_stores = req.user.role === 'employee' ? await approvedStores(req.user.user_id) : []
  } catch (e) {
    return sendDbError(res, e)
  }
  next()
}

function requireEmployee(req, res, next) {
  if (req.user.role !== 'employee') {
    return res.status(403).json({ error: 'Employee account required' })
  }
  next()
}

// ---------------------------------------------------------------------------
// Auth routes
// ---------------------------------------------------------------------------
app.post('/api/auth/signup', limitAuth, requireDb, async (req, res) => {
  const { name, email, password } = req.body ?? {}
  if (typeof name !== 'string' || name.trim().length < 2) {
    return badRequest(res, 'name is required (at least 2 characters)')
  }
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
    return badRequest(res, 'a valid email is required')
  }
  if (typeof password !== 'string' || password.length < 6) {
    return badRequest(res, 'password must be at least 6 characters')
  }

  const normalizedEmail = email.trim().toLowerCase()
  const { data: existing, error: lookupError } = await supabase
    .from('users').select('user_id').eq('email', normalizedEmail).maybeSingle()
  if (lookupError) return sendDbError(res, lookupError)
  if (existing) return res.status(409).json({ error: 'An account with that email already exists' })

  // New signups are always shoppers; employee accounts are provisioned with
  // approved store associations and cannot be self-created.
  const { data: user, error } = await supabase
    .from('users')
    .insert({ name: name.trim(), email: normalizedEmail, password_hash: hashPassword(password), role: 'shopper' })
    .select('user_id, name, email, role, created_at')
    .single()
  if (error) return sendDbError(res, error)

  try {
    const token = await createSession(user.user_id)
    res.status(201).json({ token, user: publicUser(user) })
  } catch (e) {
    return sendDbError(res, e)
  }
})

app.post('/api/auth/login', limitAuth, requireDb, async (req, res) => {
  const { email, password } = req.body ?? {}
  if (typeof email !== 'string' || typeof password !== 'string') {
    return badRequest(res, 'email and password are required')
  }
  const { data: user, error } = await supabase
    .from('users')
    .select('user_id, name, email, role, created_at, password_hash')
    .eq('email', email.trim().toLowerCase())
    .maybeSingle()
  if (error) return sendDbError(res, error)
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Incorrect email or password' })
  }
  try {
    const token = await createSession(user.user_id)
    const stores = user.role === 'employee' ? await approvedStores(user.user_id) : []
    res.json({ token, user: publicUser(user, stores) })
  } catch (e) {
    return sendDbError(res, e)
  }
})

app.post('/api/auth/logout', requireDb, requireAuth, async (req, res) => {
  const { error } = await supabase.from('sessions').delete().eq('token', req.sessionToken)
  if (error) return sendDbError(res, error)
  res.json({ ok: true })
})

app.get('/api/auth/me', requireDb, requireAuth, (req, res) => {
  res.json(publicUser(req.user, req.user.approved_stores))
})

// ---------------------------------------------------------------------------
// Public read routes (no login required per Level 3 spec)
// ---------------------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'snackscout-api', database: supabase ? 'configured' : 'not configured' })
})

// GET /api/products?search=<name>&brand=<brand>&category=<category>
// Search matches every whitespace-separated term against name OR brand so
// queries like "mt dew" or "mountain" still find "Mtn Dew".
app.get('/api/products', requireDb, async (req, res) => {
  let query = supabase.from('products').select('*').order('name')
  const { search, brand, category } = req.query
  if (search) {
    const terms = String(search).trim().split(/\s+/).map((t) => t.replace(/[^a-zA-Z0-9&'-]/g, '')).filter(Boolean)
    for (const t of terms) query = query.or(`name.ilike.%${t}%,brand.ilike.%${t}%`)
  }
  if (brand) query = query.eq('brand', brand)
  if (category) query = query.eq('category', category)
  const { data, error } = await query
  if (error) return sendDbError(res, error)
  res.json(data)
})

// GET /api/brands - distinct brand names for the search dropdown
app.get('/api/brands', requireDb, async (req, res) => {
  const { data, error } = await supabase.from('products').select('brand').order('brand')
  if (error) return sendDbError(res, error)
  res.json([...new Set(data.map((row) => row.brand))])
})

// GET /api/categories - distinct categories for the filter dropdown
app.get('/api/categories', requireDb, async (req, res) => {
  const { data, error } = await supabase.from('products').select('category').order('category')
  if (error) return sendDbError(res, error)
  res.json([...new Set(data.map((row) => row.category))])
})

// GET /api/products/:id
app.get('/api/products/:id', requireDb, async (req, res) => {
  const { id } = req.params
  if (!UUID_RE.test(id)) return badRequest(res, 'id must be a UUID')
  const { data, error } = await supabase.from('products').select('*').eq('product_id', id).maybeSingle()
  if (error) return sendDbError(res, error)
  if (!data) return res.status(404).json({ error: 'Product not found' })
  res.json(data)
})

// GET /api/stores - embeds each branch's rating average/count (Level 3:
// ratings are required alongside comparisons and unrated stores must be
// distinguishable from rated ones).
app.get('/api/stores', requireDb, async (req, res) => {
  const [stores, ratings] = await Promise.all([
    supabase.from('stores').select('*').order('store_name').order('branch_name'),
    supabase.from('store_ratings').select('store_id, rating_value'),
  ])
  if (stores.error) return sendDbError(res, stores.error)
  if (ratings.error) return sendDbError(res, ratings.error)

  const byStore = new Map()
  for (const row of ratings.data) {
    const entry = byStore.get(row.store_id) || { sum: 0, count: 0 }
    entry.sum += Number(row.rating_value)
    entry.count += 1
    byStore.set(row.store_id, entry)
  }
  res.json(stores.data.map((s) => {
    const r = byStore.get(s.store_id)
    return {
      ...s,
      rating_average: r ? Number((r.sum / r.count).toFixed(1)) : null,
      rating_count: r ? r.count : 0,
    }
  }))
})

// Latest verification per report → derived status (default 'pending').
async function loadReportStatus() {
  const { data, error } = await supabase
    .from('report_verifications')
    .select('report_id, verification_id, verification_status, verified_at')
  if (error) return { error }
  const byReport = new Map()
  for (const v of data) {
    const existing = byReport.get(v.report_id)
    if (!existing || new Date(v.verified_at) > new Date(existing.verified_at)) {
      byReport.set(v.report_id, v.verification_status)
    }
  }
  return { byReport }
}

// GET /api/reports?product_id=&store_id=
// Each report carries: reporter_name, verification_status (unverified |
// pending | verified), plus a verification detail object when one exists.
app.get('/api/reports', requireDb, async (req, res) => {
  const { product_id, store_id } = req.query
  for (const [name, value] of Object.entries({ product_id, store_id })) {
    if (value && !UUID_RE.test(value)) return badRequest(res, `${name} must be a UUID`)
  }
  let query = supabase
    .from('product_reports')
    .select('*, reporter:users(name)')
    .order('submitted_at', { ascending: false })
  if (product_id) query = query.eq('product_id', product_id)
  if (store_id) query = query.eq('store_id', store_id)
  const [{ data, error }, { byReport, error: vError }] = await Promise.all([query, loadReportStatus()])
  if (error) return sendDbError(res, error)
  if (vError) return sendDbError(res, vError)
  res.json(data.map((r) => ({
    ...r,
    reporter_name: r.reporter?.name ?? null,
    reporter: undefined,
    verification_status: byReport.get(r.report_id) ?? 'pending',
  })))
})

// ---------------------------------------------------------------------------
// Authenticated routes
// ---------------------------------------------------------------------------
// POST /api/reports - submit a community price/availability report.
// Corrections are always new reports; earlier submissions are preserved.
app.post('/api/reports', limitReports, requireDb, requireAuth, async (req, res) => {
  const { product_id, store_id, price, availability_status, description, photo_url } = req.body ?? {}

  for (const [name, value] of Object.entries({ product_id, store_id })) {
    if (!value || !UUID_RE.test(value)) return badRequest(res, `${name} is required and must be a UUID`)
  }
  const numericPrice = typeof price === 'string' && price.trim() !== '' ? Number(price) : price
  if (!Number.isFinite(numericPrice) || numericPrice < 0 || numericPrice > 99999999.99) {
    return badRequest(res, 'price is required and must be a nonnegative number')
  }
  if (!AVAILABILITY_STATUSES.includes(availability_status)) {
    return badRequest(res, `availability_status must be one of: ${AVAILABILITY_STATUSES.join(', ')}`)
  }
  if (description !== undefined && description !== null && typeof description !== 'string') {
    return badRequest(res, 'description must be a string')
  }
  if (photo_url !== undefined && photo_url !== null && (typeof photo_url !== 'string' || photo_url.length > PHOTO_MAX_LEN)) {
    return badRequest(res, 'photo_url must be a string under ~1.8mb')
  }

  const [product, store] = await Promise.all([
    supabase.from('products').select('product_id').eq('product_id', product_id).maybeSingle(),
    supabase.from('stores').select('store_id').eq('store_id', store_id).maybeSingle(),
  ])
  if (product.error || store.error) return sendDbError(res, product.error || store.error)
  if (!product.data) return res.status(404).json({ error: 'Product not found' })
  if (!store.data) return res.status(404).json({ error: 'Store not found' })

  const { data, error } = await supabase
    .from('product_reports')
    .insert({
      product_id,
      store_id,
      user_id: req.user.user_id,
      price: numericPrice,
      availability_status,
      description: description || null,
      photo_url: photo_url || null,
    })
    .select()
    .single()
  if (error) return sendDbError(res, error)
  res.status(201).json({ ...data, reporter_name: req.user.name, verification_status: 'pending' })
})

// POST /api/reports/:id/verification — employees verify reports at their
// approved stores only. Statuses: verified | unverified | pending.
app.post('/api/reports/:id/verification', requireDb, requireAuth, requireEmployee, async (req, res) => {
  const { id } = req.params
  const { status, notes } = req.body ?? {}
  if (!UUID_RE.test(id)) return badRequest(res, 'id must be a UUID')
  if (!REPORT_STATUSES.includes(status)) {
    return badRequest(res, `status must be one of: ${REPORT_STATUSES.join(', ')}`)
  }
  if (notes !== undefined && notes !== null && typeof notes !== 'string') {
    return badRequest(res, 'notes must be a string')
  }

  const { data: report, error: reportError } = await supabase
    .from('product_reports').select('report_id, store_id').eq('report_id', id).maybeSingle()
  if (reportError) return sendDbError(res, reportError)
  if (!report) return res.status(404).json({ error: 'Report not found' })

  // Enforce approved-store association server-side (Spec 3: employees may
  // only verify reports for their authorized locations).
  const { data: association, error: assocError } = await supabase
    .from('employee_store_associations')
    .select('association_id')
    .eq('user_id', req.user.user_id)
    .eq('store_id', report.store_id)
    .eq('verification_status', 'approved')
    .maybeSingle()
  if (assocError) return sendDbError(res, assocError)
  if (!association) {
    return res.status(403).json({ error: 'You are not approved to verify reports for this store' })
  }

  const { data, error } = await supabase
    .from('report_verifications')
    .insert({ report_id: id, association_id: association.association_id, verification_status: status, notes: notes || null })
    .select()
    .single()
  if (error) return sendDbError(res, error)
  res.status(201).json({ verification: data, report_status: status })
})

// GET /api/favorites - the caller's saved products (general + store-specific)
app.get('/api/favorites', requireDb, requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('favorites')
    .select('*')
    .eq('user_id', req.user.user_id)
    .order('created_at', { ascending: false })
  if (error) return sendDbError(res, error)
  res.json(data)
})

// POST /api/favorites { product_id, store_id? }
app.post('/api/favorites', requireDb, requireAuth, async (req, res) => {
  const { product_id, store_id } = req.body ?? {}
  if (!product_id || !UUID_RE.test(product_id)) return badRequest(res, 'product_id is required and must be a UUID')
  if (store_id !== undefined && store_id !== null && !UUID_RE.test(store_id)) {
    return badRequest(res, 'store_id must be a UUID when provided')
  }

  const [product, store] = await Promise.all([
    supabase.from('products').select('product_id').eq('product_id', product_id).maybeSingle(),
    store_id ? supabase.from('stores').select('store_id').eq('store_id', store_id).maybeSingle() : { data: true, error: null },
  ])
  if (product.error || store.error) return sendDbError(res, product.error || store.error)
  if (!product.data) return res.status(404).json({ error: 'Product not found' })
  if (!store.data) return res.status(404).json({ error: 'Store not found' })

  // Duplicate favorite check (same user + product + store-or-null).
  let dup = supabase.from('favorites').select('favorite_id')
    .eq('user_id', req.user.user_id).eq('product_id', product_id)
  dup = store_id ? dup.eq('store_id', store_id) : dup.is('store_id', null)
  const { data: existing, error: dupError } = await dup.maybeSingle()
  if (dupError) return sendDbError(res, dupError)
  if (existing) return res.status(409).json({ error: 'Already in your saved products' })

  const { data, error } = await supabase
    .from('favorites')
    .insert({ user_id: req.user.user_id, product_id, store_id: store_id ?? null })
    .select()
    .single()
  if (error) return sendDbError(res, error)
  res.status(201).json(data)
})

// DELETE /api/favorites/:id - removes the favorite and its alert preferences.
app.delete('/api/favorites/:id', requireDb, requireAuth, async (req, res) => {
  const { id } = req.params
  if (!UUID_RE.test(id)) return badRequest(res, 'id must be a UUID')

  const { data: favorite, error: favError } = await supabase
    .from('favorites').select('*').eq('favorite_id', id).eq('user_id', req.user.user_id).maybeSingle()
  if (favError) return sendDbError(res, favError)
  if (!favorite) return res.status(404).json({ error: 'Favorite not found' })

  let alerts = supabase.from('alert_preferences').delete()
    .eq('user_id', req.user.user_id).eq('product_id', favorite.product_id)
  alerts = favorite.store_id ? alerts.eq('store_id', favorite.store_id) : alerts.is('store_id', null)
  await alerts // best effort; alert cleanup shouldn't block the delete

  const { error } = await supabase.from('favorites').delete().eq('favorite_id', id)
  if (error) return sendDbError(res, error)
  res.json({ ok: true })
})

// GET /api/alerts - the caller's alert preferences
app.get('/api/alerts', requireDb, requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('alert_preferences')
    .select('*')
    .eq('user_id', req.user.user_id)
  if (error) return sendDbError(res, error)
  res.json(data)
})

// PUT /api/alerts { product_id, store_id?, alert_type, is_enabled }
// Upserts one preference per (user, product, store, alert_type).
app.put('/api/alerts', requireDb, requireAuth, async (req, res) => {
  const { product_id, store_id, alert_type, is_enabled } = req.body ?? {}
  if (!product_id || !UUID_RE.test(product_id)) return badRequest(res, 'product_id is required and must be a UUID')
  if (store_id !== undefined && store_id !== null && !UUID_RE.test(store_id)) {
    return badRequest(res, 'store_id must be a UUID when provided')
  }
  if (!ALERT_TYPES.includes(alert_type)) {
    return badRequest(res, `alert_type must be one of: ${ALERT_TYPES.join(', ')}`)
  }
  if (typeof is_enabled !== 'boolean') return badRequest(res, 'is_enabled must be a boolean')

  let existing = supabase.from('alert_preferences').select('alert_id')
    .eq('user_id', req.user.user_id).eq('product_id', product_id).eq('alert_type', alert_type)
  existing = store_id ? existing.eq('store_id', store_id) : existing.is('store_id', null)
  const { data: found, error: findError } = await existing.maybeSingle()
  if (findError) return sendDbError(res, findError)

  if (found) {
    const { data, error } = await supabase
      .from('alert_preferences').update({ is_enabled }).eq('alert_id', found.alert_id).select().single()
    if (error) return sendDbError(res, error)
    return res.json(data)
  }
  const { data, error } = await supabase
    .from('alert_preferences')
    .insert({ user_id: req.user.user_id, product_id, store_id: store_id ?? null, alert_type, is_enabled })
    .select()
    .single()
  if (error) return sendDbError(res, error)
  res.status(201).json(data)
})

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' })
})

// Safety net: never leave a request hanging on an unexpected error.
// Preserves client-error status (e.g. body-parser's 400 on bad JSON).
app.use((err, req, res, _next) => {
  const status = Number(err.status || err.statusCode) || 500
  if (status >= 500) console.error(err)
  res.status(status).json({ error: status === 400 ? 'Malformed request body' : 'Unexpected server error' })
})

// Lambda sets AWS_* env vars; locally we keep listening on PORT.
const runningInLambda = !!(process.env.LAMBDA_TASK_ROOT || process.env.AWS_LAMBDA_FUNCTION_NAME)
if (!runningInLambda) {
  app.listen(PORT, () => {
    console.log(`SnackScout API listening on http://localhost:${PORT}`)
  })
}

export const handler = serverless(app)
