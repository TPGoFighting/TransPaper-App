import AsyncStorage from '@react-native-async-storage/async-storage';

export const CHECKIN_STORAGE_KEY = '@tpaper/local-checkin';
export type CheckinEntry = { date: string; userId?: string; synced?: boolean };

let checkinQueue = Promise.resolve();

export function localDate(date = new Date()): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
}

export function recordLocalCheckinToday(userId?: string): Promise<boolean> {
  const run = checkinQueue.then(async () => {
    const date = localDate(new Date());
    const raw = await AsyncStorage.getItem(CHECKIN_STORAGE_KEY);
    let stored: CheckinEntry[] = [];
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) stored = parsed as CheckinEntry[];
      } catch {
        stored = [];
      }
    }
    if (stored.some((entry) => entry.date === date && (!entry.userId || entry.userId === userId))) {
      return false;
    }
    const next: CheckinEntry[] = [...stored, { date, userId }];
    await AsyncStorage.setItem(CHECKIN_STORAGE_KEY, JSON.stringify(next));
    return true;
  });
  checkinQueue = run.then(() => undefined, () => undefined);
  return run;
}
