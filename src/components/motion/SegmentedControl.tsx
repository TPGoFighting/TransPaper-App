import * as Haptics from 'expo-haptics';
import { useMemo, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';
import { radii, spacing, type ThemeColors } from '@/theme/tokens';

import { EASE_IN_OUT } from './worklets';

type SegmentLayout = { x: number; width: number };

type Props<T extends string> = {
  options: readonly ({ key: T; label: string } | { value: T; label: string })[];
  value: T;
  onChange: (key: T) => void;
};

const timing = { duration: 250, easing: EASE_IN_OUT, reduceMotion: ReduceMotion.System };

export function SegmentedControl<T extends string>({ options, value, onChange }: Props<T>) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [layouts, setLayouts] = useState(() => new Map<T, SegmentLayout>());
  const reducedMotion = useReducedMotion();
  const position = useSharedValue(0);
  const width = useSharedValue(0);
  const measured = useSharedValue(false);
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

    if (reducedMotion || !measured.get()) {
      position.set(active.x);
      width.set(active.width);
      measured.set(true);
      return;
    }

    position.set(withTiming(active.x, timing));
    width.set(withTiming(active.width, timing));
  }, [active, measured, position, reducedMotion, width]);

  const sliderStyle = useAnimatedStyle(() => ({
    opacity: measured.get() ? 1 : 0,
    transform: [{ translateX: position.get() }],
    width: width.get(),
  }));

  return (
    <View accessibilityRole="tablist" style={styles.track}>
      <Animated.View pointerEvents="none" style={[styles.slider, sliderStyle]} />
      {segments.map(({ key, label }) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={styles.segment}
            onLayout={({ nativeEvent: { layout: { x, width: segmentWidth } } }) => {
              setLayouts((previous) => {
                const current = previous.get(key);
                if (current?.x === x && current.width === segmentWidth) return previous;
                return new Map(previous).set(key, { x, width: segmentWidth });
              });
            }}
            onPressIn={() => {
              if (!selected && !reducedMotion) void Haptics.selectionAsync().catch(() => undefined);
            }}
            onPress={() => {
              if (!selected) onChange(key);
            }}
          >
            <Text style={[styles.label, selected && styles.selected]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
  },
  slider: {
    position: 'absolute',
    left: 0,
    top: spacing.xs,
    bottom: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.blueSurface,
  },
  segment: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: colors.textSecondary, textAlign: 'center', fontWeight: '600' },
  selected: { color: colors.ink },
});
