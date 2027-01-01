// The only place that makes HTTP calls. Shapes follow docs/api-contract.md.
const TIMEOUT_MS = 10_000

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }

  /** True when the server gave no usable answer (down, timeout, 5xx). */
  get unreachable() {
    return this.status === 0 || this.status >= 500
  }
}

let authListener = () => {}
/** AuthContext subscribes to 'lost' (session over) and 'changed' (access changed). */
export function onAuthEvent(fn) {
  authListener = fn
  return () => { authListener = () => {} }
}

async function send(method, path, body) {
  let res
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new ApiError(0, 'NETWORK', "The server didn't answer.")
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.code, data?.error?.message || `Request failed (${res.status}).`)
  }
  if (data === null) throw new ApiError(502, 'BAD_RESPONSE', 'The server sent an unreadable answer.')
  return data
}

const needsRefresh = (e) => e.status === 401 && (e.code === 'AUTH_REQUIRED' || e.code === 'TOKEN_INVALID')

let refreshing = null
function refreshSession() {
  refreshing ??= send('POST', '/api/auth/refresh').finally(() => { refreshing = null })
  return refreshing
}

export async function request(method, path, body) {
  try {
    try {
      return await send(method, path, body)
    } catch (e) {
      if (!needsRefresh(e) || path === '/api/auth/refresh') throw e
      try {
        await refreshSession()
      } catch (refreshError) {
        // A refused refresh means signed out; a dead server does not.
        throw refreshError.unreachable ? refreshError : e
      }
      return await send(method, path, body)
    }
  } catch (e) {
    if (needsRefresh(e)) authListener('lost')
    if (['ACCESS_PENDING', 'ACCESS_REJECTED', 'BANK_SUSPENDED'].includes(e.code)) authListener('changed')
    throw e
  }
}

const id = encodeURIComponent

export const getBanks = () => request('GET', '/api/banks')

export const login = ({ email, password, remember, portal }) =>
  request('POST', '/api/auth/login', { email, password, remember, portal })
export const signup = ({ bankId, fullName, jobTitle, email, password }) =>
  request('POST', '/api/auth/signup', { bankId, fullName, jobTitle: jobTitle || undefined, email, password })
export const logout = () => request('POST', '/api/auth/logout')
export const me = () => request('GET', '/api/auth/me')

export const listBanks = () => request('GET', '/api/admin/banks')
export const approveBank = (bankId) => request('POST', `/api/admin/banks/${id(bankId)}/approve`)
export const suspendBank = (bankId) => request('POST', `/api/admin/banks/${id(bankId)}/suspend`)
export const approveOfficer = (userId) => request('POST', `/api/admin/officers/${id(userId)}/approve`)
export const rejectOfficer = (userId) => request('POST', `/api/admin/officers/${id(userId)}/reject`)

export const bankDocuments = () => request('GET', '/api/bank/documents')
export const bankDocument = (documentId) => request('GET', `/api/bank/documents/${id(documentId)}`)

// Drops empty values, so { flag: '' } is not sent.
const query = (params = {}) => {
  const search = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString()
  return search ? `?${search}` : ''
}

export const bankCases = (params) => request('GET', `/api/bank/cases${query(params)}`)
export const bankCase = (caseId) => request('GET', `/api/bank/cases/${id(caseId)}`)
export const reviewDecision = (caseId, stepId, body) => request('PUT', `/api/bank/cases/${id(caseId)}/steps/${id(stepId)}/review`, body)
export const bankCorrections = () => request('GET', '/api/bank/corrections')
export const bankReviewSummary = () => request('GET', '/api/bank/reviews/summary')
export const adminReviewSummary = () => request('GET', '/api/admin/reviews/summary')
export const runMlDemo = () => request('POST', '/api/admin/ml-demo/run')
export const adminShadowModel = () => request('GET', '/api/admin/shadow-model')
export const bankFreezes = (params) => request('GET', `/api/bank/freezes${query(params)}`)
export const bankNotices = () => request('GET', '/api/bank/notices')
export const createNotice = ({ title, body }) => request('POST', '/api/bank/notices', { title, body })
export const replaceNotice = (noticeId, { title, body }) => request('PUT', `/api/bank/notices/${id(noticeId)}`, { title, body })
export const deleteNotice = (noticeId) => request('DELETE', `/api/bank/notices/${id(noticeId)}`)

export const adminActivity = (params) => request('GET', `/api/admin/activity${query(params)}`)
export const adminRuns = () => request('GET', '/api/admin/runs')
export const adminCosts = (params) => request('GET', `/api/admin/costs${query(params)}`)
export const adminSettings = () => request('GET', '/api/admin/settings')
export const testCity = () => request('POST', '/api/admin/settings/test-city')
