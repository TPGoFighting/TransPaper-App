import * as Haptics from 'expo-haptics';
import { useMemo, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';
import { radii, spacing, type ThemeColors } from '@/theme/tokens';

type SegmentLayout = { x: number; width: number };

type Props<T extends string> = {
  options: readonly ({ key: T; label: string } | { value: T; label: string })[];
  value: T;
  onChange: (key: T) => void;
  variant?: 'navy' | 'soft';
  disabled?: boolean;
  compact?: boolean;
};

const spring = { duration: 280, dampingRatio: 0.95 };

export function SegmentedControl<T extends string>({ options, value, onChange, disabled, compact = false }: Props<T>) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [layouts, setLayouts] = useState(() => new Map<T, SegmentLayout>());
  const reducedMotion = useReducedMotion();
  const position = useSharedValue(0);
  const measured = useSharedValue(false);
  const width = useSharedValue(0);
  // Existing screens also pass `value` as the option key.
  const segments = options.map((option) => ({
    key: 'key' in option ? option.key : option.value,
    label: option.label,
  }));
  const active = segments.some((segment) => segment.key === value) ? layouts.get(value) : undefined;

  useEffect(() => {
    if (!active) {
      measured.set(false);
      return;
    }

    const animate = !reducedMotion && measured.get();
    position.set(animate ? withSpring(active.x, spring) : active.x);
    width.set(animate ? withSpring(active.width, spring) : active.width);
    measured.set(true);
  }, [active, measured, position, reducedMotion, width]);

  const sliderStyle = useAnimatedStyle(() => ({
    opacity: measured.get() ? 1 : 0,
    transform: [{ translateX: position.get() }],
    width: width.get(),
  }));

  return (
    <View accessibilityRole="tablist" style={[styles.track, compact && styles.trackCompact]}>
      <Animated.View pointerEvents="none" style={[styles.slider, compact && styles.sliderCompact, sliderStyle]} />
      {segments.map(({ key, label }) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            style={[styles.segment, compact && styles.segmentCompact, selected && !active && { backgroundColor: colors.surface }]}
            onLayout={({ nativeEvent: { layout: { x, width: segmentWidth } } }) => {
              setLayouts((previous) => {
                const current = previous.get(key);
                if (current?.x === x && current.width === segmentWidth) return previous;
                return new Map(previous).set(key, { x, width: segmentWidth });
              });
            }}
            onPress={() => {
              if (selected) return;
              void Haptics.selectionAsync().catch(() => {});
              onChange(key);
            }}
          >
            <Text numberOfLines={2} style={[styles.label, compact && styles.labelCompact, selected && { color: colors.ink, fontWeight: '600' }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (colors: ThemeColors, isDark: boolean) => StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radii.pill,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    backgroundColor: colors.surfaceSubtle,
  },
  slider: {
    position: 'absolute',
    left: 0,
    top: 3,
    bottom: 3,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    ...(Platform.OS !== 'android' && {
      shadowColor: colors.scrim,
      shadowOpacity: isDark ? 0.25 : 0.08,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 1 },
    }),
    borderRadius: radii.pill,
    borderCurve: 'continuous',
  },
  segment: {
    flex: 1,
    zIndex: 1,
    borderRadius: radii.pill,
    borderCurve: 'continuous',
    minHeight: 42,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: colors.textSecondary, textAlign: 'center', fontSize: 13.5, fontWeight: '500' },
  trackCompact: { padding: 2 },
  sliderCompact: { top: 2, bottom: 2 },
  segmentCompact: { minHeight: 36, paddingHorizontal: 4 },
  labelCompact: { fontSize: 12.5 },
});
