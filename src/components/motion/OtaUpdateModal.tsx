import { useMemo, useEffect, useState } from 'react';
import { Image, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { PressableScale } from '@/components/motion/PressableScale';
import type { OtaStatus } from '@/hooks/useOtaUpdate';
import { useTheme } from '@/theme/ThemeProvider';
import { radii, type ThemeColors } from '@/theme/tokens';

const copy = {
  available: {
    title: '发现新版本',
    description: '确认后会下载更新并重启 TransPaper。请先完成手头的操作。',
    primary: '立即更新并重启',
  },
  downloading: {
    title: '正在下载新版本',
    description: '下载完成后会重启应用，或提示你确认重启。',
    primary: '正在下载…',
  },
  ready: {
    title: '新版本已就绪',
    description: '更新已下载。重启 TransPaper 后即可使用新版本。',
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

export function OtaUpdateModal({ status, progress, errorMessage, onConfirm, onDismiss }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const visible = status !== 'idle';
  const downloading = status === 'downloading';
  const ready = status === 'ready';
  const content = copy[status === 'idle' ? 'available' : status];
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.94);
  const fill = useSharedValue(0);
  const trackWidth = useSharedValue(0);
  const shimmer = useSharedValue(-1);
  const [estimatedPercent, setEstimatedPercent] = useState(1);
  const displayPercent = ready || (downloading && progress >= 1) ? 100 : downloading ? estimatedPercent : 0;

  useEffect(() => {
    opacity.set(visible ? (reduced ? 1 : withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) })) : 0);
    scale.set(visible ? (reduced ? 1 : withSpring(1, { duration: 300, dampingRatio: 1 })) : 0.94);
    return () => {
      cancelAnimation(opacity);
      cancelAnimation(scale);
    };
  }, [opacity, reduced, scale, visible]);

  useEffect(() => {
    if (!downloading) return;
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
  }, [downloading]);

  useEffect(() => {
    const target = downloading ? displayPercent : ready ? 100 : 0;
    fill.set(downloading && !reduced ? withTiming(target, { duration: 300, easing: Easing.out(Easing.quad) }) : target);
    return () => cancelAnimation(fill);
  }, [displayPercent, downloading, fill, ready, reduced]);

  useEffect(() => {
    if (!downloading || reduced) {
      cancelAnimation(shimmer);
      shimmer.set(-1);
      return;
    }
    shimmer.set(-1);
    shimmer.set(withRepeat(withTiming(1, { duration: 1350, easing: Easing.inOut(Easing.ease) }), -1, false));
    return () => cancelAnimation(shimmer);
  }, [downloading, reduced, shimmer]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const entrance = useAnimatedStyle(() => ({ opacity: opacity.get(), transform: [{ scale: scale.get() }] }));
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
    <Modal transparent animationType="none" statusBarTranslucent visible={visible} onRequestClose={onDismiss}>
      <View style={styles.screen}>
        <Animated.View style={[styles.backdrop, fade]} />
        <ScrollView contentContainerStyle={styles.center}>
          <Animated.View accessibilityViewIsModal style={[styles.card, entrance]}>
            <View style={styles.brand}>
              <Image source={require('@/assets/brand/tp-logo.png')} style={styles.logo} resizeMode="contain" />
              <Text style={styles.brandName}>TransPaper</Text>
              <Text style={styles.badge}>新版本</Text>
            </View>
            <Text accessibilityRole="header" style={styles.title}>{content.title}</Text>
            <Text style={styles.description}>{errorMessage || content.description}</Text>
            {downloading && (
              <View style={styles.progressSection}>
                <View style={styles.progressMeta}>
                  <Text style={styles.progressLabel}>正在下载更新</Text>
                  <Text style={styles.progressPercent}>{displayPercent}%</Text>
                </View>
                <View
                  style={styles.track}
                  onLayout={(event) => trackWidth.set(event.nativeEvent.layout.width)}
                  accessibilityRole="progressbar"
                  accessibilityLabel="更新下载进度"
                  accessibilityValue={{ min: 0, max: 100, now: displayPercent }}>
                  <Animated.View style={[styles.fill, progressFill]}>
                    {!reduced && <Animated.View style={[styles.shimmer, shimmerStyle]} />}
                  </Animated.View>
                </View>
              </View>
            )}
            <PressableScale disabled={downloading} onPress={() => void onConfirm()}
              style={[styles.button, styles.primary, downloading && styles.disabled]}>
              <Text style={styles.primaryText}>{content.primary}</Text>
            </PressableScale>
            <PressableScale onPress={onDismiss} style={styles.button}>
              <Text style={styles.secondaryText}>{status === 'ready' ? '稍后重启' : '稍后再说'}</Text>
            </PressableScale>
          </Animated.View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  screen: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.overlay },
  center: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 48 },
  card: { width: '100%', maxWidth: 380, gap: 12, padding: 22, borderRadius: radii.xl, backgroundColor: colors.surface },
  brand: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  logo: { width: 32, height: 32 },
  brandName: { flexShrink: 1, color: colors.ink, fontWeight: '700', fontSize: 15 },
  badge: {
    borderRadius: radii.pill, backgroundColor: colors.blueSoft, color: colors.blueAccent,
    paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: '700',
  },
  title: { color: colors.ink, fontSize: 23, fontWeight: '800' },
  description: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
  progressSection: { gap: 6 },
  progressMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  progressLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  progressPercent: { color: colors.blueAccent, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.blueSurface },
  fill: { ...StyleSheet.absoluteFill, borderRadius: 3, backgroundColor: colors.blueAccent, overflow: 'hidden' },
  shimmer: { width: '36%', height: '100%', backgroundColor: 'rgba(255, 255, 255, 0.38)', borderRadius: 3 },
  button: { minHeight: 48, padding: 10, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: colors.primary, marginTop: 4 },
  disabled: { opacity: 0.55 },
  primaryText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  secondaryText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
});
