// How many requests one visitor may make. Each visitor has a bucket of
// `capacity` requests that fills back up at `refillPerSecond`, so a burst (a
// page opening) is fine and a steady stream (a bot) isn't.
//
// Counted in this server's memory: every function instance keeps its own
// count and a cold start forgets it. Enough to slow down one busy visitor; a
// hard limit across all instances needs a Vercel Firewall rule.
export function createRateLimiter({ capacity, refillPerSecond, maxKeys = 5000, now = Date.now }) {
  // least recently seen visitor first
  const buckets = new Map()

  // → 0 if the request may go ahead, otherwise the seconds to wait
  return function take(key) {
    const time = now()
    const bucket = buckets.get(key) ?? { tokens: capacity, time }
    const refilled = ((time - bucket.time) / 1000) * refillPerSecond
    const tokens = Math.min(capacity, bucket.tokens + refilled)
    const allowed = tokens >= 1

    buckets.delete(key)
    buckets.set(key, { tokens: allowed ? tokens - 1 : tokens, time })
    if (buckets.size > maxKeys) buckets.delete(buckets.keys().next().value)

    return allowed ? 0 : Math.ceil((1 - tokens) / refillPerSecond)
  }
}

// one IPv6 connection owns a whole /64 and can use any address in it, so those
// count as one visitor
function ipv6Network(ip) {
  const [head, tail] = ip.toLowerCase().split('::')
  const groups = head ? head.split(':') : []
  if (tail !== undefined) {
    const rest = tail ? tail.split(':') : []
    while (groups.length + rest.length < 8) groups.push('0')
    groups.push(...rest)
  }
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')
}

// Vercel writes this header itself from the connection, replacing whatever the
// visitor sent, so it can't be faked. (Not true behind another proxy such as
// Cloudflare, where everybody would share that proxy's address.)
export function visitorKey(request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim()
  if (!ip) return 'unknown'
  const ipv4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]
  return ipv4 ?? ipv6Network(ip)
}
