import { useEffect, useMemo, useRef, useState } from 'react'
import { api, setSession, hasSession } from './api.js'

// SnackScout Prototype 3: Level 3 Specification.
// Real login sessions replace the demo account picker. Browsing is public;
// favorites, alerts, and report submission require an account. Employees
// verify reports only for their approved store locations (enforced by the API).

const COLORS = { accent: '#ff8a3d', accentSoft: 'rgba(255,138,61,0.12)', text: '#eef2f8', muted: '#98a3b4', line: '#2a3243' }
const FORM_STYLE = { display: 'grid', gap: '12px', maxWidth: '580px', marginTop: '16px' }
const FIELD_STYLE = { width: '100%', padding: '12px', fontSize: '16px', border: `1px solid ${COLORS.line}`, borderRadius: '10px', background: '#0f1420', color: COLORS.text }
const CARD_STYLE = { background: '#1a2130', padding: '22px', border: `1px solid ${COLORS.line}`, borderLeft: '5px solid #ff7a1a', borderRadius: '16px', marginBottom: '14px', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }
const ROW_STYLE = { display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', margin: '16px 0 24px' }

// Report verification statuses — red / yellow / green per the Level 3 spec.
const STATUS = {
  unverified: { label: 'Unverified', bg: 'rgba(255,92,92,0.14)', fg: '#ff8f8f' },
  pending: { label: 'Pending', bg: 'rgba(255,196,66,0.14)', fg: '#ffcf6b' },
  verified: { label: 'Verified', bg: 'rgba(74,222,143,0.14)', fg: '#5ee6a0' },
}

// Default distance reference when geolocation is unavailable/denied:
// the seeded stores cluster around Chico, CA so we anchor on the campus store.
const CAMPUS_ORIGIN = { lat: 39.7285, lon: -121.8375, label: 'Chico campus reference point' }

function getProduct(list, id) { return list.find((p) => p.id === id) }
function getStore(list, id) { return list.find((s) => s.id === id) }
function storeLabel(store) { return store ? `${store.name} — ${store.branch}` : 'Unknown store' }
function money(price) { return `$${Number(price).toFixed(2)}` }
function displayDate(date) { return new Date(date).toLocaleString() }
function availabilityLabel(status) { return status === 'in_stock' ? 'In stock' : 'Out of stock' }

function milesBetween(a, b) {
  const rad = (v) => v * Math.PI / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 3958.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

// Downscale a chosen photo to a compact JPEG data URL for photo_url storage.
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, 900 / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(img.src)
      resolve(canvas.toDataURL('image/jpeg', 0.75))
    }
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}

function Action({ children, onClick, type = 'button', variant = 'soft', disabled = false }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      style={{
        background: variant === 'primary' ? 'linear-gradient(135deg, #ff7a1a, #ff3d68)' : variant === 'outline' ? 'transparent' : 'rgba(255,138,61,0.10)',
        color: variant === 'primary' ? 'white' : variant === 'outline' ? '#dfe6f0' : '#ffab5e',
        border: variant === 'outline' ? `1px solid ${COLORS.line}` : '1px solid transparent',
        padding: '12px 18px', borderRadius: '11px', fontSize: '1rem',
        opacity: disabled ? 0.5 : 1, cursor: disabled ? 'not-allowed' : 'pointer', minHeight: '46px'
      }}
    >{children}</button>
  )
}

function Field({ label, children }) {
  return <label style={{ display: 'grid', gap: '5px', fontWeight: 650 }}>{label}{children}</label>
}

function StatusChip({ status }) {
  const s = STATUS[status] || STATUS.pending
  return <span style={{ background: s.bg, color: s.fg, fontWeight: 700, padding: '4px 12px', borderRadius: '999px', fontSize: '0.85rem' }}>{s.label}</span>
}

function Rating({ store }) {
  if (!store || store.rating === null) return <span style={{ color: COLORS.muted }}>No ratings yet</span>
  return <span title={`${store.ratingCount} community rating(s)`}><span style={{ color: '#ffc233' }}>★</span> {store.rating.toFixed(1)} <span style={{ color: COLORS.muted, fontWeight: 400 }}>({store.ratingCount})</span></span>
}

