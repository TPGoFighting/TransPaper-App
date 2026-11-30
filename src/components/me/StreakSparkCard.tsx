import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { Check, Flame } from 'lucide-react-native';
import { useFocusEffect } from 'expo-router';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import Animated, {
  ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { SparkFlameArt } from '@/components/illustrations/AcademicArtwork';
import { useToast } from '@/components/motion/ToastHost';
import { EASE_OUT } from '@/components/motion/worklets';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardTitle } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/context/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

const key = '@tpaper/local-checkin';
type Checkin = { date: string; userId?: string; synced?: boolean };
const sparkIndices = [0, 1, 2, 3, 4, 5];
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];

function localDate(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-');
}

function Spark({ index, progress, color }: { index: number; progress: SharedValue<number>; color: string }) {
  const angle = index * Math.PI / 3 - Math.PI / 2;
  const dx = Math.cos(angle) * 37;
  const dy = Math.sin(angle) * 37;
  const motion = useAnimatedStyle(() => {
    const value = progress.get();
    return {
      opacity: value > 0 ? (1 - value) : 0,
      transform: [{ translateX: dx * value }, { translateY: dy * value }, { scale: 1 - value * 0.55 }],
    };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: 5, height: 5, borderRadius: 3, backgroundColor: color }, motion]} />;
}

