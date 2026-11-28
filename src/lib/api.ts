/**
 * Thin client for the OzempicAI API (server/). In production the web service
 * proxies /api on the same origin; in dev Vite proxies it to the local API.
 * VITE_API_URL is only needed when the API lives on another origin.
 */
import { createSseParser } from './sse'

const BASE = (import.meta.env?.VITE_API_URL ?? '').replace(/\/+$/, '')
const SESSION_KEY = 'ozempicai.session'

export interface SessionUser {
  id: string
  email: string
  user_metadata: { name?: string }
}

export interface Session {
  access_token: string
  user: SessionUser
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

// ─── Stored session ─────────────────────────────────────────────────────────

type SessionListener = (session: Session | null) => void
const listeners = new Set<SessionListener>()
let memorySession: Session | null = null
let storageUnavailable = false
let observedToken = loadSession()?.access_token ?? null
let switchingAccounts = false

function reloadAccountView() {
  if (switchingAccounts) return
  switchingAccounts = true
  for (const listener of listeners) listener(null)
  if (typeof window !== 'undefined') window.location.reload()
}

// A different tab can replace shared storage while this tab still displays
// the previous user's forms and cached health data. Reload the entire account
// view, and refuse work in the old document until that reload completes.
function checkSessionChange(): void {
  if (!switchingAccounts && (loadSession()?.access_token ?? null) !== observedToken) {
    reloadAccountView()
  }
  if (switchingAccounts) throw new ApiError('Your account changed in another tab. Reload to continue.', 409)
}

if (typeof window !== 'undefined') {
  const synchronize = () => { try { checkSessionChange() } catch { /* Reload already requested. */ } }
  window.addEventListener('storage', (event) => {
    if (event.key === SESSION_KEY || event.key === null) {
      // We cannot inspect shared storage in fallback mode, but another tab's
      // session event still invalidates the old account view.
      if (storageUnavailable) reloadAccountView()
      else synchronize()
    }
  })
  window.addEventListener('focus', synchronize)
}

export function loadSession(): Session | null {
  if (storageUnavailable) return memorySession
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    const parsed = raw ? JSON.parse(raw) as Session : null
    memorySession = parsed?.access_token && parsed.user?.id ? parsed : null
    return memorySession
  } catch {
    storageUnavailable = true
    return memorySession
  }
}

export function storeSession(session: Session | null) {
  // Always keep the credential used by requests aligned with the session
  // announced to React, including when storage writes or reads fail.
  memorySession = session
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    else localStorage.removeItem(SESSION_KEY)
    storageUnavailable = false
  } catch {
    // Do not reread a stale persisted token after a failed write/sign-out.
    storageUnavailable = true
  }
  observedToken = session?.access_token ?? null
  for (const listener of listeners) listener(session)
}

export function onSessionChange(listener: SessionListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// ─── Requests ───────────────────────────────────────────────────────────────

type QueryValue = string | number | boolean | null | undefined

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  query?: Record<string, QueryValue>
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  const qs = params.toString()
  return `${BASE}/api${path}${qs ? `?${qs}` : ''}`
}

async function send(url: string, init: { method: string; body?: unknown; accept?: string }): Promise<Response> {
  checkSessionChange()
  const session = loadSession()
  const headers: Record<string, string> = {}
  if (init.body !== undefined) headers['Content-Type'] = 'application/json'
  if (init.accept) headers.Accept = init.accept
  if (session) headers.Authorization = `Bearer ${session.access_token}`

  let response: Response
  try {
    response = await fetch(url, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0)
  }

  // Don't return another account's data to an old request/cache after switching.
  if (response.status !== 401 && session?.access_token !== loadSession()?.access_token) {
    checkSessionChange()
    throw new ApiError('Your account changed. Please try again.', 409)
  }

  if (response.status === 401 && session && loadSession()?.access_token === session.access_token) {
    // The stored token was revoked or expired: drop it so the app shows login.
    storeSession(null)
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`
    try {
      const data = (await response.json()) as { error?: string }
      if (data?.error) message = data.error
    } catch {
      // Non-JSON error body (e.g. a proxy error page).
    }
    throw new ApiError(message, response.status)
  }
  return response
}

export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = loadSession()?.access_token
  const { method = 'GET', body, query } = options
  const response = await send(buildUrl(path, query), { method, body })
  if (response.status === 204) return undefined as T
  const data = (await response.json()) as T
  if (token !== loadSession()?.access_token) throw new ApiError('Your account changed. Please try again.', 409)
  return data
}

/** GET a binary resource (a progress photo) with the same session handling as api(). */
export async function apiBlob(path: string): Promise<Blob> {
  const token = loadSession()?.access_token
  const response = await send(buildUrl(path), { method: 'GET' })
  const blob = await response.blob()
  if (token !== loadSession()?.access_token) throw new ApiError('Your account changed. Please try again.', 409)
  return blob
}

/**
 * POST `body` and read the reply as server-sent events, calling `onEvent`
 * with each event name and its parsed JSON data as it arrives. Resolves when
 * the stream ends. Errors before the stream starts throw ApiError exactly as
 * api() does (including signing out on 401).
 */
export async function apiStream(
  path: string,
  body: unknown,
  onEvent: (event: string, data: unknown) => void,
): Promise<void> {
  const token = loadSession()?.access_token
  const response = await send(buildUrl(path), { method: 'POST', body, accept: 'text/event-stream' })
  if (!response.body) throw new ApiError('Streaming is not supported in this browser.', 0)

  const parser = createSseParser(({ event, data }) => {
    let parsed: unknown = null
    try {
      parsed = JSON.parse(data)
    } catch {
      parsed = data
    }
    onEvent(event, parsed)
  })
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  try {
    while (true) {
      const { done, value } = await reader.read()
      checkSessionChange()
      if (token !== loadSession()?.access_token) throw new ApiError('Your account changed. Please try again.', 409)
      if (done) break
      parser.push(decoder.decode(value, { stream: true }))
    }
    parser.push(decoder.decode())
    parser.end()
  } catch {
    throw new ApiError('The connection dropped before the reply finished.', 0)
  } finally {
    reader.releaseLock()
  }
}
