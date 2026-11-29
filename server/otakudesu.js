import { load } from 'cheerio'

// Reads Otakudesu's pages into the few fields the "Nonton" tab needs. Runs on
// the server only (see watchHandler.js). Selectors and the mirror exchange
// come from otakudesu-be, (c) 2025 Rizky Haksono, MIT — see
// LICENSE-otakudesu-be.

const BASE_URL = (process.env.OTAKUDESU_BASE_URL || 'https://otakudesu.blog').replace(/\/+$/, '')

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

const TIMEOUT_MS = 20000
const ATTEMPTS = 2

// an error whose message and status are safe to send to the browser
export class WatchError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

const badRequest = (message) => new WatchError(400, 'bad_request', message)
const notFound = () => new WatchError(404, 'not_found', 'Not found')
const upstreamFailed = () => new WatchError(502, 'upstream_failed', 'Otakudesu request failed')

const VALID_SLUG = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/

function assertSlug(slug) {
  if (!slug || slug.length > 200 || !VALID_SLUG.test(slug)) throw badRequest('Invalid slug')
  return slug
}

async function request(url, init) {
  let lastError = upstreamFailed()

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    let res
    try {
      res = await fetch(url, {
        ...init,
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
          ...init?.headers,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      lastError = upstreamFailed()
      continue
    }

    if (res.ok) return res
    if (res.status === 404) throw notFound()
    // Cloudflare turning this server's IP away: retrying won't change its mind
    if (res.status === 403 || res.headers.has('cf-mitigated')) {
      throw new WatchError(502, 'upstream_blocked', 'Otakudesu refused this server')
    }
    lastError = upstreamFailed()
    if (res.status < 500) break
  }

  throw lastError
}

// a warm function instance keeps answering from here, so moving around the
// site doesn't hit Otakudesu again and again
const MAX_CACHE_ENTRIES = 200
const cache = new Map()

async function cached(key, ttlMs, loadValue) {
  const hit = cache.get(key)
  if (hit && hit.expiresAt > Date.now()) return hit.value

  // stored as a promise so simultaneous requests share one upstream call
  const value = loadValue()
  cache.set(key, { value, expiresAt: Date.now() + ttlMs })
  if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value)
  try {
    return await value
  } catch (error) {
    cache.delete(key)
    throw error
  }
}

async function loadPage(path) {
  const res = await request(`${BASE_URL}${path}`)
  return load(await res.text())
}

// ".../episode/snf-episode-1-sub-indo/" → "snf-episode-1-sub-indo"
function slugFrom(href, section) {
  const slug = href?.match(new RegExp(`/${section}/([^/?#]+)/?$`))?.[1]
  return slug && VALID_SLUG.test(slug) ? slug : null
}

const HOUR = 60 * 60 * 1000
const MINUTE = 60 * 1000

// every title on the site, as [{ title, slug }]
export function getCatalog() {
  return cached('catalog', 6 * HOUR, async () => {
    const $ = await loadPage('/anime-list')
    const titles = []
    $('#abtext .jdlbar ul li a.hodebgst').each((_, el) => {
      const title = $(el).clone().children().remove().end().text().trim()
      const slug = slugFrom($(el).attr('href'), 'anime')
      if (title && slug) titles.push({ title, slug })
    })
    // an empty list means the page changed or isn't the real one
    if (!titles.length) throw upstreamFailed()
    return titles
  })
}

// "One Piece Episode 12 Subtitle Indonesia" → "12"; movies and specials have
// no number, so they keep their title
function episodeLabel(title) {
  const number = title.match(/\bEpisode\s+(\d+)/i)?.[1]
  if (number) return String(Number(number))
  return title.replace(/\s*(subtitle|sub)\s+(indonesia|indo)\s*$/i, '').trim() || '?'
}

export function getDetail(slug) {
  assertSlug(slug)
  return cached(`detail:${slug}`, 10 * MINUTE, async () => {
    const $ = await loadPage(`/anime/${slug}/`)

    // "Judul: Vertex Force" → info.judul
    const info = {}
    $('.infozin .infozingle p').each((_, p) => {
      const text = $(p).text()
      const colon = text.indexOf(':')
      if (colon > 0) info[text.slice(0, colon).trim().toLowerCase()] = text.slice(colon + 1).trim()
    })
    if (!info.judul) throw notFound()

    // the lists on the page are batch, episodes, complete — in that order
    const episodes = []
    $('.episodelist')
      .eq(1)
      .find('ul li')
      .each((_, li) => {
        const link = $(li).find('span').first().find('a')
        const title = link.text().trim()
        const episodeSlug = slugFrom(link.attr('href'), 'episode')
        if (episodeSlug) episodes.push({ slug: episodeSlug, label: episodeLabel(title), title })
      })

    return {
      title: info.judul,
      japanese_title: info.japanese ?? null,
      release_date: info['tanggal rilis'] ?? null,
      duration: info.durasi ?? null,
      // newest first on the page
      episodes: episodes.reverse(),
    }
  })
}

