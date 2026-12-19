import { normalizeWords } from './fuzzySearch'

// Otakudesu has no AniList ids, so the only link between the two is the
// title — and they rarely agree on how to write one ("Jujutsu Kaisen 2nd
// Season" vs "Jujutsu Kaisen Season 2", "Overlord II" vs "Overlord Season
// 2"). Titles are therefore split into a base name + season + part, and
// those are compared instead of the raw text. Playing the wrong season is
// worse than asking, so anything short of a clear match is only ever offered
// as a candidate for the user to pick.

const ORDINALS = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 }
const ROMAN = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6 }

// how alike two base names must be to show up as a candidate at all
const CANDIDATE_MIN_SCORE = 0.6
const MAX_CANDIDATES = 8

// drops what one side writes and the other doesn't: "JoJo's" / "JoJo",
// "HUNTER×HUNTER (2011)" / "Hunter x Hunter". Remakes sharing a title are told
// apart later, by year (see isSameRelease).
function cleanTitle(title) {
  return title
    .replace(/×/g, ' x ')
    .replace(/['’]s\b/g, '')
    .replace(/['’]/g, '')
    .replace(/\((?:19|20)\d{2}\)/g, ' ')
}

// "Overlord II" → { base: "overlord", season: 2, part: null }
export function parseTitle(title) {
  let text = ` ${normalizeWords(cleanTitle(title))} `
  let season = null
  let part = null

  const take = (pattern, read) => {
    const match = text.match(pattern)
    if (!match) return null
    text = text.replace(pattern, ' ')
    return read(match[1])
  }

  text = text
    .replace(/ (subtitle|sub) (indonesia|indo) /, ' ')
    .replace(/ (bd|tv) (?=$)/, ' ')

  part ??= take(/ (?:part|cour) (\d) /, Number)
  part ??= take(/ (\d)(?:st|nd|rd|th) (?:part|cour) /, Number)
  season ??= take(/ season (\d{1,2}) /, Number)
  season ??= take(/ (\d{1,2})(?:st|nd|rd|th) season /, Number)
  season ??= take(/ (second|third|fourth|fifth|sixth) season /, (w) => ORDINALS[w])
  season ??= take(/ s(\d{1,2}) /, Number)
  season ??= take(/ (ii|iii|iv) /, (w) => ROMAN[w])
  season ??= take(/ (v|vi) $/, (w) => ROMAN[w])
  // a bare number only counts as a season at the very end, and never as the
  // whole title ("KonoSuba 2" yes; "86" or "Mob Psycho 100" no)
  season ??= take(/(?<=\p{L}) ([2-9]) $/u, Number)

  const base = text
    .trim()
    .split(/\s+/)
    // the particle を is romanized both ways
    .map((w) => (w === 'wo' ? 'o' : w))
    .join(' ')

  return { base, season, part }
}

// a parsed title plus the forms of its base name that comparing needs
function prepareTitle(title) {
  const parsed = parseTitle(title)
  return {
    ...parsed,
    words: new Set(parsed.base.split(' ')),
    compact: parsed.base.replaceAll(' ', ''),
  }
}

// preparing ~2000 titles is most of the work of a match, and every card on a
// page is matched against the same catalog — so it's done once per catalog
const preparedCatalogs = new WeakMap()

function prepareCatalog(catalog) {
  let prepared = preparedCatalogs.get(catalog)
  if (!prepared) {
    prepared = catalog
      .map((entry) => ({ entry, parsed: prepareTitle(entry.title) }))
      .filter(({ parsed }) => parsed.base)
    preparedCatalogs.set(catalog, prepared)
  }
  return prepared
}

function similarity(a, b) {
  let shared = 0
  for (const w of a.words) if (b.words.has(w)) shared += 1
  return (2 * shared) / (a.words.size + b.words.size)
}

// spacing varies with the romanization ("Go-toubun" / "Gotoubun")
function sameBase(a, b) {
  return a.compact === b.compact
}

// true when one title is the other plus a subtitle: "kimetsu no yaiba" /
// "kimetsu no yaiba katanakaji no sato hen"
function extendsTitle(a, b) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  return short.length >= 6 && long.startsWith(`${short} `)
}

// names written in kana/kanji/hangul/cyrillic never match Otakudesu's romaji
function isLatin(name) {
  return /\p{Script=Latin}|\d/u.test(name) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\p{Z}\p{M}]/u.test(name)
}

// → { match, related, candidates }, judged by title alone:
//   match      — the entry that's clearly this anime, or null
//   related    — entries from the same franchise (findTitle tells them apart)
//   candidates — the closest titles to offer the user, best first
export function matchAnime(anime, catalog) {
  const main = [anime.title, anime.title_english].filter(Boolean).filter(isLatin).map(prepareTitle)
  const extra = (anime.synonyms ?? []).filter(Boolean).filter(isLatin).map(prepareTitle)
  const names = [...main, ...extra].filter((n) => n.base)

  // AniList often numbers a season in only one of its names
  // ("Kimetsu no Yaiba: Katanakaji no Sato-hen" / "Demon Slayer Season 3"),
  // so the season/part found in any name applies to all of them. The official
  // titles win over user-submitted synonyms.
  const pick = (key) =>
    main.find((n) => n[key])?.[key] ?? extra.find((n) => n[key])?.[key] ?? 1
  const season = pick('season')
  const part = pick('part')

  // strongest evidence first: an official title that matches as it stands, then
  // any name matching with the season pooled from the others, then a title
  // that only differs by a subtitle
  const official = []
  const exact = []
  const subtitled = []
  const scored = []

  for (const { entry, parsed } of prepareCatalog(catalog)) {
    const entrySeason = parsed.season ?? 1
    const entryPart = parsed.part ?? 1
    const sameNumber = entrySeason === season && entryPart === part

    let best = 0
    for (const name of names) {
      if (sameBase(name, parsed)) {
        best = 1
        break
      }
      best = Math.max(best, similarity(name, parsed) * 0.95)
    }

    if (
      main.some(
        (n) =>
          sameBase(n, parsed) &&
          (n.season ?? 1) === entrySeason &&
          (n.part ?? 1) === entryPart,
      )
    ) {
      official.push(entry)
    } else if (sameNumber && best === 1) {
      exact.push(entry)
    } else if (
      // the season number has to vouch for a subtitle-only difference: without
      // one, "Naruto" would happily claim "Naruto: Shippuuden"
      sameNumber &&
      season > 1 &&
      main.some((n) => extendsTitle(n.base, parsed.base))
    ) {
      subtitled.push(entry)
    }

    const related = best === 1 || names.some((n) => extendsTitle(n.base, parsed.base))
    const score = best + (sameNumber ? 0.1 : 0)
    if (related || score >= CANDIDATE_MIN_SCORE) scored.push({ entry, score, related })
  }

  const strongest = [official, exact, subtitled].find((tier) => tier.length) ?? []
  const match = strongest.length === 1 ? strongest[0] : null

  scored.sort((a, b) => b.score - a.score)
  const entries = (list) => list.slice(0, MAX_CANDIDATES).map((s) => s.entry)

  return {
    match,
    related: entries(scored.filter((s) => s.related)),
    candidates: entries(scored),
  }
}

// titles alone can't tell a remake from the original (both "Fullmetal
// Alchemist" series match the same entry), so an automatic match also has to
// have come out around the same year. One year of slack covers shows that
// straddle New Year; a date missing on either side proves nothing.
export function isSameRelease(anime, detail) {
  const year = Number(detail?.release_date?.match(/\b(?:19|20)\d{2}\b/)?.[0])
  if (!anime.year || !year) return true
  return Math.abs(anime.year - year) <= 1
}

// Otakudesu mixes Indonesian and English month names
const MONTHS = [
  /\bjan/i,
  /\bfeb/i,
  /\bmar/i,
  /\bapr/i,
  /\b(?:mei|may)/i,
  /\bjun/i,
  /\bjul/i,
  /\b(?:agu|ags|agt|aug)/i,
  /\bsep/i,
  /\b(?:okt|oct)/i,
  /\b(?:nov|nop)/i,
  /\b(?:des|dec)/i,
]

// "Okt 03, 2026" → UTC timestamp, or null unless day, month and year are
// known. Some entries give the whole run, where only the premiere counts:
// "[Cour 1] Oct 4, 2017 sampai Dec 20, 2017 | [Cour 2] ..."
export function parseReleaseDate(text) {
  if (!text) return null
  const premiere = text.replace(/\[[^\]]*\]/g, ' ').split(/\bsampai\b|\bto\b|\|/i)[0]
  const year = premiere.match(/\b(?:19|20)\d{2}\b/)?.[0]
  const month = MONTHS.findIndex((m) => m.test(premiere))
  const day = premiere.match(/\b\d{1,2}\b/)?.[0]
  if (!year || month === -1 || !day) return null
  return Date.UTC(Number(year), month, Number(day))
}

// "23 min. per ep." / "1 hr. 46 min." → minutes, or null
function parseMinutes(text) {
  const hours = Number(text?.match(/(\d+)\s*(?:hr|hour|jam)/i)?.[1] ?? 0)
  const minutes = Number(text?.match(/(\d+)\s*(?:min|menit)/i)?.[1] ?? 0)
  return hours * 60 + minutes || null
}

function foldNative(title) {
  return (title ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_DAYS_SAME_NATIVE = 45
const MAX_DAYS_DATE_ONLY = 1
const MAX_MINUTES_APART = 8

// a movie or a mini-anime next to the full-length show
function hasOtherLength(anime, detail) {
  const minutes = parseMinutes(anime.duration)
  const detailMinutes = parseMinutes(detail.duration)
  return Boolean(
    minutes && detailMinutes && Math.abs(minutes - detailMinutes) > MAX_MINUTES_APART,
  )
}

// is this franchise entry the very same season? The premiere date decides: to
// the day on its own, or roughly when the Japanese title agrees too (that
// alone isn't enough, since some seasons share it). The running time weeds out
// the mini-anime that premiere alongside the real show.
export function isSameSeason(anime, detail) {
  const { year, month, day } = anime.startDate ?? {}
  const released = parseReleaseDate(detail?.release_date)
  if (!year || !month || !day || released == null) return false
  if (hasOtherLength(anime, detail)) return false

  const native = foldNative(anime.title_japanese)
  const sameNative = native !== '' && native === foldNative(detail.japanese_title)
  const daysApart = Math.abs(Date.UTC(year, month - 1, day) - released) / DAY_MS
  return daysApart <= (sameNative ? MAX_DAYS_SAME_NATIVE : MAX_DAYS_DATE_ONLY)
}

// → { slug, ruledOut }: `slug` is the entry that's certainly this anime, or
// null if the user has to choose; `ruledOut` are the slugs that certainly
// aren't it, so they needn't be offered. AniList names many seasons by arc
// only ("Santen Sensou-hen") where Otakudesu numbers them ("Season 4"), so
// when the title doesn't settle it the franchise's entries are opened — one at
// a time, going easy on the upstream — until one is the same season.
export async function findTitle(anime, { match, related }, loadDetail) {
  const ruledOut = []

  if (match) {
    if (isSameRelease(anime, await loadDetail(match.slug))) {
      return { slug: match.slug, ruledOut }
    }
    ruledOut.push(match.slug)
  }

  for (const entry of related) {
    if (entry.slug === match?.slug) continue
    const detail = await loadDetail(entry.slug).catch((error) => {
      // says nothing about this entry: skipping it could end in "not available"
      if (error?.code === 'rate_limited') throw error
      return null
    })
    if (!detail) continue
    if (isSameSeason(anime, detail)) return { slug: entry.slug, ruledOut }
    // a nearby date may still be right: Otakudesu often files both halves of
    // a split season under the first one
    if (!isSameRelease(anime, detail) || hasOtherLength(anime, detail)) {
      ruledOut.push(entry.slug)
    }
  }
  return { slug: null, ruledOut }
}
