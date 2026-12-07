import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import type { NotificationPermissionsStatus } from 'expo-notifications';
import { Platform } from 'react-native';

import { REVIEW_REMINDER_DELAY_MS } from '@/lib/exam-report';

const REMINDERS_STORAGE_KEY = '@tpaper/review-reminders';
const REVIEW_CHANNEL_ID = 'review-reminder';

const isNative = Platform.OS === 'android' || Platform.OS === 'ios';
const hasNativeNotifications = isNative && Boolean(requireOptionalNativeModule('ExpoNotificationScheduler'));
const Notifications = hasNativeNotifications
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Notifications are optional in older APKs.
  ? require('expo-notifications') as typeof import('expo-notifications')
  : null;

let queue = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task);
  queue = next.then(() => undefined, () => undefined);
  return next;
}

async function readReminderMap(): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(REMINDERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && value.length > 0) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

async function writeReminderMap(map: Record<string, string>): Promise<void> {
  try {
    if (Object.keys(map).length === 0) {
      await AsyncStorage.removeItem(REMINDERS_STORAGE_KEY);
    } else {
      await AsyncStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage failures so exam submission never fails.
  }
}

function isPermissionGranted(result: NotificationPermissionsStatus): boolean {
  if (result.granted) return true;
  if (Notifications && result.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return true;
  return false;
}

async function ensureReviewChannel(): Promise<void> {
  if (!Notifications || Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(REVIEW_CHANNEL_ID, {
      name: '错题复盘提醒',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  } catch {
    // Best-effort channel creation.
  }
}

async function cancelStoredReminder(paperId: string, map: Record<string, string>): Promise<void> {
  const existingId = map[paperId];
  if (!existingId) return;
  if (Notifications) {
    try {
      await Notifications.cancelScheduledNotificationAsync(existingId);
    } catch {
      // Ignore missing or already-fired notifications.
    }
  }
  delete map[paperId];
}

export function cancelWrongReviewReminder(paperId: string): Promise<void> {
  if (Platform.OS === 'web' || !paperId) return Promise.resolve();
  return enqueue(async () => {
    const map = await readReminderMap();
    if (!(paperId in map)) return;
    await cancelStoredReminder(paperId, map);
    await writeReminderMap(map);
  }).catch(() => undefined);
}

export function scheduleWrongReviewReminder(
  paperId: string,
  paperTitle: string,
  wrongCount: number,
  delayMs = REVIEW_REMINDER_DELAY_MS,
): Promise<string | null> {
  if (Platform.OS === 'web' || !paperId || !Notifications) return Promise.resolve(null);
  return enqueue(async () => {
    try {
      const map = await readReminderMap();
      const hadExisting = paperId in map;
      await cancelStoredReminder(paperId, map);
      if (wrongCount <= 0) {
        if (hadExisting) await writeReminderMap(map);
        return null;
      }

      let permissions = await Notifications.getPermissionsAsync();
      if (!isPermissionGranted(permissions)) {
        if (permissions.status === 'undetermined' && permissions.canAskAgain !== false) {
          await ensureReviewChannel();
          permissions = await Notifications.requestPermissionsAsync();
        }
        if (!isPermissionGranted(permissions)) {
          if (hadExisting) await writeReminderMap(map);
          return null;
        }
      }

      await ensureReviewChannel();
      const seconds = Math.max(1, Math.round(delayMs / 1000));
      const notificationId = await Notifications.scheduleNotificationAsync({
        content: {
          title: '3 天复盘提醒',
          body: `《${paperTitle}》还有 ${wrongCount} 道待修复错题`,
          sound: 'default',
          data: { paperId, kind: 'wrong-review' },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds,
          repeats: false,
          ...(Platform.OS === 'android' ? { channelId: REVIEW_CHANNEL_ID } : {}),
        },
      });
      map[paperId] = notificationId;
      await writeReminderMap(map);
      return notificationId;
    } catch {
      return null;
    }
  }).catch(() => null);
}
