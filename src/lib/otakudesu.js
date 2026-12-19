// Episode lists and video players for the "Nonton" tab, from this site's own
// /api/watch (see server/watchHandler.js).

// the server reads Otakudesu on demand and retries a slow answer itself, so
// give it time before giving up
const TIMEOUT_MS = 55000

async function apiFetch(params) {
  const res = await fetch(`/api/watch?${new URLSearchParams(params)}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json) {
    const error = new Error(json?.error || `Watch API error: ${res.status}`)
    error.code = json?.code
    throw error
  }
  return json.data
}

// what went wrong, in words that say what to do about it
export function watchErrorMessage(error, fallback) {
  switch (error?.code) {
    case 'upstream_blocked':
      return 'Otakudesu menolak permintaan dari server ini.'
    case 'rate_limited':
      return 'Kebanyakan permintaan. Tunggu sebentar terus coba lagi ya.'
    default:
      return fallback
  }
}

// every title Otakudesu has, as [{ title, slug }]. Its search can't be used
// to find an anime: it returns nothing for AniList-style season names
// ("Jujutsu Kaisen 2nd Season").
function getCatalog() {
  return apiFetch({ op: 'catalog' })
}

// the catalog barely changes within a visit and is the biggest response
export const CATALOG_STALE_MS = 1000 * 60 * 60 * 6

export const catalogQuery = {
  queryKey: ['otakudesuCatalog'],
  queryFn: getCatalog,
  staleTime: CATALOG_STALE_MS,
  gcTime: CATALOG_STALE_MS,
}

// where the "Nonton" tab keeps which title an anime turned out to be (see
// findTitle)
export function titleQueryKey(animeId) {
  return ['otakudesuTitle', animeId]
}

// which Otakudesu title the user picked for an anime, when the automatic
// match was wrong or missing
function pickKey(animeId) {
  return `otakudesuPick:${animeId}`
}

export function readPick(animeId) {
  try {
    return localStorage.getItem(pickKey(animeId))
  } catch {
    return null
  }
}

export function savePick(animeId, slug) {
  try {
    if (slug) localStorage.setItem(pickKey(animeId), slug)
    else localStorage.removeItem(pickKey(animeId))
  } catch {
    // private mode — the choice just won't be remembered
  }
}

// → { title, japanese_title, release_date, duration, episodes }
export function getWatchDetail(slug) {
  return apiFetch({ op: 'detail', slug })
}

// these allow framing but refuse to play in a sandboxed iframe, and the
// sandbox is what keeps their pop-ups off this site — so they open in a new
// tab instead
const REJECTS_SANDBOX = ['vidhide', 'filelions']

// names of the servers that mostly allow only Otakudesu's own domains to frame
// them. Not all do, so this only decides which to try later.
const USUALLY_BLOCKED = /desu|^otaku|^od|^moe|^nekoclouds$|^pdrain$/

const QUALITY_ORDER = ['480p', '720p', '1080p', '360p']

// MEGA plays embedded, the sandbox-rejecting ones never do, the rest vary
function providerRank({ provider }) {
  if (provider === 'mega') return 0
  if (REJECTS_SANDBOX.includes(provider)) return 3
  return USUALLY_BLOCKED.test(provider) ? 2 : 1
}

function qualityRank({ quality }) {
  const index = QUALITY_ORDER.indexOf(quality)
  return index === -1 ? QUALITY_ORDER.length : index
}

// servers most likely to play right here first, then the quality that runs
// smoothly on most connections
function byPreference(a, b) {
  return providerRank(a) - providerRank(b) || qualityRank(a) - qualityRank(b)
}

export async function getEpisode(slug) {
  const { title, mirrors } = await apiFetch({ op: 'episode', slug })
  // the ones that never play here are only listed when there's nothing else
  const playable = mirrors.filter((m) => !REJECTS_SANDBOX.includes(m.provider))
  return { title, mirrors: (playable.length ? playable : [...mirrors]).sort(byPreference) }
}

// → { mirror, url, embeddable }; `embeddable: false` means the server won't
// play inside this site
export async function resolveMirror(mirror) {
  const { url, embeddable } = await apiFetch({ op: 'mirror', content: mirror.content })
  // it ends up in an iframe's src and a link's href
  if (!/^https?:\/\//i.test(url)) throw new Error('Invalid player URL')
  return {
    mirror,
    url,
    embeddable: embeddable && !REJECTS_SANDBOX.includes(mirror.provider),
  }
}

// each attempt makes the server call Otakudesu, so don't walk the whole list
const MAX_AUTO_ATTEMPTS = 4

// the first server that can actually play here. If none can, returns one that
// at least opens in a new tab.
export async function resolveBestMirror(mirrors) {
  let fallback = null
  let lastError = null

  for (const mirror of mirrors.slice(0, MAX_AUTO_ATTEMPTS)) {
    try {
      const player = await resolveMirror(mirror)
      if (player.embeddable) return player
      fallback ??= player
    } catch (error) {
      // the next server would be turned away just the same
      if (error.code === 'rate_limited') throw error
      lastError = error
    }
  }

  if (fallback) return fallback
  throw lastError ?? new Error('No mirrors available')
}
