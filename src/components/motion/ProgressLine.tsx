import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';

import { EASE_OUT } from './worklets';

export function ProgressLine({ value, total, label = '答题进度', height = 2, color, active = false, style }: {
  value: number;
  total: number;
  label?: string;
  height?: number;
  color?: string;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const now = Math.max(0, Math.min(value, total));
  const percent = total > 0 ? (now / total) * 100 : 0;
  const progress = useSharedValue(reduced ? percent : 0);
  const trackWidth = useSharedValue(240);
  const shimmer = useSharedValue(0);

  useEffect(() => {
    progress.set(reduced ? percent : withTiming(percent, { duration: 360, easing: EASE_OUT }));
  }, [percent, progress, reduced]);

  const showShimmer = active && !reduced && percent > 0 && percent < 100;
  useEffect(() => {
    if (!showShimmer) {
      cancelAnimation(shimmer);
      shimmer.set(0);
      return;
    }
    shimmer.set(0);
    shimmer.set(withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.ease) }), -1, false));
    return () => cancelAnimation(shimmer);
  }, [shimmer, showShimmer]);

  const fill = useAnimatedStyle(() => ({ width: `${progress.get()}%` }));
  const shimmerStyle = useAnimatedStyle(() => {
    const filledWidth = (trackWidth.get() * progress.get()) / 100;
    const beamWidth = Math.max(36, filledWidth * 0.4);
    const travel = filledWidth + beamWidth;
    return {
      width: beamWidth,
      transform: [{ translateX: -beamWidth + shimmer.get() * travel }],
      opacity: shimmer.get() > 0 && shimmer.get() < 1 ? 0.65 : 0,
    };
  });

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: total, now }}
      onLayout={(event) => { trackWidth.set(event.nativeEvent.layout.width); }}
      style={[styles.track, { height, backgroundColor: colors.blueSurface }, style]}>
      <Animated.View style={[styles.fill, { backgroundColor: color ?? colors.blueAccent }, fill]}>
        {showShimmer && <Animated.View pointerEvents="none" style={[styles.shimmer, shimmerStyle]} />}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { overflow: 'hidden', borderRadius: 999 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 999, overflow: 'hidden' },
  shimmer: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(255, 255, 255, 0.72)' },
});
