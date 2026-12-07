import { ed25519 } from '@noble/curves/ed25519.js'
import { getBase58Encoder } from '@solana/kit'

export function verifyWalletAuthorization(
  wallet: string,
  expectedMessage: Uint8Array,
  signedPayload: Uint8Array,
): boolean {
  if (signedPayload.length !== 64 && signedPayload.length !== expectedMessage.length + 64) return false
  const signature = signedPayload.subarray(signedPayload.length - 64)
  const signedMessage = signedPayload.subarray(0, signedPayload.length - 64)
  if (signedMessage.length && !expectedMessage.every((byte, index) => byte === signedMessage[index])) return false
  try {
    return ed25519.verify(signature, expectedMessage, Uint8Array.from(getBase58Encoder().encode(wallet)))
  } catch {
    return false
  }
}

export function authorizationText(wallet: string, goal: string, nonce: string, now: string): string {
  return [
    'Solana Wallet Alerts',
    'Approve this USD balance alert on this device.',
    'Wallet ' + wallet,
    'Balance goal ' + goal,
    'Network Solana mainnet',
    'Issued ' + now,
    'Request ' + nonce,
  ].join('\n')
}