export function StreakSparkCard() {
  const { colors } = useTheme();
  const { session, authedFetch } = useAuth();
  const { showToast } = useToast();
  const userId = session?.user.id;
  const activeAccount = useRef(userId);
  useLayoutEffect(() => { activeAccount.current = userId; }, [userId]);
  const [today, setToday] = useState(() => new Date());
  const [entries, setEntries] = useState<Checkin[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const work = useRef(Promise.resolve());
  const syncWork = useRef(Promise.resolve());
  const pressing = useRef(false);
  const reduced = useReducedMotion();
  const burst = useSharedValue(0);
  const ignition = useSharedValue(1);

  const sync = useCallback(async () => {
    if (!userId || activeAccount.current !== userId) return;
    const raw = await AsyncStorage.getItem(key);
    const next = (raw ? JSON.parse(raw) : []) as Checkin[];
    const resolvedDates = new Set<string>();

    try {
      const response = await authedFetch('/api/me/checkin');
      if (response.ok) {
        const result = await response.json();
        const dates = result.dates ?? result.checkins;
        if (result.success !== false && Array.isArray(dates)) {
          for (const record of dates) {
            const date = typeof record === 'string' ? record : record?.date;
            if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
            const existing = next.findIndex((entry) => entry.date === date && (!entry.userId || entry.userId === userId));
            if (existing === -1) next.push({ date, userId, synced: true });
            else if (!next[existing].synced) next[existing] = { date, userId, synced: true };
            else continue;
            resolvedDates.add(date);
          }
        }
      }
    } catch {
      return;
    }
    for (let index = next.length - 1; index >= 0; index -= 1) {
      if (activeAccount.current !== userId) break;
      const entry = next[index];
      if (entry.synced || (entry.userId && entry.userId !== userId)) continue;
      try {
        const response = await authedFetch('/api/me/checkin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ date: entry.date }),
        });
        if (!response.ok || (await response.json().catch(() => null))?.success === false) {
          if (response.status === 400 || response.status === 422) continue;
          break;
        }
        next[index] = { ...entry, userId, synced: true };
        resolvedDates.add(entry.date);
      } catch {
        break;
      }
    }
    if (resolvedDates.size) {
      const write = work.current.then(async () => {
        const currentRaw = await AsyncStorage.getItem(key);
        const current = (currentRaw ? JSON.parse(currentRaw) : []) as Checkin[];
        const merged = current.filter((entry) => !resolvedDates.has(entry.date) || (entry.userId && entry.userId !== userId));
        for (const date of resolvedDates) merged.push({ date, userId, synced: true });
        await AsyncStorage.setItem(key, JSON.stringify(merged));
        setEntries(merged);
      });
      work.current = write.catch(() => {});
      await write;
    }
  }, [authedFetch, userId]);

  const refresh = useCallback(() => {
    setToday(new Date());
    const read = work.current.then(async () => {
      const raw = await AsyncStorage.getItem(key);
      const stored = (raw ? JSON.parse(raw) : []) as Checkin[];
      setEntries(stored);
      setLoaded(true);
      syncWork.current = syncWork.current.then(sync).catch(() => {});
    });
    work.current = read.catch(() => { setLoaded(true); });
  }, [sync]);

  useFocusEffect(useCallback(() => {
    refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    const timer = setInterval(() => setToday(new Date()), 60_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [refresh]));

  const dateKey = localDate(today);
  const dates = new Set(entries.filter((entry) => !entry.userId || entry.userId === userId).map((entry) => entry.date));
  const lit = dates.has(dateKey);
  const weekOffset = (today.getDay() + 6) % 7;
  const week = weekdays.map((label, index) => {
    const date = localDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - weekOffset + index));
    return { date, label, checked: dates.has(date), future: index > weekOffset };
  });
  const streakDay = new Date(today);
  if (!lit) streakDay.setDate(streakDay.getDate() - 1);
  let streak = 0;
  while (dates.has(localDate(streakDay))) {
    streak += 1;
    streakDay.setDate(streakDay.getDate() - 1);
  }

  function checkIn() {
    if (!loaded || lit || pressing.current) return;
    pressing.current = true;
    setSaving(true);
    const date = localDate(new Date());
    const write = work.current.then(async () => {
      const raw = await AsyncStorage.getItem(key);
      const stored = (raw ? JSON.parse(raw) : []) as Checkin[];
      if (stored.some((entry) => entry.date === date && (!entry.userId || entry.userId === userId))) return;
      const next = [...stored, { date, userId }];
      await AsyncStorage.setItem(key, JSON.stringify(next));
      setToday(new Date());
      setEntries(next);
      if (!reduced) {
        burst.set(0);
        burst.set(withTiming(1, { duration: 280, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
        ignition.set(withSequence(
          withTiming(1.12, { duration: 120, easing: EASE_OUT, reduceMotion: ReduceMotion.System }),
          withTiming(1, { duration: 160, easing: EASE_OUT, reduceMotion: ReduceMotion.System }),
        ));
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    });
    const committed = write.catch(() => showToast('无法保存今日火花，请重试', 'error')).finally(() => {
      pressing.current = false;
      setSaving(false);
    });
    work.current = committed;
    void committed.then(refresh);
  }

  const flameMotion = useAnimatedStyle(() => ({ transform: [{ scale: ignition.get() }] }));
  return (
    <Card className="rounded-3xl border-orange-border">
      <CardTitle>学习火花</CardTitle>
      <View className="flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <View className="min-w-0 max-w-full shrink flex-row items-center gap-2">
          <View className="size-14 shrink-0 items-center justify-center" accessible={false}>
            <Animated.View style={flameMotion}>
              <SparkFlameArt size={56} />
            </Animated.View>
            {!reduced && sparkIndices.map((index) => <Spark key={index} index={index} progress={burst} color={colors.orange} />)}
          </View>
          <View accessibilityLiveRegion="polite" className="min-w-0 shrink flex-row flex-wrap items-baseline gap-x-1">
            <Text className="text-sm font-semibold text-text-secondary">连续学习</Text>
            <Text className="text-4xl font-extrabold tabular-nums">{loaded ? streak : '—'}</Text>
            <Text className="text-sm font-semibold text-text-secondary">天</Text>
          </View>
        </View>
        <Badge variant={lit ? 'orange' : 'secondary'} className="ml-auto self-center rounded-full">
          {lit && <Check size={12} color={colors.orange} />}
          <Text>{lit ? '今日已点亮' : loaded ? '今日待打卡' : '读取中'}</Text>
        </Badge>
      </View>
      <View className="gap-2">
        <Text className="text-sm font-semibold text-text-secondary">本周 · {week.filter(({ checked, future }) => checked && !future).length} 天</Text>
        <View className="flex-row gap-1">
          {week.map(({ date, label, checked, future }) => (
            <View accessible key={date} accessibilityLabel={`${date}，${date === dateKey ? '今天，' : ''}${checked ? '已打卡' : future ? '未到' : '未打卡'}`}
              className={`min-h-11 min-w-0 flex-1 basis-0 items-center justify-center gap-0.5 rounded-lg border py-1 ${checked ? 'bg-orange-soft' : 'bg-surface-subtle'} ${date === dateKey ? 'border-orange-border' : 'border-transparent'}`}>
              <Text className={`text-xs font-semibold ${checked ? 'text-orange' : 'text-text-secondary'}`}>{label}</Text>
              <View className="size-3.5 items-center justify-center">
                {checked ? <Check size={14} color={colors.orange} /> : <View className="size-1.5 rounded-full bg-border" />}
              </View>
            </View>
          ))}
        </View>
      </View>
      <Button variant="outline" size="default" className={`h-auto min-h-11 py-2 ${lit ? 'border-green-border bg-green-soft opacity-100' : 'border-orange-border bg-orange-soft'}`}
        disabled={!loaded || lit || saving} onPress={checkIn}>
        {lit ? <Check size={18} color={colors.green} /> : <Flame size={18} color={colors.orange} />}
        <Text className={lit ? 'text-green' : 'text-orange'}>{lit ? '今日火花已点亮' : saving ? '打卡中…' : '点亮今日火花'}</Text>
      </Button>
    </Card>
  );
}
