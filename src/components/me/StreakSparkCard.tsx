import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, Path, LinearGradient, Stop } from 'react-native-svg';

import { useToast } from '@/components/motion/ToastHost';
import { EASE_OUT } from '@/components/motion/worklets';
import { useAuth } from '@/context/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

import { ActionButton, useAccountStyles } from './AccountUI';

const key = '@tpaper/local-checkin';
type Checkin = { date: string; userId?: string; synced?: boolean };
const sparkIndices = [0, 1, 2, 3, 4, 5];
const weekdays = ['日', '一', '二', '三', '四', '五', '六'];

function localDate(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-');
}

function Flame({ lit, size }: { lit: boolean; size: number }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessible={false}>
      <Defs>
        <LinearGradient id="flame" x1="0%" y1="0%" x2="80%" y2="100%">
          <Stop offset="0%" stopColor={lit ? '#FCD34D' : colors.border} />
          <Stop offset="100%" stopColor={lit ? '#F97316' : colors.textMuted} />
        </LinearGradient>
      </Defs>
      <Path fill="url(#flame)" d="M34 3c3 13 15 15 18 27l2-6c7 10 5 24-4 31-9 8-25 8-34 0-10-8-10-22-2-33l4 8C20 17 30 14 34 3Z" />
      <Path fill={lit ? '#FFF2B5' : colors.surfaceSubtle} d="M33 28c1 9 11 12 11 21 0 6-5 11-12 11s-12-5-12-11c0-5 4-10 6-12l2 6c1-6 4-10 5-15Z" />
      <Path fill={lit ? '#FFFFFF' : colors.border} d="M32 45c3 5 5 7 5 10a5 5 0 1 1-10 0c0-3 3-7 5-10Z" />
    </Svg>
  );
}

function Spark({ index, progress }: { index: number; progress: SharedValue<number> }) {
  const angle = index * Math.PI / 3 - Math.PI / 2;
  const dx = Math.cos(angle) * 51;
  const dy = Math.sin(angle) * 51;
  const motion = useAnimatedStyle(() => {
    const value = progress.get();
    return {
      opacity: value > 0 ? (1 - value) : 0,
      transform: [{ translateX: dx * value }, { translateY: dy * value }, { scale: 1 - value * 0.55 }],
    };
  });
  return <Animated.View pointerEvents="none" style={[layout.spark, motion]} />;
}

export function StreakSparkCard() {
  const styles = useAccountStyles();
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
  const glow = useSharedValue(0.24);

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
  const lit = entries.some((entry) => entry.date === dateKey && (!entry.userId || entry.userId === userId));
  const lastSeven = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + index);
    const date = localDate(day);
    return { day, date, lit: entries.some((entry) => entry.date === date && (!entry.userId || entry.userId === userId)) };
  });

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
        burst.set(withTiming(1, { duration: 440, easing: EASE_OUT }));
        ignition.set(withSequence(withTiming(1.18, { duration: 130 }), withTiming(1, { duration: 280, easing: EASE_OUT })));
        glow.set(withRepeat(withSequence(withTiming(0.65, { duration: 350 }), withTiming(0.24, { duration: 650 })), 3));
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
  const glowMotion = useAnimatedStyle(() => ({ opacity: glow.get() }));
  return (
    <View style={[styles.card, { borderColor: colors.orangeBorder }]}>
      <View style={styles.row}>
        <View style={layout.flame}>
          {lit && <Animated.View style={[layout.glow, { backgroundColor: colors.orange }, glowMotion]} />}
          <Animated.View style={flameMotion}><Flame size={64} lit={lit} /></Animated.View>
          {!reduced && sparkIndices.map((index) => <Spark key={index} index={index} progress={burst} />)}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.heading}>学习火花</Text>
          <Text style={styles.body}>近 7 天已点亮 {lastSeven.filter((day) => day.lit).length} 天</Text>
        </View>
      </View>
      <View style={layout.calendar}>
        {lastSeven.map((day) => (
          <View accessible key={day.date} accessibilityLabel={`${day.date}，${day.lit ? '已点亮' : '未点亮'}`}
            style={[layout.day, {
              backgroundColor: day.lit ? colors.orangeSoft : colors.surfaceSubtle,
              borderColor: day.date === dateKey ? colors.orangeBorder : 'transparent',
            }]}>
            <Text style={{ color: day.lit ? colors.orange : colors.textSecondary, fontSize: 12 }}>{weekdays[day.day.getDay()]}</Text>
            <Flame size={17} lit={day.lit} />
          </View>
        ))}
      </View>
      <ActionButton secondary={lit} label={lit ? '今日已续火花' : '点亮今日火花'} disabled={!loaded || lit || saving} onPress={checkIn} />
    </View>
  );
}

const layout = StyleSheet.create({
  flame: { width: 82, height: 72, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', width: 63, height: 63, borderRadius: 32 },
  spark: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: '#FB923C' },
  calendar: { flexDirection: 'row', gap: 4 },
  day: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 8, borderWidth: 1 },
});
