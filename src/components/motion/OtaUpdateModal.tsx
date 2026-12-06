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

import { AppIcon } from '@/components/apple/AppIcon';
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
              <Card className="rounded-[28px] px-5 py-5 shadow-sm">{children}</Card>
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
  const content = copy[lastStatus];
  const Icon = lastStatus === 'error' ? CircleAlert : lastStatus === 'ready' ? CircleCheck : ArrowDownToLine;
  const sfIcon = lastStatus === 'error' ? 'exclamationmark.triangle.fill' : lastStatus === 'ready' ? 'checkmark.circle.fill' : 'arrow.down.circle.fill';
  const reduced = useReducedMotion();
  const fill = useSharedValue(0);
  const trackWidth = useSharedValue(0);
  const segment = useSharedValue(-0.32);
  const percent = Number.isFinite(progress) && progress > 0 ? Math.min(100, Math.round(progress * 100)) : null;

  useEffect(() => {
    if (!downloading || percent === null) {
      fill.set(0);
      return;
    }
    fill.set(withTiming(percent, { duration: 200, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
    return () => cancelAnimation(fill);
  }, [downloading, fill, percent]);

  useEffect(() => {
    if (!downloading || percent !== null || reduced) return;
    segment.set(-0.32);
    segment.set(withRepeat(withTiming(1, { duration: 1200, easing: Easing.linear }), -1, false, undefined, ReduceMotion.System));
    return () => cancelAnimation(segment);
  }, [downloading, percent, reduced, segment]);

  const progressFill = useAnimatedStyle(() => {
    const measured = trackWidth.get();
    return {
      opacity: measured > 0 ? 1 : 0,
      transform: [{ translateX: measured * (fill.get() / 100 - 1) }],
    };
  });
  const segmentStyle = useAnimatedStyle(() => {
    const measured = trackWidth.get();
    return { transform: [{ translateX: (reduced ? 0.34 : segment.get()) * measured }] };
  });

  return (
    <UpdateDialog visible={visible} onDismiss={onDismiss}>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className={`size-12 items-center justify-center rounded-2xl ${lastStatus === 'error' ? 'bg-red-soft' : 'bg-blue-soft'}`} style={{ borderCurve: 'continuous' }}>
          <AppIcon sf={sfIcon} fallback={Icon} size={24} color={lastStatus === 'error' ? colors.red : colors.blueAccent} />
        </View>
        <Badge variant="blue" className="self-center rounded-full"><Text>在线更新</Text></Badge>
      </View>
      <View className="gap-1">
        <CardTitle className="text-2xl font-bold">{content.title}</CardTitle>
        <CardDescription>{errorMessage || content.description}</CardDescription>
      </View>
      {lastStatus === 'downloading' && (
        <View className="gap-2 rounded-xl bg-surface-subtle p-3">
          {percent !== null && (
            <View className="flex-row items-center justify-between gap-2">
              <Text className="text-sm text-text-secondary">下载进度</Text>
              <Text className="text-sm font-semibold text-blue-text tabular-nums">{percent}%</Text>
            </View>
          )}
          <View
            className="h-2 overflow-hidden rounded-full bg-blue-surface"
            onLayout={(event) => trackWidth.set(event.nativeEvent.layout.width)}
            accessibilityRole="progressbar"
            accessibilityLabel="更新下载进度"
            accessibilityValue={percent === null ? { text: '正在下载' } : { min: 0, max: 100, now: percent }}>
            {percent === null
              ? <Animated.View style={[styles.segment, { backgroundColor: colors.blueText }, segmentStyle]} />
              : <Animated.View style={[styles.fill, { backgroundColor: colors.blueText }, progressFill]} />}
          </View>
        </View>
      )}
      <View className="gap-2">
        <Button size="lg" className="rounded-full" disabled={lastStatus === 'downloading'} onPress={() => void onConfirm()}>
          <Text className="text-center">{content.primary}</Text>
        </Button>
        <Button variant="ghost" className="rounded-full" onPress={onDismiss}>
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
  segment: { width: '32%', height: '100%', borderRadius: 4 },
});