function App() {
  const [page, setPage] = useState('Home')
  const [account, setAccount] = useState(null)      // logged-in user, null = logged out
  const [authReady, setAuthReady] = useState(false)
  const [pendingPage, setPendingPage] = useState(null)
  const [productId, setProductId] = useState('')
  const [query, setQuery] = useState('')
  const [brand, setBrand] = useState('')
  const [category, setCategory] = useState('')
  const [cardIndex, setCardIndex] = useState(0)
  const [sortBy, setSortBy] = useState('price_low')
  const [inStockOnly, setInStockOnly] = useState(false)
  const [origin, setOrigin] = useState(CAMPUS_ORIGIN)
  const [locating, setLocating] = useState(false)
  const [favoriteStoreId, setFavoriteStoreId] = useState('')
  const [activeFavorite, setActiveFavorite] = useState(null)
  const [notice, setNotice] = useState('')
  const [products, setProducts] = useState([])
  const [stores, setStores] = useState([])
  const [reports, setReports] = useState([])
  const [favorites, setFavorites] = useState([])
  const [alerts, setAlerts] = useState([])
  const [seenNotificationIds, setSeenNotificationIds] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [loginMode, setLoginMode] = useState('login')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authName, setAuthName] = useState('')
  const [reportProductId, setReportProductId] = useState('')
  const [reportStoreId, setReportStoreId] = useState('')
  const [reportPrice, setReportPrice] = useState('')
  const [reportAvailability, setReportAvailability] = useState('in_stock')
  const [reportDescription, setReportDescription] = useState('')
  const [reportPhoto, setReportPhoto] = useState(null) // { dataUrl, name }
  const [submittedReport, setSubmittedReport] = useState(null)
  const [notesDraft, setNotesDraft] = useState({})
  const swipeStart = useRef(null)

  // Initial public data + session restore
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([api.getProducts(), api.getStores(), api.getReports()])
      .then(([productRows, storeRows, reportRows]) => {
        if (cancelled) return
        setProducts(productRows)
        setStores(storeRows)
        setReports(reportRows)
        setProductId((cur) => (productRows.some((p) => p.id === cur) ? cur : productRows[0]?.id ?? ''))
        setLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setLoadError(err.message)
        setLoading(false)
      })
    if (hasSession()) {
      api.me()
        .then((user) => {
          if (cancelled) return
          setAccount(mapAccount(user))
        })
        .catch(() => { if (!cancelled) setSession(null) })
        .finally(() => { if (!cancelled) setAuthReady(true) })
    } else {
      setAuthReady(true)
    }
    return () => { cancelled = true }
  }, [])

  // Load the account's favorites + alert preferences whenever login changes.
  useEffect(() => {
    if (!account) { setFavorites([]); setAlerts([]); return }
    let cancelled = false
    Promise.all([api.getFavorites(), api.getAlerts()])
      .then(([favs, prefs]) => {
        if (cancelled) return
        setFavorites(favs)
        setAlerts(prefs)
      })
      .catch(() => { /* counts as empty for the demo */ })
    return () => { cancelled = true }
  }, [account])

  // In-app alert read state is local to the browser and scoped per account.
  // Events themselves are derived from persisted reports + preferences.
  useEffect(() => {
    if (!account?.id) { setSeenNotificationIds([]); return }
    try {
      const stored = JSON.parse(window.localStorage.getItem(`snackscout-read-alerts:${account.id}`) || '[]')
      setSeenNotificationIds(Array.isArray(stored) ? stored : [])
    } catch { setSeenNotificationIds([]) }
  }, [account?.id])

  function mapAccount(user) {
    return { id: user.user_id, name: user.name, email: user.email, role: user.role, approvedStores: user.approved_stores ?? [] }
  }

  const selectedProduct = getProduct(products, productId)
  const generalFavorites = favorites.filter((f) => !f.storeId)
  const storeFavorites = favorites.filter((f) => f.storeId)
  const filteredProducts = products.filter((p) => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const haystack = `${p.name} ${p.brand}`.toLowerCase()
    return terms.every((t) => haystack.includes(t))
      && (!brand || p.brand === brand)
      && (!category || p.category === category)
  })

  // alert prefs keyed by product+store for quick lookup
  const alertFor = (productIdKey, storeIdKey, type) =>
    alerts.find((a) => a.productId === productIdKey && a.storeId === storeIdKey && a.type === type)

  const latestForProduct = useMemo(() => {
    const byStore = new Map()
    reports.filter((r) => r.productId === productId).forEach((r) => {
      const previous = byStore.get(r.storeId)
      if (!previous || new Date(r.submittedAt) > new Date(previous.submittedAt)) byStore.set(r.storeId, r)
    })
    let list = [...byStore.values()]
    if (inStockOnly) list = list.filter((r) => r.availability === 'in_stock')
    list.sort((a, b) => {
      if (sortBy === 'distance_near') return milesBetween(origin, getStore(stores, a.storeId)) - milesBetween(origin, getStore(stores, b.storeId))
      if (sortBy === 'distance_far') return milesBetween(origin, getStore(stores, b.storeId)) - milesBetween(origin, getStore(stores, a.storeId))
      if (sortBy === 'price_high') return b.price - a.price
      return a.price - b.price
    })
    return list
  }, [reports, productId, inStockOnly, sortBy, origin, stores])

  // Notification events are inferred from real report history, not from
  // arbitrary price thresholds. New reports must arrive after the user
  // opted in; first reports have no prior state to compare.
  const notifications = useMemo(() => {
    if (!account) return []
    const previousByStore = new Map()
    const results = []
    const emitted = new Set()
    for (const report of [...reports].sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt))) {
      const key = `${report.productId}:${report.storeId}`
      const previous = previousByStore.get(key)
      previousByStore.set(key, report)
      if (!previous) continue

      const eligible = alerts.filter((alert) =>
        alert.enabled
        && alert.productId === report.productId
        && (!alert.storeId || alert.storeId === report.storeId)
        && new Date(report.submittedAt) > new Date(alert.createdAt || 0)
        && favorites.some((fav) => fav.productId === alert.productId && fav.storeId === alert.storeId)
      )
      if (!eligible.length) continue
      const product = getProduct(products, report.productId)
      const store = getStore(stores, report.storeId)
      const description = `${product?.name || 'Product'} at ${storeLabel(store)}`

      function add(type, message) {
        const id = `${report.id}:${type}`
        if (emitted.has(id) || !eligible.some((alert) => alert.type === type)) return
        emitted.add(id)
        results.push({ id, productId: report.productId, message, timestamp: report.submittedAt })
      }
      if (previous.availability === 'out_of_stock' && report.availability === 'in_stock') {
        add('restock', `${description} was reported back in stock.`)
      }
      if (Number(previous.price) !== Number(report.price)) {
        add('price_change', `${description}: price changed from ${money(previous.price)} to ${money(report.price)}.`)
      }
    }
    return results.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 30)
  }, [account, reports, alerts, favorites, products, stores])

  const unreadNotifications = notifications.filter((item) => !seenNotificationIds.includes(item.id))

  const historyFor = (pid, sid) =>
    reports.filter((r) => r.productId === pid && r.storeId === sid)
      .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt))

  function go(nextPage) { setNotice(''); setPage(nextPage) }

  // Gate helper: account-only pages bounce to Log In first, then continue.
  function goAccountPage(nextPage) {
    if (account) { go(nextPage); return }
    setPendingPage(nextPage)
    setLoginMode('login')
    setNotice('')
    setPage('Log In')
  }
  function openProduct(id) { setProductId(id); setFavoriteStoreId(''); go('Product Details') }
  function openReport(id = productId, storeId = '') {
    setReportProductId(id)
    setReportStoreId(storeId || stores[0]?.id || '')
    setReportPrice('')
    setReportDescription('')
    setReportPhoto(null)
    if (!account) { goAccountPage('Report Product'); return }
    go('Report Product')
  }
  async function saveFavorite(id, storeId = null) {
    if (!account) { goAccountPage('Saved Products'); setNotice('Log in to save products.'); return }
    try {
      const fav = await api.postFavorite(id, storeId)
      setFavorites((prev) => [fav, ...prev])
      setNotice('Product saved! Visit Saved Products to manage it.')
    } catch (err) {
      setNotice(err.status === 409 ? 'Already in your saved products.' : `Could not save: ${err.message}`)
    }
  }
  async function removeFavorite(fav) {
    try {
      await api.deleteFavorite(fav.id)
      setFavorites((prev) => prev.filter((f) => f.id !== fav.id))
      setAlerts((prev) => prev.filter((a) => !(a.productId === fav.productId && a.storeId === fav.storeId)))
      setNotice('Saved product removed.')
    } catch (err) {
      setNotice(`Could not remove: ${err.message}`)
    }
  }
  async function toggleAlert(productIdKey, storeIdKey, type) {
    const existing = alertFor(productIdKey, storeIdKey, type)
    try {
      const updated = await api.putAlert({ product_id: productIdKey, store_id: storeIdKey, alert_type: type, is_enabled: !existing?.enabled })
      setAlerts((prev) => {
        const rest = prev.filter((a) => !(a.productId === productIdKey && a.storeId === storeIdKey && a.type === type))
        return [...rest, updated]
      })
    } catch (err) {
      setNotice(`Could not update alert: ${err.message}`)
    }
  }
  function markAllNotificationsRead() {
    if (!account) return
    const updated = [...new Set([...seenNotificationIds, ...notifications.map((item) => item.id)])].slice(-500)
    setSeenNotificationIds(updated)
    try { window.localStorage.setItem(`snackscout-read-alerts:${account.id}`, JSON.stringify(updated)) } catch { /* private mode */ }
  }

  async function submitAuth(event) {
    event.preventDefault()
    setSubmitting(true)
    try {
      const result = loginMode === 'login'
        ? await api.login(authEmail, authPassword)
        : await api.signup(authName, authEmail, authPassword)
      setSession(result.token)
      setAccount(mapAccount(result.user))
      setAuthEmail(''); setAuthPassword(''); setAuthName('')
      const target = pendingPage || 'Home'
      setPendingPage(null)
      setNotice(`Welcome, ${result.user.name}!`)
      setPage(target)
    } catch (err) {
      setNotice(err.message)
    } finally {
      setSubmitting(false)
    }
  }
  async function logout() {
    try { await api.logout() } catch { /* local logout still counts */ }
    setSession(null)
    setAccount(null)
    go('Home')
    setNotice('You are logged out. Browsing and comparisons stay available.')
  }
  function useMyLocation() {
    if (!navigator.geolocation) { setNotice('Geolocation is not available in this browser.'); return }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin({ lat: pos.coords.latitude, lon: pos.coords.longitude, label: 'your location' })
        setLocating(false)
      },
      () => {
        setOrigin(CAMPUS_ORIGIN)
        setNotice('Location unavailable — using the campus reference point.')
        setLocating(false)
      },
      { timeout: 8000 }
    )
  }
  async function pickPhoto(file) {
    if (!file) { setReportPhoto(null); return }
    try {
      const dataUrl = await fileToDataUrl(file)
      setReportPhoto({ dataUrl, name: file.name })
    } catch {
      setNotice('Could not read that image file.')
    }
  }
  async function submitReport(event) {
    event.preventDefault()
    const numericPrice = Number(reportPrice)
    if (!getProduct(products, reportProductId) || !getStore(stores, reportStoreId) || reportPrice.trim() === '' || !Number.isFinite(numericPrice) || numericPrice < 0) {
      setNotice('Select a product and store, and enter a valid nonnegative price.')
      return
    }
    setSubmitting(true)
    try {
      const created = await api.postReport({
        product_id: reportProductId,
        store_id: reportStoreId,
        price: numericPrice,
        availability_status: reportAvailability,
        description: reportDescription.trim() || undefined,
        photo_url: reportPhoto?.dataUrl,
      })
      setReports((prev) => [...prev, created]) // Keep historical reports unchanged.
      setSubmittedReport({ ...created, photoPreview: reportPhoto?.dataUrl })
      go('Report Confirmation')
    } catch (err) {
      setNotice(`Report could not be saved: ${err.message}`)
    } finally {
      setSubmitting(false)
    }
  }
  async function verifyReport(id, status) {
    try {
      await api.verifyReport(id, status, notesDraft[id]?.trim() || undefined)
      setReports((prev) => prev.map((r) => r.id === id ? { ...r, status } : r))
      setNotesDraft((prev) => ({ ...prev, [id]: '' }))
      setNotice(`Report marked ${STATUS[status].label.toLowerCase()}.`)
    } catch (err) {
      setNotice(`Verification failed: ${err.message}`)
    }
  }

  function nav() {
    if (page === 'Home' || page === 'Log In') return null
    if (page === 'Search Results') return <div style={ROW_STYLE}>
      <Action onClick={() => go('Home')}>Back to Home</Action>
      <Action onClick={() => go('Find Products')}>Back to Search</Action>
    </div>
    if (page === 'Product Details') return <div style={ROW_STYLE}>
      <Action onClick={() => go('Home')}>Back to Home</Action>
      <Action onClick={() => go('Search Results')}>Back to Results</Action>
    </div>
    if (page === 'Compare Stores') return <div style={ROW_STYLE}>
      <Action onClick={() => go('Home')}>Back to Home</Action>
      <Action onClick={() => go('Product Details')}>Back to Product Details</Action>
    </div>
    if (page === 'Restock Alert Settings') return <div style={ROW_STYLE}>
      <Action onClick={() => go('Home')}>Back to Home</Action>
      <Action onClick={() => go('Saved Products')}>Back to Saved Products</Action>
    </div>
    if (page === 'Review & Verify Reports') return <div style={ROW_STYLE}>
      <Action onClick={() => go('Home')}>Back to Home</Action>
      <Action onClick={() => go('Verify Reports')}>Back to Verify Reports</Action>
    </div>
    return <div style={ROW_STYLE}><Action onClick={() => go('Home')}>Back to Home</Action></div>
  }

  function favoriteCard(fav) {
    const product = getProduct(products, fav.productId)
    const store = fav.storeId ? getStore(stores, fav.storeId) : null
    const restock = alertFor(fav.productId, fav.storeId, 'restock')?.enabled
    const priceChange = alertFor(fav.productId, fav.storeId, 'price_change')?.enabled
    return <div key={fav.id} style={CARD_STYLE}>
      <h3 style={{ marginTop: 0 }}>{product?.name}</h3>
      <p>{store ? storeLabel(store) : 'Any store'}</p>
      <p>Restock alert: {restock ? 'Enabled' : 'Off'} · Price-change alert: {priceChange ? 'Enabled' : 'Off'}</p>
      <div style={ROW_STYLE}>
        <Action onClick={() => openProduct(fav.productId)}>Product Details</Action>
        <Action onClick={() => { setActiveFavorite(fav); go('Restock Alert Settings') }}>Alert Settings</Action>
        <Action variant="outline" onClick={() => removeFavorite(fav)}>Remove Favorite</Action>
      </div>
    </div>
  }

  function content() {
    switch (page) {
      case 'Home': return <>
        <p>Find snacks, compare community reports, or share an update.</p>
        <nav aria-label="Main navigation" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
          <Action onClick={() => go('Find Products')}>Find Products</Action>
          <Action onClick={() => goAccountPage('Saved Products')}>Saved Products{account && unreadNotifications.length > 0 ? ` (${unreadNotifications.length} new alerts)` : ''}</Action>
          <Action onClick={() => openReport(productId)}>Report Product</Action>
          <Action onClick={() => go('Verify Reports')}>Verify Reports</Action>
        </nav>
        {!account && <p style={{ marginTop: '18px', color: COLORS.muted }}>You can browse and compare without an account. Log in to save products, set alerts, and submit reports.</p>}
      </>

      case 'Log In': return <>
        <div style={{ ...ROW_STYLE, margin: '0 0 8px' }}>
          <Action variant={loginMode === 'login' ? 'primary' : 'soft'} onClick={() => setLoginMode('login')}>Log in</Action>
          <Action variant={loginMode === 'signup' ? 'primary' : 'soft'} onClick={() => setLoginMode('signup')}>Create account</Action>
        </div>
        <p>{loginMode === 'login' ? 'Log in to save products, set alerts, submit reports, and (for approved employees) verify community reports.' : 'Create a shopper account. Employee accounts are provisioned separately with approved store access.'}</p>
        <form style={FORM_STYLE} onSubmit={submitAuth}>
          {loginMode === 'signup' && <Field label="Name"><input style={FIELD_STYLE} type="text" required value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder="Your name" /></Field>}
          <Field label="Email"><input style={FIELD_STYLE} type="email" required value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="you@example.com" /></Field>
          <Field label="Password"><input style={FIELD_STYLE} type="password" required minLength={6} value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} placeholder="At least 6 characters" /></Field>
          <Action type="submit" variant="primary" disabled={submitting}>{submitting ? 'Working…' : loginMode === 'login' ? 'Log In' : 'Create Account'}</Action>
        </form>
      </>

      case 'Find Products': return <>
        <p>Search by product name, brand, and category.</p>
        <form style={FORM_STYLE} onSubmit={(e) => { e.preventDefault(); setCardIndex(0); go('Search Results') }}>
          <Field label="Product Name"><input style={FIELD_STYLE} type="search" placeholder="e.g. Doritos" value={query} onChange={(e) => setQuery(e.target.value)} /></Field>
          <Field label="Brand"><select style={FIELD_STYLE} value={brand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">All brands</option>
            {[...new Set(products.map((p) => p.brand))].map((b) => <option key={b}>{b}</option>)}
          </select></Field>
          <Field label="Category"><select style={FIELD_STYLE} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {[...new Set(products.map((p) => p.category))].map((c) => <option key={c}>{c}</option>)}
          </select></Field>
          <Action type="submit" variant="primary">Search Products</Action>
        </form>
      </>

      case 'Search Results': {
        if (filteredProducts.length === 0) {
          return <><p>0 matching product(s).</p><p>No matching products found. Try another name, brand, or category.</p></>
        }
        const idx = Math.min(cardIndex, filteredProducts.length - 1)
        const p = filteredProducts[idx]
        const swipe = (dx) => { if (dx < -40 && idx < filteredProducts.length - 1) setCardIndex(idx + 1); if (dx > 40 && idx > 0) setCardIndex(idx - 1) }
        return <>
          <p>{filteredProducts.length} matching product(s) — swipe or use the arrows to browse.</p>
          <div
            style={{ touchAction: 'pan-y' }}
            onTouchStart={(e) => { swipeStart.current = e.touches[0].clientX }}
            onTouchEnd={(e) => { if (swipeStart.current !== null) swipe(e.changedTouches[0].clientX - swipeStart.current); swipeStart.current = null }}
          >
            <div style={{ ...CARD_STYLE, borderLeft: `1px solid ${COLORS.line}`, textAlign: 'center' }}>
              <img src={p.image} alt={p.name} style={{ width: '220px', maxWidth: '80%', borderRadius: '12px', display: 'block', margin: '0 auto 14px', boxShadow: '0 10px 28px rgba(0,0,0,0.45)' }} />
              <h3 style={{ margin: '0 0 6px' }}>{p.name}</h3>
              <p style={{ color: COLORS.muted, margin: '0 0 4px' }}>{p.brand} · {p.flavor}</p>
              <p style={{ color: COLORS.muted, margin: '0 0 14px' }}>{p.category}</p>
              <Action variant="primary" onClick={() => openProduct(p.id)}>View Product Details</Action>
            </div>
          </div>
          <div style={{ ...ROW_STYLE, justifyContent: 'center' }}>
            <Action variant="outline" disabled={idx === 0} onClick={() => setCardIndex(idx - 1)}>‹ Previous</Action>
            <span style={{ alignSelf: 'center', color: COLORS.muted }}>Card {idx + 1} of {filteredProducts.length}</span>
            <Action variant="outline" disabled={idx === filteredProducts.length - 1} onClick={() => setCardIndex(idx + 1)}>Next ›</Action>
          </div>
        </>
      }

      case 'Product Details': return selectedProduct ? <>
        <div style={{ ...CARD_STYLE, display: 'flex', gap: '20px', flexWrap: 'wrap', alignItems: 'center' }}>
          <img src={selectedProduct.image} alt={selectedProduct.name} style={{ width: '140px', borderRadius: '12px' }} />
          <div>
            <h3 style={{ marginTop: 0 }}>{selectedProduct.name}</h3>
            <p><strong>Brand:</strong> {selectedProduct.brand}</p>
            <p><strong>Flavor:</strong> {selectedProduct.flavor}</p>
            <p><strong>Category:</strong> {selectedProduct.category}</p>
          </div>
        </div>
        <div style={ROW_STYLE}>
          <Action variant="primary" onClick={() => go('Compare Stores')}>Compare Stores</Action>
          <Action onClick={() => openReport(selectedProduct.id)}>Report Product</Action>
        </div>
        <h3>Save this product</h3>
        <div style={FORM_STYLE}>
          <Field label="Save for any store or one specific location"><select style={FIELD_STYLE} value={favoriteStoreId} onChange={(e) => setFavoriteStoreId(e.target.value)}>
            <option value="">Any store</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{storeLabel(s)}</option>)}
          </select></Field>
          <Action onClick={() => saveFavorite(selectedProduct.id, favoriteStoreId || null)}>Save Favorite</Action>
        </div>
      </> : <p>Pick a product from the search results first.</p>

      case 'Compare Stores': return selectedProduct ? <>
        <p>Comparing community-reported prices for <strong>{selectedProduct.name}</strong>.</p>
        <div style={{ ...FORM_STYLE, maxWidth: '650px' }}>
          <Field label="Sort stores"><select style={FIELD_STYLE} value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="price_low">Price: cheapest first</option>
            <option value="price_high">Price: highest first</option>
            <option value="distance_near">Distance: nearest first</option>
            <option value="distance_far">Distance: farthest first</option>
          </select></Field>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 650 }}>
            <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} /> Show in-stock reports only
          </label>
          {sortBy.startsWith('distance') && <div style={ROW_STYLE}>
            <Action variant="outline" onClick={useMyLocation} disabled={locating}>{locating ? 'Locating…' : 'Use my location'}</Action>
            <span style={{ color: COLORS.muted }}>Distances from {origin.label}</span>
          </div>}
        </div>
        {latestForProduct.length === 0 ? <p>No {inStockOnly ? 'in-stock ' : ''}store reports yet. Submit the first one!</p> :
          <div style={{ marginTop: '24px' }}>
            {latestForProduct.map((r) => {
              const store = getStore(stores, r.storeId)
              const history = historyFor(productId, r.storeId).slice(1)
              return <div key={`${r.id}`} style={CARD_STYLE}>
                <h3 style={{ marginTop: 0 }}>{storeLabel(store)} — {money(r.price)}</h3>
                <p><Rating store={store} /></p>
                <p><strong>Reported availability:</strong> {availabilityLabel(r.availability)} · <StatusChip status={r.status} /></p>
                <p><strong>Last reported:</strong> {displayDate(r.submittedAt)}{r.reporterName ? ` by ${r.reporterName}` : ''}</p>
                <p><strong>Address:</strong> {store.address} · <strong>Hours:</strong> {store.hours}</p>
                <p><strong>Distance:</strong> {milesBetween(origin, store).toFixed(1)} miles from {origin.label}</p>
                {r.photoUrl && <img src={r.photoUrl} alt="Reported product" style={{ maxWidth: '180px', borderRadius: '10px', display: 'block', marginTop: '8px' }} />}
                {history.length > 0 && <details style={{ marginTop: '6px' }}>
                  <summary style={{ cursor: 'pointer', color: COLORS.muted }}>Report history ({history.length} earlier)</summary>
                  {history.map((h) => <p key={h.id} style={{ margin: '6px 0 0', color: COLORS.muted, fontSize: '0.9rem' }}>
                    {money(h.price)} · {availabilityLabel(h.availability)} · {displayDate(h.submittedAt)} · <StatusChip status={h.status} />
                  </p>)}
                </details>}
                <div style={ROW_STYLE}>
                  <Action onClick={() => saveFavorite(productId, store.id)}>Save at this Store</Action>
                  <Action onClick={() => openReport(productId, store.id)}>Submit Updated Report</Action>
                </div>
              </div>
            })}
          </div>}
        <Action onClick={() => openReport(productId)}>Report Another Store</Action>
      </> : <p>Pick a product first — search from Find Products.</p>

      case 'Saved Products': return account ? <>
        <p>Your saved products — general favorites and products saved at specific stores.</p>
        <h3>In-app notifications {unreadNotifications.length > 0 ? `(${unreadNotifications.length} new)` : ''}</h3>
        <p style={{ color: COLORS.muted }}>When a new community report indicates a restock or price change after you enable an alert, the update appears here. Email, text, and push notifications are not enabled.</p>
        {notifications.length === 0 ? <p style={{ color: COLORS.muted }}>No matching changes have been reported since your alerts were enabled.</p> : <>
          {unreadNotifications.length > 0 && <Action onClick={markAllNotificationsRead}>Mark all as read</Action>}
          <div style={{ marginTop: '16px' }}>
            {notifications.map((item) => <div key={item.id} style={{ ...CARD_STYLE, borderLeftColor: seenNotificationIds.includes(item.id) ? COLORS.line : '#ffc233' }}>
              <p style={{ marginTop: 0 }}><strong>{seenNotificationIds.includes(item.id) ? 'Read update' : 'New update'}</strong> · {displayDate(item.timestamp)}</p>
              <p>{item.message}</p>
              <Action variant="outline" onClick={() => { setProductId(item.productId); go('Compare Stores') }}>See store comparisons</Action>
            </div>)}
          </div>
        </>}
        <h3>General favorites</h3>
        {generalFavorites.length === 0 ? <p style={{ color: COLORS.muted }}>No general favorites yet.</p> : generalFavorites.map(favoriteCard)}
        <h3>Saved at specific stores</h3>
        {storeFavorites.length === 0 ? <p style={{ color: COLORS.muted }}>No store-specific favorites yet — use “Save at this Store” while comparing.</p> : storeFavorites.map(favoriteCard)}
      </> : <p>Log in to view saved products.</p>

      case 'Restock Alert Settings': return activeFavorite ? <>
        <p>Choose alerts for <strong>{getProduct(products, activeFavorite.productId)?.name}</strong> — {activeFavorite.storeId ? storeLabel(getStore(stores, activeFavorite.storeId)) : 'Any store'}.</p>
        <div style={CARD_STYLE}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 650 }}>
            <input type="checkbox" checked={!!alertFor(activeFavorite.productId, activeFavorite.storeId, 'restock')?.enabled} onChange={() => toggleAlert(activeFavorite.productId, activeFavorite.storeId, 'restock')} /> Enable restock alerts
          </label>
          <div style={{ height: '14px' }} />
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 650 }}>
            <input type="checkbox" checked={!!alertFor(activeFavorite.productId, activeFavorite.storeId, 'price_change')?.enabled} onChange={() => toggleAlert(activeFavorite.productId, activeFavorite.storeId, 'price_change')} /> Enable price-change alerts
          </label>
        </div>
        <p>Preferences save to your account. Matching updates appear in the in-app notifications section of Saved Products after a new community report. Email, text, and push delivery are not implemented.</p>
      </> : <p>Choose a saved product first to manage its alerts.</p>

      case 'Report Product': return account ? <>
        <p>Submit a price, stock update, or correction. Corrections are new reports — earlier submissions are always preserved.</p>
        <form style={FORM_STYLE} onSubmit={submitReport}>
          <Field label="Product"><select style={FIELD_STYLE} value={reportProductId} onChange={(e) => setReportProductId(e.target.value)} required>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></Field>
          <Field label="Store / branch"><select style={FIELD_STYLE} value={reportStoreId} onChange={(e) => setReportStoreId(e.target.value)} required>
            {stores.map((s) => <option key={s.id} value={s.id}>{storeLabel(s)}</option>)}
          </select></Field>
          <Field label="Reported price ($)"><input style={FIELD_STYLE} type="number" min="0" step="0.01" required placeholder="e.g. 2.99" value={reportPrice} onChange={(e) => setReportPrice(e.target.value)} /></Field>
          <Field label="Reported availability"><select style={FIELD_STYLE} value={reportAvailability} onChange={(e) => setReportAvailability(e.target.value)}>
            <option value="in_stock">In stock</option><option value="out_of_stock">Out of stock</option>
          </select></Field>
          <Field label="Description (optional)"><textarea style={FIELD_STYLE} rows={3} value={reportDescription} onChange={(e) => setReportDescription(e.target.value)} placeholder="Where you saw the product or price tag" /></Field>
          <Field label="Product or price-tag photo (optional)"><input style={FIELD_STYLE} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => pickPhoto(e.target.files?.[0])} /></Field>
          {reportPhoto && <>
            <img src={reportPhoto.dataUrl} alt="Selected report" style={{ maxWidth: '200px', borderRadius: '10px' }} />
            <p style={{ color: COLORS.muted, margin: 0 }}>Attached: {reportPhoto.name}</p>
          </>}
          <Action type="submit" variant="primary" disabled={submitting}>{submitting ? 'Submitting…' : 'Submit Community Report'}</Action>
        </form>
      </> : <p>Log in to submit a community report.</p>

      case 'Report Confirmation': return submittedReport ? <>
        <div style={CARD_STYLE}>
          <h3>Report received</h3>
          <p><strong>Status:</strong> <StatusChip status={submittedReport.status} /> — awaiting employee review</p>
          <p><strong>Product:</strong> {getProduct(products, submittedReport.productId)?.name}</p>
          <p><strong>Store:</strong> {storeLabel(getStore(stores, submittedReport.storeId))}</p>
          <p><strong>Price:</strong> {money(submittedReport.price)}</p>
          <p><strong>Availability:</strong> {availabilityLabel(submittedReport.availability)}</p>
          <p><strong>Submitted:</strong> {displayDate(submittedReport.submittedAt)}</p>
          {submittedReport.photoPreview && <img src={submittedReport.photoPreview} alt="Submitted report" style={{ maxWidth: '200px', borderRadius: '10px' }} />}
        </div>
        <div style={ROW_STYLE}>
          <Action onClick={() => { setProductId(submittedReport.productId); go('Compare Stores') }}>Compare Stores</Action>
          <Action onClick={() => openReport(submittedReport.productId)}>Submit Another Report</Action>
        </div>
      </> : <p>No new report has been submitted in this session.</p>

      case 'Verify Reports': return <>
        <p>The Employee Dashboard lets approved store employees review and verify community-submitted reports for their store locations.</p>
        {!account ? <>
          <p><strong>Employee authentication required.</strong> Log in with an approved employee account to continue.</p>
          <Action variant="primary" onClick={() => { setPendingPage('Verify Reports'); setLoginMode('login'); go('Log In') }}>Log In</Action>
        </> : account.role === 'employee' ? <>
          <p><strong>Employee:</strong> {account.name}</p>
          <p><strong>Approved locations:</strong> {account.approvedStores.map((id) => storeLabel(getStore(stores, id))).join(', ') || 'None'}</p>
          {account.approvedStores.length > 0
            ? <Action variant="primary" onClick={() => go('Review & Verify Reports')}>Review & Verify Reports</Action>
            : <p>Your account has no approved store associations yet.</p>}
        </> : <div style={CARD_STYLE}>
          <p><strong>Employee access only.</strong> Your account ({account.name}) is a shopper account. The Employee Dashboard requires an approved store-employee login.</p>
        </div>}
      </>

      case 'Review & Verify Reports': {
        if (!account || account.role !== 'employee') return <p>Employee access required. Log in through Verify Reports.</p>
        const mine = reports.filter((r) => account.approvedStores.includes(r.storeId))
        return <>
          <p>Reports for your approved locations — newest first. Every report keeps its own submission timestamp so corrections stay visible alongside originals.</p>
          {mine.length === 0 ? <p>No reports for your approved locations.</p> :
            mine.map((r) => <div key={r.id} style={CARD_STYLE}>
              <h3 style={{ marginTop: 0 }}>{getProduct(products, r.productId)?.name} — {storeLabel(getStore(stores, r.storeId))}</h3>
              <p>{money(r.price)} · {availabilityLabel(r.availability)} · <StatusChip status={r.status} /></p>
              <p><strong>Reporter:</strong> {r.reporterName ?? 'Unknown'} · <strong>Submitted:</strong> {displayDate(r.submittedAt)}</p>
              {r.description && <p><strong>Notes:</strong> {r.description}</p>}
              {r.photoUrl && <img src={r.photoUrl} alt="Submitted with report" style={{ maxWidth: '180px', borderRadius: '10px', display: 'block', marginBottom: '10px' }} />}
              <Field label="Verification notes (optional)"><input style={FIELD_STYLE} type="text" value={notesDraft[r.id] || ''} onChange={(e) => setNotesDraft((prev) => ({ ...prev, [r.id]: e.target.value }))} placeholder="e.g. Confirmed on shelf" /></Field>
              <div style={ROW_STYLE}>
                {r.status !== 'verified' && <Action variant="primary" onClick={() => verifyReport(r.id, 'verified')}>Verify</Action>}
                {r.status !== 'unverified' && <Action onClick={() => verifyReport(r.id, 'unverified')}>Mark Unverified</Action>}
                {r.status !== 'pending' && <Action variant="outline" onClick={() => verifyReport(r.id, 'pending')}>Reset to Pending</Action>}
              </div>
            </div>)}
        </>
      }

      default: return <p>This screen is being prepared.</p>
    }
  }

  return <main>
    <header>
      <div className="header-copy">
        <h1>SnackScout</h1>
        <p>Find snacks and drinks, compare community prices, and save your favorites.</p>
        {authReady && <div style={{ marginTop: '18px', display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
          {account ? <>
            <span style={{ fontWeight: 650 }}>{account.name} <span style={{ color: COLORS.muted, fontWeight: 400 }}>({account.role})</span></span>
            <Action variant="outline" onClick={logout}>Log Out</Action>
          </> : <Action variant="primary" onClick={() => { setPendingPage(null); setLoginMode('login'); go('Log In') }}>Log In / Sign Up</Action>}
        </div>}
      </div>
      <svg className="header-logo" viewBox="0 0 120 120" role="img" aria-label="SnackScout logo — cookie with a bite taken out">
        <defs>
          <linearGradient id="cookieGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f9d68a" />
            <stop offset="1" stopColor="#e8a94e" />
          </linearGradient>
          <mask id="cookieBites">
            <rect width="120" height="120" fill="white" />
            <circle cx="102" cy="34" r="17" fill="black" />
            <circle cx="110" cy="62" r="14" fill="black" />
            <circle cx="100" cy="88" r="11" fill="black" />
          </mask>
        </defs>
        <g mask="url(#cookieBites)">
          <circle cx="58" cy="60" r="46" fill="url(#cookieGrad)" />
          <circle cx="42" cy="40" r="6.5" fill="#5e3a1c" />
          <circle cx="70" cy="46" r="5.5" fill="#5e3a1c" />
          <circle cx="34" cy="66" r="5" fill="#6b4226" />
          <circle cx="58" cy="72" r="6" fill="#5e3a1c" />
          <circle cx="44" cy="92" r="5" fill="#6b4226" />
          <circle cx="76" cy="86" r="4.5" fill="#5e3a1c" />
          <circle cx="80" cy="60" r="4" fill="#6b4226" />
        </g>
        <circle cx="106" cy="18" r="4" fill="#f9d68a" />
        <circle cx="114" cy="46" r="3" fill="#e8a94e" />
      </svg>
    </header>
    <section>
      <p style={{ fontSize: '0.82rem', color: COLORS.muted, margin: '0 0 18px' }}>
        LIVE DATA — products, stores, ratings and reports load from the SnackScout API (Supabase). Favorites, alerts and report submission require login; employee verification is restricted to approved stores.
      </p>
      <h2>{page}</h2>
      {page !== 'Home' && <div role="navigation" aria-label="Quick navigation to major sections" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', margin: '14px 0 20px', paddingBottom: '14px', borderBottom: `1px solid ${COLORS.line}` }}>
        <span style={{ color: COLORS.muted, fontSize: '0.9rem', marginRight: '4px' }}>Go to:</span>
        <Action variant="outline" onClick={() => go('Home')}>Home</Action>
        <Action variant="outline" onClick={() => go('Find Products')}>Find Products</Action>
        <Action variant="outline" onClick={() => goAccountPage('Saved Products')}>Saved Products</Action>
        <Action variant="outline" onClick={() => openReport(productId)}>Report Product</Action>
        <Action variant="outline" onClick={() => go('Verify Reports')}>Verify Reports</Action>
      </div>}
      {nav()}
      {notice && <p role="status" style={{ padding: '12px', background: COLORS.accentSoft, borderRadius: '9px', color: COLORS.accent }}>{notice}</p>}
      {loading ? <p>Loading SnackScout data…</p>
        : loadError ? <div style={CARD_STYLE}>
          <p><strong>Could not reach the SnackScout API.</strong> {loadError}</p>
          <p>Start the API (<code>cd api &amp;&amp; npm run dev</code>) and reload this page.</p>
        </div>
        : content()}
    </section>
  </main>
}

export default App
