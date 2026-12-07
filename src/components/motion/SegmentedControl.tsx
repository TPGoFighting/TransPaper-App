import * as Haptics from 'expo-haptics';
import { useMemo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';
import { radii, spacing, type ThemeColors } from '@/theme/tokens';

import { EASE_OUT } from './worklets';

type SegmentLayout = { x: number; width: number };

type Props<T extends string> = {
  options: readonly ({ key: T; label: string } | { value: T; label: string })[];
  value: T;
  onChange: (key: T) => void;
  variant?: 'navy' | 'soft';
  disabled?: boolean;
  compact?: boolean;
};

const slide = { duration: 140, easing: EASE_OUT };

export function SegmentedControl<T extends string>({ options, value, onChange, disabled, compact = false }: Props<T>) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [layouts, setLayouts] = useState(() => new Map<T, SegmentLayout>());
  const reducedMotion = useReducedMotion();
  const position = useSharedValue(0);
  const measured = useRef(false);
  const sliderVisible = useSharedValue(false);
  const scaleX = useSharedValue(1);
  // Existing screens also pass `value` as the option key.
  const segments = options.map((option) => ({
    key: 'key' in option ? option.key : option.value,
    label: option.label,
  }));
  const active = segments.some((segment) => segment.key === value) ? layouts.get(value) : undefined;
  const sliderWidth = layouts.get(segments[0]?.key)?.width || active?.width || 1;

  useEffect(() => {
    if (!active) {
      measured.current = false;
      sliderVisible.set(false);
      return;
    }

    const animate = !reducedMotion && measured.current;
    const scale = active.width / sliderWidth;
    position.set(animate ? withTiming(active.x, slide) : active.x);
    scaleX.set(animate ? withTiming(scale, slide) : scale);
    sliderVisible.set(true);
    measured.current = true;
  }, [active, position, reducedMotion, scaleX, sliderVisible, sliderWidth]);

  const sliderStyle = useAnimatedStyle(() => ({
    opacity: sliderVisible.get() ? 1 : 0,
    transform: [{ translateX: position.get() }, { scaleX: scaleX.get() }],
  }));

  return (
    <View accessibilityRole="tablist" style={[styles.track, compact && styles.trackCompact]}>
      <Animated.View pointerEvents="none"
        style={[styles.slider, compact && styles.sliderCompact, { width: sliderWidth }, sliderStyle]} />
      {segments.map(({ key, label }) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            style={[styles.segment, compact && styles.segmentCompact, selected && !active && { backgroundColor: colors.blueSoft }]}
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
            <Text numberOfLines={2} style={[styles.label, compact && styles.labelCompact, selected && { color: colors.blueText, fontWeight: '700' }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radii.pill,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.tintSubtle,
  },
  slider: {
    position: 'absolute',
    left: 0,
    top: 3,
    bottom: 3,
    backgroundColor: colors.blueSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.blueBorder,
    transformOrigin: 'left center',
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
