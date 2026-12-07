import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ed25519 } from '@noble/curves/ed25519.js'
import { getBase58Decoder } from '@solana/kit'
import { assessGoal, parseGoalCents } from '../src/features/wallet-alerts/goal.ts'
import { verifyWalletAuthorization } from '../src/features/wallet-alerts/proof.ts'

test('parses USD to integer cents and rejects ambiguous or invalid goals', () => {
  assert.equal(parseGoalCents('50.05'), 5005)
  assert.equal(parseGoalCents(' 1.5 '), 150)
  for (const input of ['', '0', '0.00', '-1', '50.001', '1e2', 'NaN', '5,50']) {
    assert.equal(parseGoalCents(input), null)
  }
})

test('the actual SOL balance and CoinGecko quote determine whether the goal is covered', () => {
  const snapshot = { balanceSol: 1, marketUsd: 45, pricedAt: Date.now(), slot: '523' }
  const result = assessGoal(snapshot, 5000)
  assert.equal(result.short, true)
  assert.equal(result.walletCents, 4500)
  assert.equal(result.missingCents, 500)
  assert.equal(assessGoal({ ...snapshot, marketUsd: 51 }, 5000).short, false)
})

test('a signed goal verifies for the correct wallet and rejects a different goal or signing wallet', () => {
  const account = ed25519.keygen()
  const unrelated = ed25519.keygen()
  const wallet = getBase58Decoder().decode(account.publicKey)
  const otherWallet = getBase58Decoder().decode(unrelated.publicKey)
  const payload = new TextEncoder().encode('Allow $50.00 balance goal')
  const changed = new TextEncoder().encode('Allow $55.00 balance goal')
  const signature = ed25519.sign(payload, account.secretKey)
  const envelope = Uint8Array.from([...payload, ...signature])
  assert.equal(verifyWalletAuthorization(wallet, payload, envelope), true)
  assert.equal(verifyWalletAuthorization(wallet, payload, signature), true)
  assert.equal(verifyWalletAuthorization(wallet, changed, envelope), false)
  assert.equal(verifyWalletAuthorization(otherWallet, payload, envelope), false)
})
