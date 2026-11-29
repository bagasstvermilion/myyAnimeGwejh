import { getCatalog, getDetail, getEpisode, getMirror, WatchError } from './otakudesu.js'
import { createRateLimiter, visitorKey } from './rateLimit.js'

// The "Nonton" API: GET /api/watch?op=catalog | detail | episode | mirror.
// Open to everyone, no login needed.

const MINUTE = 60
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// `param` is the only other parameter an operation takes. `cache` (seconds) is
// how long Vercel's CDN may answer by itself: up to `fresh` as is, then up to
// `stale` more while it fetches a new copy in the background. Without it
// nothing is kept: a mirror's player URL can expire.
const OPERATIONS = {
  catalog: { run: () => getCatalog(), cache: { fresh: HOUR, stale: DAY } },
  detail: { run: getDetail, param: 'slug', cache: { fresh: 5 * MINUTE, stale: 10 * MINUTE } },
  episode: { run: getEpisode, param: 'slug', cache: { fresh: 5 * MINUTE, stale: 10 * MINUTE } },
  mirror: { run: getMirror, param: 'content' },
}

// opening an episode takes about 5 requests, so this leaves room for several
// people behind one address (campus wifi, mobile carriers). Answers from the
// CDN never get here and don't count.
const takeRequest = createRateLimiter({ capacity: 60, refillPerSecond: 1 })

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
}

function failure(status, code, message, headers) {
  return Response.json({ error: message, code }, { status, headers: { ...HEADERS, ...headers } })
}

function success(data, cache) {
  const headers = { ...HEADERS }
  if (cache) {
    // max-age=0: only the CDN keeps it, browsers always ask
    headers['Cache-Control'] =
      `public, max-age=0, s-maxage=${cache.fresh}, stale-while-revalidate=${cache.stale}`
  }
  return Response.json({ data }, { headers })
}

// the CDN keeps one copy per full URL, so an extra or repeated parameter would
// be a way around it
function hasOnly(params, names) {
  const keys = [...params.keys()]
  return keys.length === names.length && names.every((name) => keys.includes(name))
}

export async function handleWatch(request) {
  const wait = takeRequest(visitorKey(request))
  if (wait) return failure(429, 'rate_limited', 'Too many requests', { 'Retry-After': String(wait) })

  const params = new URL(request.url, 'http://localhost').searchParams
  const op = params.get('op') ?? ''
  if (!Object.hasOwn(OPERATIONS, op)) return failure(400, 'bad_request', 'Unknown op')

  const { run, param, cache } = OPERATIONS[op]
  if (!hasOnly(params, param ? ['op', param] : ['op'])) {
    return failure(400, 'bad_request', 'Unexpected parameters')
  }

  try {
    return success(await run(params.get(param)), cache)
  } catch (error) {
    if (error instanceof WatchError) return failure(error.status, error.code, error.message)
    console.error('[watch]', error)
    return failure(500, 'internal', 'Internal error')
  }
}
