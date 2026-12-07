import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { Check, Flame } from 'lucide-react-native';
import { useFocusEffect } from 'expo-router';
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { DragSheet } from '@/components/motion/DragSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { EASE_OUT } from '@/components/motion/worklets';
import { Button } from '@/components/ui/Button';
import { DirectoryRow } from '@/components/ui/DirectoryRow';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/context/AuthProvider';
import { CHECKIN_STORAGE_KEY, localDate, type CheckinEntry } from '@/storage/checkin-helper';
import { loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

const sparkIndices = [0, 1, 2, 3, 4, 5];
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];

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

export function StreakSparkCard({
  icon,
  isLast = false,
  insetDivider = false,
}: {
  icon?: ReactNode;
  isLast?: boolean;
  insetDivider?: boolean;
} = {}) {
  const { colors } = useTheme();
  const { session, authedFetch } = useAuth();
  const { showToast } = useToast();
  const userId = session?.user.id;
  const activeAccount = useRef(userId);
  useLayoutEffect(() => { activeAccount.current = userId; }, [userId]);
  const [open, setOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>();
  const close = useCallback(() => setOpen(false), []);
  const [today, setToday] = useState(() => new Date());
  const [entries, setEntries] = useState<CheckinEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [studySummary, setStudySummary] = useState({ answered: 0, papers: 0, wrong: 0, weekExams: 0 });
  const work = useRef(Promise.resolve());
  const syncWork = useRef(Promise.resolve());
  const pressing = useRef(false);
  const reduced = useReducedMotion();
  const burst = useSharedValue(0);
  const ignition = useSharedValue(1);

  const sync = useCallback(async () => {
    if (!userId || activeAccount.current !== userId) return;
    const raw = await AsyncStorage.getItem(CHECKIN_STORAGE_KEY);
    const next = (raw ? JSON.parse(raw) : []) as CheckinEntry[];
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
        const currentRaw = await AsyncStorage.getItem(CHECKIN_STORAGE_KEY);
        const current = (currentRaw ? JSON.parse(currentRaw) : []) as CheckinEntry[];
        const merged = current.filter((entry) => !resolvedDates.has(entry.date) || (entry.userId && entry.userId !== userId));
        for (const date of resolvedDates) merged.push({ date, userId, synced: true });
        await AsyncStorage.setItem(CHECKIN_STORAGE_KEY, JSON.stringify(merged));
        setEntries(merged);
      });
      work.current = write.catch(() => {});
      await write;
    }
  }, [authedFetch, userId]);

  const refresh = useCallback(() => {
    setToday(new Date());
    const read = work.current.then(async () => {
      const raw = await AsyncStorage.getItem(CHECKIN_STORAGE_KEY);
      const stored = (raw ? JSON.parse(raw) : []) as CheckinEntry[];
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
      const raw = await AsyncStorage.getItem(CHECKIN_STORAGE_KEY);
      const stored = (raw ? JSON.parse(raw) : []) as CheckinEntry[];
      if (stored.some((entry) => entry.date === date && (!entry.userId || entry.userId === userId))) return;
      const next = [...stored, { date, userId }];
      await AsyncStorage.setItem(CHECKIN_STORAGE_KEY, JSON.stringify(next));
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
  const selectedDay = week.find(({ date }) => date === selectedDate);
  const streakText = loaded ? `已连续 ${streak} 天${lit ? ' · 今日已点亮' : ''}` : '加载中';
  const loadSummary = useCallback(() => {
    void loadRecentPapers().then(async (recent) => {
      const progress = await loadPaperProgressSummary(recent.map(({ id }) => id), { includeExamDates: true });
      const values = Object.values(progress);
      const now = new Date();
      const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7).getTime();
      setStudySummary({
        answered: values.reduce((sum, item) => sum + item.answered, 0),
        papers: recent.length,
        wrong: values.reduce((sum, item) => sum + item.wrong, 0),
        weekExams: values.filter(({ lastExamAt }) => lastExamAt && lastExamAt >= weekStart).length,
      });
    }).catch(() => {});
  }, []);

  return (
    <>
      <DirectoryRow
        label="连续学习"
        detail={streakText}
        expanded={open}
        icon={icon}
        isLast={isLast}
        insetDivider={insetDivider}
        onPress={() => {
          void Haptics.selectionAsync().catch(() => {});
          setSelectedDate(undefined);
          loadSummary();
          setOpen(true);
        }}
      />
      <DragSheet visible={open} title="连续学习" height={378} onClose={close}>
        <ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
          <View style={styles.flame} accessible={false}>
            <Animated.View style={flameMotion}>
              <Flame
                size={34}
                color={lit ? colors.orange : colors.textSecondary}
                fill={lit ? colors.orange : 'none'}
                strokeWidth={1.7}
              />
            </Animated.View>
            {!reduced && sparkIndices.map((index) => <Spark key={index} index={index} progress={burst} color={colors.orange} />)}
          </View>
          <Text className="text-center text-sm text-text-secondary tabular-nums" accessibilityLiveRegion="polite">
            {selectedDay
              ? `${selectedDay.date} · ${selectedDay.checked ? '已打卡' : selectedDay.future ? '未到' : '未打卡'}`
              : streakText}
          </Text>
          <View className="flex-row gap-1.5">
            {week.map(({ date, label, checked, future }) => {
              const isFocused = date === selectedDate || (!selectedDate && date === dateKey);
              return (
                <PressableScale
                  key={date}
                  accessibilityState={{ selected: date === selectedDate }}
                  accessibilityLabel={`${date}，${date === dateKey ? '今天，' : ''}${checked ? '已打卡' : future ? '未到' : '未打卡'}`}
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {});
                    setSelectedDate(date);
                  }}
                  style={[
                    styles.day,
                    {
                      backgroundColor: checked ? colors.surface : colors.surfaceSubtle,
                      borderColor: isFocused ? colors.ink : colors.border,
                      borderWidth: isFocused ? 1.5 : StyleSheet.hairlineWidth,
                    },
                  ]}>
                  <Text
                    style={{
                      color: checked || isFocused ? colors.ink : colors.textSecondary,
                      fontSize: 12,
                      fontWeight: checked || isFocused ? '600' : '500',
                    }}>
                    {label}
                  </Text>
                  <View className="size-3.5 items-center justify-center">
                    {checked ? <Check size={13} color={colors.orange} strokeWidth={2.5} /> : <View className="size-1.5 rounded-full bg-border" />}
                  </View>
                </PressableScale>
              );
            })}
          </View>
          {lit ? (
            <View
              className="min-h-[46px] flex-row items-center justify-center gap-2 rounded-full bg-surface-subtle"
              style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
              <Check size={16} color={colors.ink} strokeWidth={2.2} />
              <Text accessibilityLiveRegion="polite" className="font-semibold text-ink">今日已点亮</Text>
            </View>
          ) : (
            <Button
              className="min-h-[46px] rounded-full"
              disabled={!loaded || saving}
              onPress={checkIn}>
              <Text>{saving ? '打卡中…' : '点亮今日火花'}</Text>
            </Button>
          )}
          <View className="items-center gap-0.5 pt-1">
            <Text className="text-xs text-text-secondary tabular-nums">
              已练 {studySummary.answered} 题 · {studySummary.papers} 份试卷 · {studySummary.wrong} 道错题
            </Text>
            {studySummary.weekExams > 0 && (
              <Text className="text-xs text-text-secondary tabular-nums">本周完成 {studySummary.weekExams} 份考试</Text>
            )}
          </View>
        </ScrollView>
      </DragSheet>
    </>
  );
}

const styles = StyleSheet.create({
  sheetContent: { paddingHorizontal: 24, paddingBottom: 16, gap: 14 },
  flame: { width: 62, height: 62, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  day: { flex: 1, flexBasis: 0, minWidth: 0, minHeight: 50, alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: 14, borderCurve: 'continuous' },
});
