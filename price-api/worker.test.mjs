import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPriceWorker } from './worker.mjs'

const request = () => new Request('https://example.test/api/sol-price')
const clock = 1_800_000_000_000

test('publishes the real upstream price and timestamps and coalesces concurrent requests', async () => {
  let calls = 0
  const worker = createPriceWorker({
    now: () => clock,
    fetchPrice: async (url, options) => {
      calls++
      assert.equal(new URL(url).searchParams.get('ids'), 'solana')
      assert.equal(options.headers?.['x-cg-pro-api-key'], 'test-key')
      return Response.json({ solana: { usd: 57.13, last_updated_at: clock / 1000 } })
    },
  })
  const env = { COINGECKO_PRO_API_KEY: 'test-key' }
  const results = await Promise.all([worker.fetch(request(), env), worker.fetch(request(), env)])
  for (const result of results) {
    assert.equal(result.status, 200)
    assert.deepEqual(await result.json(), { priceUsd: 57.13, reportedAt: clock, source: 'CoinGecko' })
  }
  assert.equal(calls, 1)
})

test('returns no quote when the source is too old', async () => {
  const worker = createPriceWorker({
    now: () => clock,
    fetchPrice: async () =>
      Response.json({
        solana: { usd: 57.13, last_updated_at: clock / 1000 - 601 },
      }),
  })
  const result = await worker.fetch(request())
  assert.equal(result.status, 503)
  assert.equal(result.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await result.json(), { error: 'Live SOL price unavailable' })
})

test('restricts upstream requests to the one reviewed price route', async () => {
  const worker = createPriceWorker({ fetchPrice: () => assert.fail('Unexpected upstream request') })
  assert.equal((await worker.fetch(new Request('https://example.test/api/sol-price?ids=btc'))).status, 404)
  assert.equal((await worker.fetch(new Request(request(), { method: 'POST' }))).status, 405)
})
