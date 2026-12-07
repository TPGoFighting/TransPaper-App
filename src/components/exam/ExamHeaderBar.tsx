import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { Star } from 'lucide-react-native';
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import type { ExamMode } from '@/components/exam/NativeExamRunner';
import { PressableScale } from '@/components/motion/PressableScale';
import { EASE_OUT } from '@/components/motion/worklets';
import type { NativeSession } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';
import { scaleFontSize } from '@/theme/typography';

const resultMedallion = require('@/assets/brand3d/b06-result-medallion.jpg');
const twoDigits = (n: number) => String(n).padStart(2, '0');

type ExamAttempt = NonNullable<NativeSession['exam']>;
type HeaderStyles = ReturnType<typeof createStyles>;

const ExamTimer = memo(function ExamTimer({
  durationMinutes, getElapsedSec, style, warningStyle,
}: {
  durationMinutes: number;
  getElapsedSec: () => number;
  style: HeaderStyles['timer'];
  warningStyle: HeaderStyles['timerWarning'];
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const limitSec = Math.max(0, Math.round(durationMinutes * 60));
  const elapsedSec = getElapsedSec();
  const remainingSec = limitSec - elapsedSec;
  const overdue = remainingSec < 0;
  const displaySec = Math.abs(remainingSec);
  const minutes = Math.floor(displaySec / 60);
  const seconds = displaySec % 60;
  const warning = overdue || remainingSec < 300;
  const text = overdue
    ? `超时 +${twoDigits(minutes)}:${twoDigits(seconds)}`
    : `剩余 ${twoDigits(minutes)}:${twoDigits(seconds)}`;
  const a11yLabel = overdue
    ? `已超时 ${minutes} 分 ${seconds} 秒`
    : `剩余 ${minutes} 分 ${seconds} 秒`;
  return (
    <Text numberOfLines={1} style={[style, warning && warningStyle]} accessibilityLabel={a11yLabel}>
      {text}
    </Text>
  );
});

type Props = {
  index: number;
  total: number;
  examMode: boolean;
  reviewing: boolean;
  reviewKind?: 'wrong' | 'starred';
  busy: boolean;
  starred: boolean;
  exam?: ExamAttempt;
  result?: ExamAttempt['result'];
  durationMinutes: number;
  totalPoints: number;
  getElapsedSec: () => number;
  onSwitchMode: (mode: ExamMode) => void;
  onToggleFavorite: () => void;
  onRestartExam: () => void;
};

export const ExamHeaderBar = memo(function ExamHeaderBar({
  index,
  total,
  examMode,
  reviewing,
  reviewKind,
  busy,
  starred,
  exam,
  result,
  durationMinutes,
  totalPoints,
  getElapsedSec,
  onSwitchMode,
  onToggleFavorite,
  onRestartExam,
}: Props) {
  const { colors, fontScale, appFontFamily } = useTheme();
  const styles = useMemo(() => createStyles(colors, fontScale, appFontFamily), [appFontFamily, colors, fontScale]);
  const reduceMotion = useReducedMotion();
  const starScale = useSharedValue(1);

  const starStyle = useAnimatedStyle(() => {
    'worklet';
    return { transform: [{ scale: starScale.get() }] };
  });

  function handleModePress(nextMode: ExamMode) {
    void Haptics.selectionAsync().catch(() => {});
    onSwitchMode(nextMode);
  }

  function handleFavoritePress() {
    void Haptics.selectionAsync().catch(() => {});
    onToggleFavorite();
    if (!reduceMotion) {
      starScale.set(1.16);
      starScale.set(withTiming(1, { duration: 130, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
    }
  }

  return (
    <>
      <View style={styles.top}>
        <Text
          style={styles.positionBadge}
          numberOfLines={1}
          accessibilityLabel={`第 ${index + 1} 题，共 ${total} 题`}>
          {twoDigits(index + 1)}/{twoDigits(total)}
        </Text>
        <View style={styles.modeGroup}>
          <PressableScale
            onPress={() => handleModePress('practice')}
            disabled={busy || !examMode}
            accessibilityState={{ selected: !examMode }}
            style={styles.modeToggle}>
            <Text numberOfLines={1} style={[styles.modeLabel, !examMode && styles.activeMode]}>
              {reviewing ? (reviewKind === 'starred' ? '收藏回顾' : '错题回顾') : '刷题'}
            </Text>
          </PressableScale>
          <PressableScale
            onPress={() => handleModePress('exam')}
            disabled={busy || examMode}
            accessibilityState={{ selected: examMode }}
            style={styles.modeToggle}>
            <Text numberOfLines={1} style={[styles.modeLabel, examMode && styles.activeMode]}>
              模拟考
            </Text>
          </PressableScale>
        </View>
        {examMode && !result && exam && (
          <ExamTimer
            key={exam.startedAt}
            durationMinutes={durationMinutes}
            getElapsedSec={getElapsedSec}
            style={styles.timer}
            warningStyle={styles.timerWarning}
          />
        )}
        <PressableScale
          accessibilityLabel={starred ? '取消收藏此题' : '收藏此题'}
          accessibilityState={{ selected: starred }}
          onPress={handleFavoritePress}
          disabled={busy}
          style={[styles.icon, styles.starButton, starred && styles.starred]}>
          <Animated.View style={starStyle}>
            <Star
              size={17}
              color={starred ? colors.ink : colors.textSecondary}
              fill={starred ? colors.ink : 'none'}
            />
          </Animated.View>
        </PressableScale>
      </View>

      {result && (
        <View style={styles.result}>
          <View style={styles.resultTitleGroup}>
            <View style={styles.resultMedallionFrame}>
              <Image source={resultMedallion} style={styles.medallionImage} contentFit="cover" accessible={false} />
            </View>
            <Text accessibilityRole="header" style={styles.resultHeading}>
              成绩 {result.score} / {result.total ?? totalPoints} 分
            </Text>
          </View>
          <PressableScale
            style={styles.restartButton}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              onRestartExam();
            }}>
            <Text style={styles.restartLabel}>重新模拟</Text>
          </PressableScale>
        </View>
      )}
    </>
  );
});

const createStyles = (colors: ThemeColors, fontScale = 1, appFontFamily?: string) => {
  const fontRule = appFontFamily ? { fontFamily: appFontFamily } : undefined;
  return StyleSheet.create({
    top: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 20,
      paddingVertical: 6,
      backgroundColor: colors.canvas,
      minHeight: 46,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    positionBadge: {
      flexShrink: 1,
      paddingHorizontal: 10,
      paddingVertical: 5,
      backgroundColor: colors.surfaceSubtle,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      color: colors.ink,
      borderRadius: 999,
      overflow: 'hidden',
      fontSize: scaleFontSize(11.5, fontScale),
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
      ...fontRule,
    },
    modeGroup: {
      flexDirection: 'row',
      flexShrink: 1,
      backgroundColor: colors.surfaceSubtle,
      borderRadius: 999,
      padding: 3,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    modeToggle: {
      flexShrink: 1,
      minWidth: 50,
      minHeight: 30,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
      overflow: 'hidden',
    },
    modeLabel: {
      color: colors.textSecondary,
      fontSize: scaleFontSize(12, fontScale),
      fontWeight: '600',
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: 999,
      overflow: 'hidden',
      ...fontRule,
    },
    activeMode: {
      color: colors.blueText,
      backgroundColor: colors.blueSoft,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.blueBorder,
    },
    timer: {
      flexShrink: 1,
      color: colors.ink,
      fontSize: scaleFontSize(11.5, fontScale),
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
      ...fontRule,
    },
    timerWarning: {
      color: colors.redText,
    },
    icon: {
      width: 34,
      height: 34,
      minWidth: 34,
      minHeight: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 17,
      overflow: 'hidden',
    },
    starButton: {
      marginLeft: 'auto',
    },
    starred: {
      backgroundColor: colors.surfaceSubtle,
    },
    result: {
      marginHorizontal: 20,
      marginTop: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 16,
      borderCurve: 'continuous',
      backgroundColor: colors.surfaceSubtle,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    resultTitleGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexShrink: 1,
    },
    resultMedallionFrame: {
      width: 36,
      height: 36,
      borderRadius: 18,
      overflow: 'hidden',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    medallionImage: {
      width: '100%',
      height: '100%',
    },
    resultHeading: {
      color: colors.ink,
      fontSize: scaleFontSize(16.5, fontScale),
      fontWeight: '700',
      letterSpacing: -0.25,
      fontVariant: ['tabular-nums'],
      ...fontRule,
    },
    restartButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      justifyContent: 'center',
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    restartLabel: {
      flexShrink: 1,
      fontSize: scaleFontSize(12.5, fontScale),
      fontWeight: '600',
      color: colors.ink,
      ...fontRule,
    },
  });
};