export function getEpisode(slug) {
  assertSlug(slug)
  return cached(`episode:${slug}`, 10 * MINUTE, async () => {
    const $ = await loadPage(`/episode/${slug}/`)
    const title = $('.venutama .posttl').text().trim()
    if (!title) throw notFound()

    const mirrors = []
    $('.mirrorstream ul').each((_, ul) => {
      // the list's class names the quality: m360p, m480p, m720p
      const quality =
        ($(ul).attr('class') ?? '')
          .split(/\s+/)
          .find((name) => /^m\d+p$/.test(name))
          ?.slice(1) ?? ''
      $(ul)
        .find('a[data-content]')
        .each((__, a) => {
          const content = $(a).attr('data-content')?.trim()
          const provider = $(a).text().trim()
          if (content && provider) mirrors.push({ provider, quality, content })
        })
    })

    return { title, mirrors }
  })
}

// The site resolves a mirror in two steps: fetch a nonce, then trade it plus
// the mirror's token for a base64 iframe. Both action names are constants from
// the page's own script.
const NONCE_ACTION = 'aa1208d27f29ca340c92c66d1926f13f'
const MIRROR_ACTION = '2a3505c93b0035d3f455df82bf976b84'

async function ajax(body) {
  const res = await request(`${BASE_URL}/wp-admin/admin-ajax.php`, {
    method: 'POST',
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `${BASE_URL}/`,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    },
    body: new URLSearchParams(body),
  })
  const json = await res.json().catch(() => null)
  return typeof json?.data === 'string' ? json.data : null
}

// the token comes from the browser, so only its known shape gets through
function decodeToken(content) {
  let payload
  try {
    payload = JSON.parse(Buffer.from(content ?? '', 'base64').toString('utf8'))
  } catch {
    throw badRequest('Invalid mirror token')
  }
  const { id, i, q } = payload ?? {}
  if (!Number.isInteger(id) || !Number.isInteger(i) || typeof q !== 'string' || q.length > 16) {
    throw badRequest('Invalid mirror token')
  }
  return { id: String(id), i: String(i), q }
}

// the player URL is scraped, so it may only point at a public website — never
// at this server or its network
function publicUrl(value, base) {
  let url
  try {
    url = new URL(value, base)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  const isDomainName = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/.test(host)
  const isInternal = /\.(local|localhost|internal|lan|home|test)$/.test(host)
  if (!['http:', 'https:'].includes(url.protocol) || !isDomainName || isInternal) return null
  return url
}

const MAX_REDIRECTS = 3
const EMBED_CHECK_TIMEOUT_MS = 10000

// will a browser show this page inside another site? Servers that refuse
// would only ever be a blank frame. Unknown counts as yes: the tab always
// offers opening the video separately too.
async function isEmbeddable(start) {
  try {
    let url = start
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,*/*' },
        // followed by hand so that every hop is checked
        redirect: 'manual',
        signal: AbortSignal.timeout(EMBED_CHECK_TIMEOUT_MS),
      })
      await res.body?.cancel()

      const location = res.status >= 300 && res.status < 400 && res.headers.get('location')
      if (location) {
        url = publicUrl(location, url)
        if (!url) return false
        continue
      }

      const frameOptions = res.headers.get('x-frame-options')?.toLowerCase() ?? ''
      if (frameOptions.includes('deny') || frameOptions.includes('sameorigin')) return false

      const policy = res.headers.get('content-security-policy') ?? ''
      const ancestors = /frame-ancestors([^;]*)/i.exec(policy)?.[1]
      return !ancestors || ancestors.trim().split(/\s+/).includes('*')
    }
  } catch {
    return true
  }
  return true
}

export async function getMirror(content) {
  const token = decodeToken(content)

  const exchange = async () => {
    const nonce = await cached('nonce', 10 * MINUTE, () => ajax({ action: NONCE_ACTION }))
    return nonce && ajax({ ...token, nonce, action: MIRROR_ACTION })
  }

  let encoded = await exchange()
  // an expired nonce answers with nothing: get a fresh one and try once more
  if (!encoded) {
    cache.delete('nonce')
    encoded = await exchange()
  }
  if (!encoded) throw notFound()

  const src = load(Buffer.from(encoded, 'base64').toString('utf8'))('iframe').attr('src')
  const url = src ? publicUrl(src, BASE_URL) : null
  if (!url) throw notFound()

  return { url: url.href, embeddable: await isEmbeddable(url) }
}
