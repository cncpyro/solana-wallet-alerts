export interface WalletSnapshot {
  balanceSol: number
  marketUsd: number
  pricedAt: number
  slot: string
}

export function parseGoalCents(input: string): number | null {
  const text = input.trim()
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return null
  const [dollars, change = ''] = text.split('.')
  const amount = Number(dollars) * 100 + Number(change.padEnd(2, '0'))
  return amount > 0 ? amount : null
}

export function assessGoal(snapshot: WalletSnapshot, goalCents: number) {
  const walletCents = Math.round(snapshot.balanceSol * snapshot.marketUsd * 100)
  const missingCents = Math.max(0, goalCents - walletCents)
  const requiredSol = goalCents / 100 / snapshot.marketUsd
  const topUpSol = Math.max(0, requiredSol - snapshot.balanceSol)
  return { walletCents, missingCents, requiredSol, topUpSol, short: missingCents > 0 }
}

export function usd(cents: number): string {
  return new Intl.NumberFormat('en-US', { currency: 'USD', style: 'currency' }).format(cents / 100)
}

export function sol(quantity: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 }).format(quantity) + ' SOL'
}
