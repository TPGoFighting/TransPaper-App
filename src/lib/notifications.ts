import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import type { NotificationPermissionsStatus } from 'expo-notifications';
import { Platform } from 'react-native';

export type NotificationPrefs = {
  enabled: boolean;
  dailyReminderEnabled: boolean;
  reminderHour: number;
  reminderMinute: number;
  paperReadyEnabled: boolean;
};

export const defaultNotificationPrefs: NotificationPrefs = {
  enabled: false, dailyReminderEnabled: false, reminderHour: 21, reminderMinute: 30, paperReadyEnabled: true,
};

const prefsKey = '@tpaper/notification-prefs';
const dailyId = 'tpaper-daily-streak-reminder';
const native = Platform.OS === 'android' || Platform.OS === 'ios';
const hasNativeNotifications = native && Boolean(requireOptionalNativeModule('ExpoNotificationScheduler'));
const Notifications = hasNativeNotifications
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Notifications are optional in older APKs.
  ? require('expo-notifications') as typeof import('expo-notifications')
  : null;

if (Notifications) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
    }),
  });
}

async function configureChannels() {
  if (!Notifications || Platform.OS !== 'android') return;
  const { setNotificationChannelAsync, AndroidImportance } = Notifications;
  await Promise.all([
    ['daily-streak', '每日续火花提醒'],
    ['paper-ready', '试卷生成完成'],
    ['general', '常规提醒'],
  ].map(([id, name]) => setNotificationChannelAsync(id, {
    name, importance: AndroidImportance.DEFAULT,
  })));
}

export async function loadNotificationPrefs(): Promise<NotificationPrefs> {
  const raw = await AsyncStorage.getItem(prefsKey);
  try {
    return { ...defaultNotificationPrefs, ...(raw ? JSON.parse(raw) : null) };
  } catch {
    return defaultNotificationPrefs;
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs) {
  return AsyncStorage.setItem(prefsKey, JSON.stringify(prefs));
}

function permissionStatus(result: NotificationPermissionsStatus) {
  return result.granted || (Notifications && result.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL)
    ? 'granted' : result.status;
}

export async function getNotificationPermissionStatus() {
  return Notifications ? permissionStatus(await Notifications.getPermissionsAsync()) : 'unavailable';
}

export async function requestNotificationPermission() {
  if (!Notifications) return 'unavailable';
  await configureChannels();
  return permissionStatus(await Notifications.requestPermissionsAsync());
}

let reminderSync = Promise.resolve();

export function syncDailyStreakReminder(prefs: NotificationPrefs): Promise<void> {
  const next = reminderSync.then(() => updateDailyReminder(prefs));
  reminderSync = next.catch(() => {});
  return next;
}

async function updateDailyReminder(prefs: NotificationPrefs) {
  if (!Notifications) return;
  await Notifications.cancelScheduledNotificationAsync(dailyId);
  if (!prefs.enabled || !prefs.dailyReminderEnabled || await getNotificationPermissionStatus() !== 'granted') return;
  await configureChannels();
  await Notifications.scheduleNotificationAsync({
    identifier: dailyId,
    content: { title: '每日续火花提醒', body: '记得记录今天的学习。', sound: 'default' },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: prefs.reminderHour,
      minute: prefs.reminderMinute,
      channelId: 'daily-streak',
    },
  });
}

async function sendNotification(title: string, body: string, channelId: string) {
  if (!Notifications) return;
  await configureChannels();
  await Notifications.scheduleNotificationAsync({
    content: { title, body, sound: 'default' },
    trigger: Platform.OS === 'android' ? { channelId } : null,
  });
}

export async function sendPaperReadyNotification(title: string) {
  if (!Notifications) return;
  const prefs = await loadNotificationPrefs();
  if (!prefs.enabled || !prefs.paperReadyEnabled || await getNotificationPermissionStatus() !== 'granted') return;
  await sendNotification('试卷生成完成', title, 'paper-ready');
}

export async function sendTestNotification() {
  if (!Notifications) throw new Error('当前安装包版本暂不支持系统通知，请升级至 v1.2.0 完整安装包');
  if (await getNotificationPermissionStatus() !== 'granted') throw new Error('请先开启系统通知权限');
  await sendNotification('TransPaper', '测试通知发送成功。', 'general');
}
