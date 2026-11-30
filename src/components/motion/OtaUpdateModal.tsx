import { ArrowDownToLine, CircleAlert, CircleCheck } from 'lucide-react-native';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardTitle } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import type { OtaStatus } from '@/hooks/useOtaUpdate';
import { useTheme } from '@/theme/ThemeProvider';
import { EASE_OUT } from './worklets';

const copy = {
  available: {
    title: '发现新版本',
    description: '下载完成后，TransPaper 会重启。',
    primary: '立即更新并重启',
  },
  downloading: {
    title: '正在下载新版本',
    description: '下载完成后可应用更新。',
    primary: '正在下载…',
  },
  ready: {
    title: '新版本已就绪',
    description: '重启 TransPaper 即可应用更新。',
    primary: '立即重启更新',
  },
  error: {
    title: '更新失败',
    description: '请稍后再试。',
    primary: '重试',
  },
};

type Props = {
  status: OtaStatus;
  progress: number;
  errorMessage: string;
  onConfirm: () => Promise<void>;
  onDismiss: () => void;
};

const dialogTiming = { duration: 180, easing: EASE_OUT, reduceMotion: ReduceMotion.System };

export function UpdateDialog({ visible, onDismiss, children }: { visible: boolean; onDismiss: () => void; children: ReactNode }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.96);
  const [presented, setPresented] = useState(visible);
  const active = useRef(visible);
  useLayoutEffect(() => { active.current = visible; }, [visible]);
  if (visible && !presented) setPresented(true);

  const finishExit = useCallback(() => {
    if (!active.current) setPresented(false);
  }, []);

  useEffect(() => {
    if (!presented) return;
    if (visible) {
      opacity.set(reduced ? 1 : withTiming(1, dialogTiming));
      scale.set(reduced ? 1 : withSpring(1, { duration: 300, dampingRatio: 1, reduceMotion: ReduceMotion.System }));
    } else if (reduced) {
      opacity.set(0);
      finishExit();
    } else {
      scale.set(withTiming(0.96, dialogTiming));
      opacity.set(withTiming(0, dialogTiming, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(finishExit);
      }));
    }
    return () => {
      cancelAnimation(opacity);
      cancelAnimation(scale);
    };
  }, [finishExit, opacity, presented, reduced, scale, visible]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const zoom = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <Modal transparent animationType="none" statusBarTranslucent visible={presented} onRequestClose={visible ? onDismiss : () => undefined}>
      <Animated.View style={[styles.screen, fade]}>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} />
        <SafeAreaView style={styles.screen}>
          <ScrollView contentContainerClassName="grow items-center justify-center px-6 py-5" style={styles.screen}>
            <Animated.View accessibilityViewIsModal pointerEvents={visible ? 'auto' : 'none'} style={[styles.frame, zoom]}>
              <Card className="rounded-3xl px-5 py-5 shadow-sm">{children}</Card>
            </Animated.View>
          </ScrollView>
        </SafeAreaView>
      </Animated.View>
    </Modal>
  );
}

