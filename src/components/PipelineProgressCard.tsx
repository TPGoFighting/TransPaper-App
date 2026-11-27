import * as Haptics from 'expo-haptics';
import { ArrowRight, Check, Circle } from 'lucide-react-native';
import { useMemo, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import type { JobState } from '@/api/tpaper';
import { PaperScanStage } from '@/components/motion/PaperScanStage';
import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import { radii, spacing, type ThemeColors } from '@/theme/tokens';

const stages = ['文档摄入', '考点与解析', '交互构建', '质量审计', '发布就绪'];
const stageByStatus: Record<Exclude<JobState['status'], 'failed'>, number> = {
  uploaded: 0,
  parsing: 0,
  understanding: 1,
  designing: 2,
  generating: 2,
  verifying: 3,
  repairing: 3,
  ready: 4,
};

type PipelineProgressCardProps = {
  job: Pick<JobState, 'status' | 'progressPercent' | 'liveActivity'> | null;
  paused?: boolean;
  onStart?: () => void;
  onReset: () => void;
};

export function PipelineProgressCard({ job, paused = false, onStart, onReset }: PipelineProgressCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const status = job?.status ?? 'uploaded';
  const ready = status === 'ready';
  const running = !ready && status !== 'failed';
  const generating = running && !paused;
  const stage = status === 'failed' ? 0 : stageByStatus[status];
  const percent = ready ? 100 : Math.min(100, Math.max(0, job?.progressPercent ?? 0));
  const reduced = useReducedMotion();
  const progress = useSharedValue(percent);
  const trackWidth = useSharedValue(0);
  const sweep = useSharedValue(0);
  const ripple = useSharedValue(0);
  const previousStage = useRef(stage);
  const [startedAt] = useState(Date.now);
  const [elapsed, setElapsed] = useState(0);
  const minutes = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const seconds = String(elapsed % 60).padStart(2, '0');

  useEffect(() => {
    if (!running) return;
    const tick = () => setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [running, startedAt]);

  useEffect(() => {
    if (stage > previousStage.current) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    previousStage.current = stage;
  }, [stage]);

  useEffect(() => {
    if (!generating || reduced) return;
    sweep.set(withRepeat(withTiming(1, { duration: 1800, easing: Easing.linear }), -1));
    return () => {
      cancelAnimation(sweep);
      sweep.set(0);
    };
  }, [generating, reduced, sweep]);

  useEffect(() => {
    if (!generating || reduced) return;
    ripple.set(withRepeat(withTiming(1, { duration: 1350 }), -1));
    return () => {
      cancelAnimation(ripple);
      ripple.set(0);
    };
  }, [generating, reduced, ripple, stage]);

  useEffect(() => {
    progress.set(
      reduced
        ? percent
        : withTiming(percent, {
            duration: 250,
            easing: Easing.linear,
            reduceMotion: ReduceMotion.System,
          }),
    );
    return () => cancelAnimation(progress);
  }, [percent, progress, reduced]);

  const fill = useAnimatedStyle(() => ({ width: `${progress.get()}%` }));
  const highlight = useAnimatedStyle(() => ({
    transform: [{ translateX: sweep.get() * (trackWidth.get() * progress.get() / 100 + 32) - 32 }],
  }));
  const radar = useAnimatedStyle(() => ({
    opacity: 0.45 * (1 - ripple.get()),
    transform: [{ scale: 1 + 1.1 * ripple.get() }],
  }));
  const title = ready ? '试卷已就绪' : paused ? '进度查询已暂停' : status === 'failed' ? '试卷生成失败' : '正在生成试卷';

  return (
    <View style={styles.card}>
      <PaperScanStage status={status} ready={ready} />
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <Text accessibilityLabel={`已用时 ${minutes} 分 ${seconds} 秒`} style={styles.timer}>{minutes}:{seconds}</Text>
        <Text style={styles.pill}>{Math.round(percent)}%</Text>
      </View>
      {job?.liveActivity ? <Text style={styles.activity}>{job.liveActivity}</Text> : null}
      <View
        style={styles.track}
        onLayout={(event) => trackWidth.set(event.nativeEvent.layout.width)}
        accessibilityRole="progressbar"
        accessibilityLabel="试卷生成进度"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(percent) }}>
        <Animated.View style={[styles.fill, fill]}>
          {generating && !reduced && <Animated.View style={[styles.highlight, highlight]} />}
        </Animated.View>
      </View>

      <View>
        {stages.map((label, index) => {
          const done = ready || index < stage;
          const active = generating && index === stage;
          const nextDone = ready || index + 1 < stage;
          const nextActive = generating && index + 1 === stage;
          return (
            <View key={label} style={styles.stage}>
              {active && <View style={[StyleSheet.absoluteFill, styles.activeRow]} />}
              <View style={styles.nodeColumn}>
                {index > 0 && <View style={[styles.connectorTop, done ? styles.completeLine : active && styles.activeLine]} />}
                {index < stages.length - 1 && (
                  <View style={[styles.connectorBottom, nextDone ? styles.completeLine : nextActive && styles.activeLine]} />
                )}
                <View style={[styles.node, active && styles.activeNode]}>
                  {done ? <Check color={colors.green} size={15} /> : active ? (
                    <>
                      {!reduced && <Animated.View style={[styles.radar, radar]} />}
                      <View style={styles.dot} />
                    </>
                  ) : <Circle color={colors.border} size={13} />}
                </View>
              </View>
              <View style={styles.stageLabel}>
                <Text style={[styles.label, active && styles.activeLabel]}>{label}</Text>
              </View>
            </View>
          );
        })}
      </View>

      {ready && onStart && (
        <View style={styles.actions}>
          <PressableScale onPress={onStart} style={styles.startButton}>
            <View style={styles.primary}>
              <Text style={styles.primaryText}>开始答题</Text>
              <ArrowRight color={colors.onPrimary} size={17} />
            </View>
          </PressableScale>
          <PressableScale onPress={onReset}>
            <View style={styles.secondary}>
              <Text style={styles.secondaryText}>再转一份</Text>
            </View>
          </PressableScale>
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    gap: 14,
    padding: 18,
  },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.blueSurface },
  fill: {
    position: 'absolute', left: 0, top: 0, bottom: 0,
    borderRadius: 3, backgroundColor: colors.blueAccent, overflow: 'hidden',
  },
  highlight: {
    width: 32, height: 6, borderRadius: 3,
    backgroundColor: colors.blueSurface,
  },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  title: { flexGrow: 1, flexShrink: 1, color: colors.ink, fontSize: 19, fontWeight: '700' },
  timer: { color: colors.textSecondary, fontSize: 13, fontVariant: ['tabular-nums'] },
  pill: {
    color: colors.blueAccent, backgroundColor: colors.blueSoft, borderRadius: radii.pill,
    paddingVertical: 4, paddingHorizontal: 9, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'],
  },
  activity: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  stage: { flexDirection: 'row', alignItems: 'stretch', gap: 7 },
  nodeColumn: { width: 28, justifyContent: 'center', alignItems: 'center' },
  node: {
    width: 17, height: 17, borderRadius: 9, backgroundColor: colors.surface,
    alignItems: 'center', justifyContent: 'center',
  },
  connectorTop: { position: 'absolute', top: 0, bottom: '50%', width: 2, backgroundColor: colors.border },
  connectorBottom: { position: 'absolute', top: '50%', bottom: 0, width: 2, backgroundColor: colors.border },
  completeLine: { backgroundColor: colors.green },
  activeLine: { backgroundColor: colors.blueAccent },
  dot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.blueAccent },
  radar: { position: 'absolute', width: 11, height: 11, borderRadius: 6, backgroundColor: colors.blueAccent },
  stageLabel: {
    flex: 1, minHeight: 34, justifyContent: 'center', paddingHorizontal: 9,
    paddingVertical: 5,
  },
  activeRow: { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder, borderRadius: radii.pill, borderWidth: 1 },
  activeNode: { backgroundColor: colors.blueSoft },
  label: { color: colors.textSecondary, fontSize: 14 },
  activeLabel: { color: colors.blueAccent, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  startButton: { flexGrow: 1 },
  primary: {
    minHeight: 48,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingHorizontal: 14,
  },
  primaryText: { color: colors.onPrimary, fontWeight: '700' },
  secondary: {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: 14,
  },
  secondaryText: { color: colors.ink, fontWeight: '600' },
});
