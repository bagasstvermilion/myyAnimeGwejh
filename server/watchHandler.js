import { createHash } from 'node:crypto'
import { getCatalog, getDetail, getEpisode, getMirror, WatchError } from './otakudesu.js'

// The "Nonton" API: GET /api/watch?op=catalog | detail | episode | mirror.
// Every request must carry the Supabase login of an admin. Hiding the tab is
// only cosmetic — this check is what keeps it private.

const REQUIRED_ROLE = 'admin'

const OPERATIONS = {
  catalog: () => getCatalog(),
  detail: (params) => getDetail(params.get('slug')),
  episode: (params) => getEpisode(params.get('slug')),
  mirror: (params) => getMirror(params.get('content')),
}

// private: answers depend on who's asking, so no CDN or shared cache may keep
// one and hand it to somebody else
const HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
}

function failure(status, code, message) {
  return Response.json({ error: message, code }, { status, headers: HEADERS })
}

// a player page triggers several calls in a row; re-asking Supabase for each
// would double their time. Short, so a role or ban change applies quickly.
const ROLE_TTL_MS = 60 * 1000
const MAX_ROLES = 500

export function createWatchHandler({ supabaseUrl, supabaseAnonKey }) {
  const roles = new Map()

  // the caller's role, or null when the token isn't a valid login. Asking
  // Supabase (rather than decoding the token here) also covers signed-out
  // sessions, bans, and roles changed since the token was issued.
  async function roleOf(token) {
    const key = createHash('sha256').update(token).digest('hex')
    const known = roles.get(key)
    if (known && known.expiresAt > Date.now()) return known.role

    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    })
    if (res.status >= 500) throw new Error(`Supabase auth answered ${res.status}`)
    const user = res.ok ? await res.json() : null
    // app_metadata only: user_metadata can be edited by the user themselves
    const role = user?.id ? (user.app_metadata?.role ?? 'user') : null

    if (roles.size >= MAX_ROLES) roles.clear()
    roles.set(key, { role, expiresAt: Date.now() + ROLE_TTL_MS })
    return role
  }

  return async function handle(request) {
    if (!supabaseUrl || !supabaseAnonKey) {
      return failure(500, 'not_configured', 'Server is not configured')
    }

    const token = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
    if (!token) return failure(401, 'unauthenticated', 'Login required')

    let role
    try {
      role = await roleOf(token)
    } catch {
      return failure(503, 'auth_unavailable', 'Could not verify login')
    }
    if (!role) return failure(401, 'unauthenticated', 'Login required')
    if (role !== REQUIRED_ROLE) return failure(403, 'forbidden', 'Admins only')

    const params = new URL(request.url, 'http://localhost').searchParams
    const op = params.get('op') ?? ''
    if (!Object.hasOwn(OPERATIONS, op)) return failure(400, 'bad_request', 'Unknown op')

    try {
      return Response.json({ data: await OPERATIONS[op](params) }, { headers: HEADERS })
    } catch (error) {
      if (error instanceof WatchError) return failure(error.status, error.code, error.message)
      console.error('[watch]', error)
      return failure(500, 'internal', 'Internal error')
    }
  }
}
