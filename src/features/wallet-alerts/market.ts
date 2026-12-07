import { address, createSolanaRpc } from '@solana/kit'

import type { WalletSnapshot } from './goal'

export const officialRpc = 'https://api.mainnet-beta.solana.com'
const publicPriceEndpoint = 'https://solana-wallet-alerts-price.twinklingray3.chatgpt.site/api/sol-price'
const rpc = createSolanaRpc(officialRpc)

export interface MarketQuote {
  priceUsd: number
  reportedAt: number
}

export async function readQuote(signal: AbortSignal): Promise<MarketQuote> {
  const endpoint = process.env.EXPO_PUBLIC_PRICE_API_URL || publicPriceEndpoint
  const response = await fetch(endpoint, { signal })
  if (!response.ok) throw new Error('The live SOL price is temporarily unavailable.')
  const quote = (await response.json()) as Partial<MarketQuote>
  if (
    typeof quote.priceUsd !== 'number' ||
    !Number.isFinite(quote.priceUsd) ||
    quote.priceUsd <= 0 ||
    typeof quote.reportedAt !== 'number' ||
    !Number.isFinite(quote.reportedAt) ||
    Date.now() - quote.reportedAt > 10 * 60_000 ||
    quote.reportedAt - Date.now() > 120_000
  ) {
    throw new Error('CoinGecko has not reported a fresh SOL price.')
  }
  return { priceUsd: quote.priceUsd, reportedAt: quote.reportedAt }
}

export async function readWalletSnapshot(walletAddress: string): Promise<WalletSnapshot> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 9000)
  try {
    const [balance, market] = await Promise.all([
      rpc.getBalance(address(walletAddress), { commitment: 'confirmed' }).send({ abortSignal: controller.signal }),
      readQuote(controller.signal),
    ])
    return {
      balanceSol: Number(balance.value) / 1_000_000_000,
      marketUsd: market.priceUsd,
      pricedAt: market.reportedAt,
      slot: String(balance.context.slot),
    }
  } finally {
    clearTimeout(timeout)
  }
}
