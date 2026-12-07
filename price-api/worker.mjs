const apiPath = '/api/sol-price'
const quoteCacheMs = 30_000
const maxPriceAgeMs = 10 * 60_000

export function createPriceWorker({ fetchPrice = fetch, now = Date.now } = {}) {
  let quote
  let fetchedAt = 0
  let pending

  async function loadPrice(env) {
    const proKey = env.COINGECKO_PRO_API_KEY?.trim()
    const origin = proKey ? 'https://pro-api.coingecko.com' : 'https://api.coingecko.com'
    const query = '?ids=solana&vs_currencies=usd&include_last_updated_at=true'
    const response = await fetchPrice(origin + '/api/v3/simple/price' + query, {
      headers: proKey ? { 'x-cg-pro-api-key': proKey } : undefined,
      signal: AbortSignal.timeout(6000),
    })
    if (!response.ok) throw new Error('CoinGecko is temporarily unavailable')

    const data = await response.json()
    const priceUsd = data?.solana?.usd
    const reportedAt = data?.solana?.last_updated_at * 1000
    const age = now() - reportedAt
    if (!Number.isFinite(priceUsd) || priceUsd <= 0 || !Number.isFinite(age) || age > maxPriceAgeMs || age < -120_000) {
      throw new Error('CoinGecko returned an invalid or stale price')
    }

    quote = { priceUsd, reportedAt, source: 'CoinGecko' }
    fetchedAt = now()
    return quote
  }

  return {
    async fetch(request, env = {}) {
      const url = new URL(request.url)
      if (url.pathname !== apiPath || url.search) {
        return Response.json({ error: 'Unknown price endpoint' }, { status: 404 })
      }
      if (request.method !== 'GET') {
        return Response.json({ error: 'Use GET' }, { status: 405, headers: { Allow: 'GET' } })
      }

      try {
        if (!quote || now() - fetchedAt >= quoteCacheMs || now() - quote.reportedAt > maxPriceAgeMs) {
          // Coalesce simultaneous requests into a single upstream price lookup.
          pending ??= loadPrice(env).finally(() => {
            pending = undefined
          })
          await pending
        }
        return Response.json(quote, { headers: { 'Cache-Control': 'public, max-age=20' } })
      } catch {
        return Response.json(
          { error: 'Live SOL price unavailable' },
          {
            status: 503,
            headers: { 'Cache-Control': 'no-store', 'Retry-After': '30' },
          },
        )
      }
    },
  }
}

export default createPriceWorker()