export function OtaUpdateModal({ status, progress, errorMessage, onConfirm, onDismiss }: Props) {
  const { colors } = useTheme();
  const visible = status !== 'idle';
  const [lastStatus, setLastStatus] = useState<Exclude<OtaStatus, 'idle'>>('available');
  if (status !== 'idle' && status !== lastStatus) setLastStatus(status);
  const downloading = status === 'downloading';
  const ready = status === 'ready';
  const content = copy[lastStatus];
  const Icon = lastStatus === 'error' ? CircleAlert : lastStatus === 'ready' ? CircleCheck : ArrowDownToLine;
  const reduced = useReducedMotion();
  const fill = useSharedValue(0);
  const trackWidth = useSharedValue(0);
  const shimmer = useSharedValue(-1);
  const [estimatedPercent, setEstimatedPercent] = useState(1);
  const displayPercent = ready ? 100 : progress > 0 ? Math.min(100, Math.round(progress * 100)) : estimatedPercent;

  useEffect(() => {
    if (!downloading || progress > 0) return;
    const startedAt = Date.now();
    const reset = setTimeout(() => setEstimatedPercent(1), 0);
    const timer = setInterval(() => {
      const elapsedSec = (Date.now() - startedAt) / 1000;
      const simulated = Math.min(99, Math.max(1, Math.floor(99 * (1 - Math.exp(-elapsedSec / 22)))));
      setEstimatedPercent(simulated);
    }, 250);
    return () => {
      clearTimeout(reset);
      clearInterval(timer);
    };
  }, [downloading, progress]);

  useEffect(() => {
    if (!visible) return;
    const target = downloading ? displayPercent : ready ? 100 : 0;
    fill.set(downloading && !reduced ? withTiming(target, { duration: 300, easing: EASE_OUT, reduceMotion: ReduceMotion.System }) : target);
    return () => cancelAnimation(fill);
  }, [displayPercent, downloading, fill, ready, reduced, visible]);

  useEffect(() => {
    if (!downloading || reduced) {
      cancelAnimation(shimmer);
      shimmer.set(-1);
      return;
    }
    shimmer.set(-1);
    shimmer.set(withRepeat(withTiming(1, { duration: 1350, easing: Easing.linear, reduceMotion: ReduceMotion.System }), -1, false));
    return () => cancelAnimation(shimmer);
  }, [downloading, reduced, shimmer]);

  const progressFill = useAnimatedStyle(() => {
    const measured = trackWidth.get();
    return {
      opacity: measured > 0 ? 1 : 0,
      transform: [{ translateX: measured * (fill.get() / 100 - 1) }],
    };
  });
  const shimmerStyle = useAnimatedStyle(() => {
    const measured = trackWidth.get();
    return { transform: [{ translateX: shimmer.get() * measured }] };
  });

  return (
    <UpdateDialog visible={visible} onDismiss={onDismiss}>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className={`size-12 items-center justify-center rounded-2xl ${lastStatus === 'error' ? 'bg-red-soft' : 'bg-blue-soft'}`}>
          <Icon size={24} color={lastStatus === 'error' ? colors.red : colors.blueAccent} />
        </View>
        <Badge variant="blue" className="self-center"><Text>在线更新</Text></Badge>
      </View>
      <View className="gap-1">
        <CardTitle className="text-2xl font-bold">{content.title}</CardTitle>
        <CardDescription>{errorMessage || content.description}</CardDescription>
      </View>
      {lastStatus === 'downloading' && (
        <View className="gap-2 rounded-xl bg-surface-subtle p-3">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="text-sm text-text-secondary">{progress > 0 ? '下载进度' : '预计进度'}</Text>
            <Text className="text-sm font-semibold text-blue-accent tabular-nums">{displayPercent}%</Text>
          </View>
          <View
            className="h-2 overflow-hidden rounded-full bg-blue-surface"
            onLayout={(event) => trackWidth.set(event.nativeEvent.layout.width)}
            accessibilityRole="progressbar"
            accessibilityLabel="更新下载进度"
            accessibilityValue={{ min: 0, max: 100, now: displayPercent }}>
            <Animated.View style={[styles.fill, { backgroundColor: colors.blueAccent }, progressFill]}>
              {!reduced && <Animated.View style={[styles.shimmer, shimmerStyle]} />}
            </Animated.View>
          </View>
        </View>
      )}
      <View className="gap-2">
        <Button className="h-auto py-3" disabled={lastStatus === 'downloading'} onPress={() => void onConfirm()}>
          <Text className="text-center">{content.primary}</Text>
        </Button>
        <Button variant="ghost" onPress={onDismiss}>
          <Text className="text-text-secondary">{lastStatus === 'ready' ? '稍后重启' : '稍后再说'}</Text>
        </Button>
      </View>
    </UpdateDialog>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  frame: { width: '100%', maxWidth: 400 },
  fill: { ...StyleSheet.absoluteFill, borderRadius: 4, overflow: 'hidden' },
  shimmer: { width: '36%', height: '100%', backgroundColor: 'rgba(255, 255, 255, 0.38)', borderRadius: 4 },
});
