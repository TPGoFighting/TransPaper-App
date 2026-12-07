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
  const fraction = total > 0 ? now / total : 0;
  const progress = useSharedValue(reduced ? fraction : 0);
  const pulse = useSharedValue(0);

  useEffect(() => {
    progress.set(reduced ? fraction : withTiming(fraction, { duration: 140, easing: EASE_OUT }));
  }, [fraction, progress, reduced]);

  const shouldPulse = active && !reduced && fraction > 0 && fraction < 1;
  useEffect(() => {
    if (!shouldPulse) return;
    pulse.set(0);
    pulse.set(withRepeat(withTiming(1, { duration: 850, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(pulse);
  }, [pulse, shouldPulse]);

  const fill = useAnimatedStyle(() => ({
    transform: [{ scaleX: reduced ? fraction : progress.get() }],
    opacity: shouldPulse ? 1 - pulse.get() * 0.25 : 1,
  }));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: total, now }}
      style={[styles.track, { height, backgroundColor: colors.surfaceSubtle }, style]}>
      <Animated.View pointerEvents="none" style={[styles.fill, { backgroundColor: color ?? colors.blueAccent }, fill]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { overflow: 'hidden', borderRadius: 999 },
  fill: { ...StyleSheet.absoluteFill, borderRadius: 999, transformOrigin: 'left center' },
});
