const TOKEN_KEY = 'reloop_token'

export function getToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(t) {
  if (t) localStorage.setItem(TOKEN_KEY, t)
  else localStorage.removeItem(TOKEN_KEY)
}

async function req(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) headers['Authorization'] = `Bearer ${token}`
  const res = await fetch(`/api/v1${path}`, { ...opts, headers })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.message || data.code || `HTTP ${res.status}`)
    err.status = res.status
    err.code = data.code
    err.fields = data.fields
    throw err
  }
  return data
}

export const fmtMoney = (cents) =>
  cents == null
    ? '—'
    : `¥${(Number(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`

export const api = {
  // auth
  me: () => req('/auth/me'),
  register: (phone, password, name) =>
    req('/auth/register', { method: 'POST', body: JSON.stringify({ phone, password, name }) }),
  login: (phone, password) =>
    req('/auth/login', { method: 'POST', body: JSON.stringify({ phone, password }) }),
  categories: () => req('/categories'),

  // customer
  myRequests: () => req('/requests'),
  createRequest: (body) => req('/requests', { method: 'POST', body: JSON.stringify(body) }),
  getRequest: (id) => req(`/requests/${id}`),
  cancelRequest: (id, reason) =>
    req(`/requests/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),

  // rider
  riderJobs: () => req('/rider/jobs'),
  accept: (id) => req(`/requests/${id}/accept`, { method: 'POST' }),
  decline: (id, reason) =>
    req(`/requests/${id}/decline`, { method: 'POST', body: JSON.stringify({ reason }) }),
  pickup: (id, weightKg, photoUrl) =>
    req(`/requests/${id}/pickup`, { method: 'POST', body: JSON.stringify({ weightKg, photoUrl }) }),
  arrive: (id) => req(`/requests/${id}/arrive`, { method: 'POST' }),

  // centre
  incoming: () => req('/centre/incoming'),
  settlementQueue: () => req('/centre/settlement-queue'),
  receive: (requestId) =>
    req('/centre/receipts', { method: 'POST', body: JSON.stringify({ requestId }) }),
  settle: (requestId, finalAmount) =>
    req('/settlements', { method: 'POST', body: JSON.stringify({ requestId, finalAmount }) }),
  approve: (id) => req(`/requests/${id}/approve`, { method: 'POST' }),
  requestReturn: (id, reason) =>
    req(`/requests/${id}/request-return`, { method: 'POST', body: JSON.stringify({ reason }) }),
  centreReturns: () => req('/centre/returns'),
  centreCompleteReturn: (id) => req(`/centre/returns/${id}/complete`, { method: 'POST' }),

  // admin
  adminUsers: () => req('/admin/users'),
  adminUpdateUser: (id, status) =>
    req(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  adminCategories: () => req('/admin/categories'),
  adminCreateCategory: (name, unit_price, hazardous) =>
    req('/admin/categories', { method: 'POST', body: JSON.stringify({ name, unit_price, hazardous }) }),
  adminUpdateCategory: (id, unit_price) =>
    req(`/admin/categories/${id}`, { method: 'PATCH', body: JSON.stringify({ unit_price }) }),
  adminAudit: () => req('/admin/audit'),
}