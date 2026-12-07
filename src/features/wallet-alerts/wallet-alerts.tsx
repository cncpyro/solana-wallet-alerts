import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { StatusBar } from 'expo-status-bar'
import { useState } from 'react'
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'

import { assessGoal, parseGoalCents, sol, usd } from './goal'
import { readWalletSnapshot } from './market'
import { enableNotifications, evaluateGoal, getGoal, removeGoal, saveGoal, type WalletGoal } from './monitor'
import { authorizationText, verifyWalletAuthorization } from './proof'

const colors = {
  canvas: '#101716',
  panel: '#182320',
  line: '#34453D',
  text: '#F0F6EB',
  muted: '#B7C6B7',
  green: '#CEF786',
  greenInk: '#17210E',
  warning: '#FFDCA0',
}

function Action({
  title,
  onPress,
  disabled = false,
  secondary = false,
}: {
  title: string
  onPress: () => void
  disabled?: boolean
  secondary?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.action, secondary && styles.secondary, (pressed || disabled) && styles.dimmed]}
    >
      <Text style={[styles.actionLabel, secondary && styles.secondaryLabel]}>{title}</Text>
    </Pressable>
  )
}

export function WalletAlerts() {
  const wallet = useMobileWallet()
  const walletAddress = wallet.account?.address
  const [input, setInput] = useState(() => {
    const goal = getGoal()
    return goal ? (goal.goalCents / 100).toFixed(2) : ''
  })
  const [saved, setSaved] = useState(getGoal)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<string>()
  const query = useQuery({
    queryKey: ['current-sol-value', walletAddress],
    queryFn: () => readWalletSnapshot(walletAddress!),
    enabled: Boolean(walletAddress),
    staleTime: 25_000,
    retry: false,
  })

  const ownGoal = saved?.wallet === walletAddress ? saved : null
  const goalCents = parseGoalCents(input)
  const balance = query.data
  const estimate = balance && goalCents !== null ? assessGoal(balance, goalCents) : null
  const updatedTime = balance
    ? new Date(balance.pricedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null

  async function checkNow() {
    if (!walletAddress || busy) return
    setFeedback(undefined)
    const result = await query.refetch()
    if (!result.isSuccess || !result.data) {
      setFeedback('Balance or price unavailable. Try again in a moment.')
      return
    }
    if (ownGoal) {
      try {
        const sent = await evaluateGoal(ownGoal, result.data)
        setFeedback(sent ? 'Balance checked. Android alert sent.' : 'Balance checked.')
      } catch {
        setFeedback('Balance checked. Android could not post the alert.')
      }
    }
  }

  async function authorizeGoal() {
    if (!walletAddress || goalCents === null || busy) return
    setBusy(true)
    setFeedback(undefined)
    try {
      const now = new Date().toISOString()
      const entropy = globalThis.crypto.getRandomValues(new Uint8Array(16))
      const nonce = Array.from(entropy, (byte) => byte.toString(16).padStart(2, '0')).join('')
      const message = new TextEncoder().encode(authorizationText(walletAddress, usd(goalCents), nonce, now))
      const payload = await wallet.signMessages(message)
      if (!payload || !verifyWalletAuthorization(walletAddress, message, payload)) {
        setFeedback('The wallet did not return a valid signature for this goal.')
        return
      }

      const notificationsEnabled = await enableNotifications().catch(() => false)
      const rule: WalletGoal = { wallet: walletAddress, goalCents, authorizedAt: now, id: nonce, notifiedBelow: false }
      const backgroundEnabled = await saveGoal(rule, notificationsEnabled)
      setSaved(rule)

      if (!notificationsEnabled) {
        setFeedback('Goal saved. Allow notifications in Android Settings to receive alerts.')
        return
      }

      const result = await query.refetch()
      if (!result.isSuccess || !result.data) {
        setFeedback('Goal saved. Balance and price will be checked again when available.')
        return
      }
      const sent = await evaluateGoal(rule, result.data).catch(() => false)
      if (sent) {
        setFeedback('Goal saved. Android alert sent.')
      } else {
        setFeedback(
          backgroundEnabled
            ? 'Goal saved. Android background checks are enabled.'
            : 'Goal saved. Check from the app to run alerts.',
        )
      }
    } catch {
      setFeedback('Could not save the goal. Review the request in your wallet and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    try {
      await wallet.disconnect()
      await removeGoal()
      setSaved(null)
      setFeedback(undefined)
    } catch {
      setFeedback('Could not disconnect the wallet.')
    }
  }

  async function clearGoal() {
    await removeGoal()
    setSaved(null)
    setFeedback('Goal cleared.')
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.masthead}>
          <View style={styles.appIcon}>
            <Ionicons name="wallet-outline" size={22} color={colors.green} />
          </View>
          <Text style={styles.appName}>Solana Wallet Alerts</Text>
          <Text style={styles.network}>Mainnet</Text>
        </View>

        <View style={styles.intro}>
          <Text style={styles.title}>Keep enough SOL for your next bill.</Text>
          <Text style={styles.body}>Set a dollar goal and get an Android alert when your wallet falls below it.</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.eyebrow}>{query.isError && balance ? 'LAST VERIFIED VALUE' : 'WALLET VALUE'}</Text>
            {walletAddress ? (
              <Text style={styles.connected}>
                {walletAddress.slice(0, 4)}…{walletAddress.slice(-4)}
              </Text>
            ) : null}
          </View>
          {walletAddress ? (
            <>
              <Text style={styles.metric}>
                {balance
                  ? usd(Math.round(balance.balanceSol * balance.marketUsd * 100))
                  : query.isFetching
                    ? 'Checking…'
                    : 'Unavailable'}
              </Text>
              <Text style={styles.body}>
                {balance ? sol(balance.balanceSol) + ' confirmed on Solana' : 'Waiting for a live balance and price.'}
              </Text>
              {balance && (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => void Linking.openURL('https://www.coingecko.com').catch(() => undefined)}
                  style={styles.quoteLink}
                >
                  <Text style={styles.quote}>
                    SOL {usd(Math.round(balance.marketUsd * 100))} · Price data by CoinGecko · {updatedTime}
                  </Text>
                </Pressable>
              )}
            </>
          ) : (
            <>
              <Text style={styles.cardTitle}>Connect your Solana wallet</Text>
              <Text style={styles.body}>The app reads your balance. Your wallet approves any goal you save.</Text>
              <WalletUiConnectButton connect={wallet.connect} size="lg">
                Connect wallet
              </WalletUiConnectButton>
            </>
          )}
        </View>

        {walletAddress && (
          <>
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>Balance goal</Text>
                {ownGoal && <Text style={styles.active}>Signed · {usd(ownGoal.goalCents)}</Text>}
              </View>
              <Text style={styles.body}>Enter the amount you want available in USD.</Text>
              <View style={styles.inputRow}>
                <Text style={styles.currency}>$</Text>
                <TextInput
                  accessibilityLabel="Balance goal in dollars"
                  value={input}
                  editable={!busy}
                  onChangeText={setInput}
                  keyboardType="decimal-pad"
                  placeholder="50.00"
                  placeholderTextColor={colors.muted}
                  maxLength={9}
                  style={styles.input}
                />
              </View>
              {estimate && (
                <View style={styles.estimate}>
                  <Ionicons
                    name={estimate.short ? 'alert-circle-outline' : 'checkmark-circle-outline'}
                    color={estimate.short ? colors.warning : colors.green}
                    size={22}
                  />
                  <View style={styles.estimateText}>
                    <Text style={estimate.short ? styles.short : styles.active}>
                      {estimate.short ? usd(estimate.missingCents) + ' below goal' : 'Goal covered'}
                    </Text>
                    <Text style={styles.body}>{sol(estimate.requiredSol)} needed at the current price.</Text>
                  </View>
                </View>
              )}
              <Action
                title={busy ? 'Confirm in wallet…' : 'Sign alert settings'}
                disabled={busy || goalCents === null}
                onPress={() => void authorizeGoal()}
              />
              {feedback && (
                <Text accessibilityLiveRegion="polite" style={styles.feedback}>
                  {feedback}
                </Text>
              )}
            </View>
            <Action
              title={query.isFetching ? 'Checking balance…' : 'Check now'}
              secondary
              disabled={busy || query.isFetching}
              onPress={() => void checkNow()}
            />
            {ownGoal && (
              <>
                <Text style={styles.body}>
                  Android schedules background checks. Use Check now to refresh immediately.
                </Text>
                <Action title="Clear goal" secondary disabled={busy} onPress={() => void clearGoal()} />
              </>
            )}
            <Action title="Disconnect wallet" secondary disabled={busy} onPress={() => void disconnect()} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  page: { gap: 18, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 30 },
  masthead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  appIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appName: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 15 },
  network: { color: colors.muted, fontSize: 13 },
  intro: { paddingVertical: 10, gap: 10 },
  title: { color: colors.text, fontSize: 32, lineHeight: 37, fontWeight: '800', letterSpacing: -0.9, maxWidth: 350 },
  body: { color: colors.muted, fontSize: 15, lineHeight: 21 },
  card: {
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 20,
    padding: 17,
    backgroundColor: colors.panel,
    gap: 10,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 },
  eyebrow: { color: colors.muted, letterSpacing: 1.1, fontSize: 12, fontWeight: '700' },
  connected: { color: colors.green, fontSize: 13, fontVariant: ['tabular-nums'] },
  metric: { color: colors.text, fontSize: 36, fontVariant: ['tabular-nums'], fontWeight: '800', letterSpacing: -0.7 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '700' },
  quoteLink: { paddingTop: 4 },
  quote: { color: colors.green, fontSize: 13, lineHeight: 18 },
  inputRow: {
    backgroundColor: colors.canvas,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  currency: { color: colors.green, fontSize: 20, fontWeight: '700' },
  input: { flex: 1, minHeight: 49, paddingLeft: 10, color: colors.text, fontSize: 20, fontWeight: '700' },
  estimate: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  estimateText: { flex: 1 },
  active: { color: colors.green, fontSize: 14, fontWeight: '700' },
  short: { color: colors.warning, fontSize: 14, fontWeight: '700' },
  action: {
    backgroundColor: colors.green,
    borderRadius: 12,
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { color: colors.greenInk, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  secondary: { backgroundColor: colors.panel, borderColor: colors.line, borderWidth: 1 },
  secondaryLabel: { color: colors.text },
  dimmed: { opacity: 0.62 },
  feedback: { color: colors.text, fontSize: 14, lineHeight: 19 },
})
