// Thin client for the SnackScout Express API.
// The API answers with Supabase column names (product_id, submitted_at, ...);
// the map helpers below convert rows into the shapes the UI already uses.
//
// Local dev talks to the API through the Vite proxy at /api. Deployed builds
// (Amplify) set VITE_API_URL to the API Gateway origin instead.
const BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/+$/, '')}/api`
  : '/api'

// Session token storage. The token is a random bearer credential issued by
// the API on login/signup; it identifies the account on protected routes.
const TOKEN_KEY = 'snackscout-session'
let authToken = null
try { authToken = window.localStorage.getItem(TOKEN_KEY) } catch { /* private mode */ }

export function setSession(token) {
  authToken = token
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch { /* private mode */ }
}
export function hasSession() { return !!authToken }

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) }
  if (authToken) headers.Authorization = `Bearer ${authToken}`
  const response = await fetch(`${BASE}${path}`, { ...options, headers })
  let body = null
  try { body = await response.json() } catch { /* non-JSON error body */ }
  if (!response.ok) {
    const err = new Error(body?.error || `Request failed (${response.status})`)
    err.status = response.status
    throw err
  }
  return body
}

const json = (method, payload) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
})

export function mapProduct(row) {
  return {
    id: row.product_id, name: row.name, brand: row.brand, flavor: row.flavor,
    category: row.category, image: row.image_url || '/products/default.svg',
  }
}

export function mapStore(row) {
  return {
    id: row.store_id, name: row.store_name, branch: row.branch_name,
    address: row.address, hours: row.operating_hours,
    lat: Number(row.latitude), lon: Number(row.longitude),
    rating: row.rating_average ?? null, ratingCount: row.rating_count ?? 0,
  }
}

export function mapReport(row) {
  return {
    id: row.report_id, productId: row.product_id, storeId: row.store_id, userId: row.user_id,
    price: Number(row.price), availability: row.availability_status,
    submittedAt: row.submitted_at, description: row.description || '',
    photoUrl: row.photo_url || null, reporterName: row.reporter_name || null,
    status: row.verification_status || 'pending',
  }
}

export function mapFavorite(row) {
  return {
    id: row.favorite_id, userId: row.user_id, productId: row.product_id,
    storeId: row.store_id ?? null, createdAt: row.created_at,
  }
}

export function mapAlert(row) {
  return {
    id: row.alert_id, productId: row.product_id, storeId: row.store_id ?? null,
    type: row.alert_type, enabled: row.is_enabled, createdAt: row.created_at,
  }
}

export const api = {
  // Auth
  signup: (name, email, password) => request('/auth/signup', json('POST', { name, email, password })),
  login: (email, password) => request('/auth/login', json('POST', { email, password })),
  logout: () => request('/auth/logout', json('POST', {})),
  me: () => request('/auth/me'),

  // Public data
  getProducts: ({ search = '', brand = '', category = '' } = {}) => {
    const params = new URLSearchParams()
    if (search) params.set('search', search)
    if (brand) params.set('brand', brand)
    if (category) params.set('category', category)
    const suffix = params.size ? `?${params}` : ''
    return request(`/products${suffix}`).then((rows) => rows.map(mapProduct))
  },
  getStores: () => request('/stores').then((rows) => rows.map(mapStore)),
  getReports: () => request('/reports').then((rows) => rows.map(mapReport)),

  // Authenticated
  postReport: (payload) => request('/reports', json('POST', payload)).then(mapReport),
  getFavorites: () => request('/favorites').then((rows) => rows.map(mapFavorite)),
  postFavorite: (product_id, store_id = null) =>
    request('/favorites', json('POST', { product_id, store_id })).then(mapFavorite),
  deleteFavorite: (id) => request(`/favorites/${id}`, { method: 'DELETE' }),
  getAlerts: () => request('/alerts').then((rows) => rows.map(mapAlert)),
  putAlert: (payload) => request('/alerts', json('PUT', payload)).then(mapAlert),
  verifyReport: (reportId, status, notes) =>
    request(`/reports/${reportId}/verification`, json('POST', { status, notes })),
}
