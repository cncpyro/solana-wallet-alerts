import * as BackgroundTask from 'expo-background-task'
import * as Notifications from 'expo-notifications'
import * as TaskManager from 'expo-task-manager'
import { createMMKV } from 'react-native-mmkv'

import { assessGoal, usd, type WalletSnapshot } from './goal'
import { readWalletSnapshot } from './market'

const taskName = 'solana-wallet-goal'
const channelId = 'wallet-goals'
const store = createMMKV({ id: 'solana-wallet-goal' })
const storeKey = 'alert'

export interface WalletGoal {
  wallet: string
  goalCents: number
  authorizedAt: string
  id: string
  notifiedBelow: boolean
}

export function getGoal(): WalletGoal | null {
  const value = store.getString(storeKey)
  if (!value) return null
  try {
    return JSON.parse(value) as WalletGoal
  } catch {
    return null
  }
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
})

export async function enableNotifications(): Promise<boolean> {
  await Notifications.setNotificationChannelAsync(channelId, {
    name: 'SOL balance goals',
    importance: Notifications.AndroidImportance.DEFAULT,
  })
  const permissions = await Notifications.getPermissionsAsync()
  if (permissions.granted) return true
  if (!permissions.canAskAgain) return false
  return (await Notifications.requestPermissionsAsync()).granted
}

export async function saveGoal(goal: WalletGoal, notificationsEnabled: boolean): Promise<boolean> {
  store.set(storeKey, JSON.stringify(goal))
  if (!notificationsEnabled) return false
  try {
    if (!(await TaskManager.isTaskRegisteredAsync(taskName))) {
      await BackgroundTask.registerTaskAsync(taskName, { minimumInterval: 15 })
    }
    return true
  } catch {
    return false
  }
}

export async function removeGoal(): Promise<void> {
  const goal = getGoal()
  store.remove(storeKey)
  await evaluation?.catch(() => undefined)
  if (goal) {
    await Promise.allSettled([
      Notifications.cancelScheduledNotificationAsync(goal.id),
      Notifications.dismissNotificationAsync(goal.id),
    ])
  }
  if (await TaskManager.isTaskRegisteredAsync(taskName)) {
    await BackgroundTask.unregisterTaskAsync(taskName).catch(() => undefined)
  }
}

let evaluation: Promise<boolean> | undefined

export async function evaluateGoal(goal: WalletGoal, snapshot: WalletSnapshot): Promise<boolean> {
  // Keep foreground refresh and background work from posting the same alert.
  if (evaluation) await evaluation.catch(() => undefined)
  const current = getGoal()
  if (current?.id !== goal.id) return false
  const result = assessGoal(snapshot, current.goalCents)
  if (!result.short) {
    if (current.notifiedBelow) store.set(storeKey, JSON.stringify({ ...current, notifiedBelow: false }))
    return false
  }
  if (current.notifiedBelow) return false
  const work = (async () => {
    if (!(await Notifications.getPermissionsAsync()).granted || getGoal()?.id !== current.id) return false
    await Notifications.scheduleNotificationAsync({
      identifier: current.id,
      content: {
        title: 'SOL balance below your goal',
        body: 'Your wallet is ' + usd(result.missingCents) + ' below its USD goal.',
      },
      trigger: { channelId },
    })
    if (getGoal()?.id === current.id) store.set(storeKey, JSON.stringify({ ...current, notifiedBelow: true }))
    return true
  })()
  evaluation = work
  try {
    return await work
  } finally {
    if (evaluation === work) evaluation = undefined
  }
}

TaskManager.defineTask(taskName, async () => {
  const goal = getGoal()
  if (!goal) return BackgroundTask.BackgroundTaskResult.Success
  try {
    const snapshot = await readWalletSnapshot(goal.wallet)
    await evaluateGoal(goal, snapshot)
    return BackgroundTask.BackgroundTaskResult.Success
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed
  }
})
