import { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';

import { EASE_OUT } from './worklets';

type Props = Omit<PressableProps, 'style' | 'android_ripple'> & {
  style?: StyleProp<ViewStyle>;
};

const pressReleaseSpring = { duration: 260, dampingRatio: 0.96 };
const pressInTiming = { duration: 75, easing: EASE_OUT };
const OUTER_STYLE_KEYS = new Set([
  'alignSelf', 'aspectRatio', 'flex', 'flexBasis', 'flexGrow', 'flexShrink',
  'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight',
  'margin', 'marginHorizontal', 'marginVertical', 'marginTop', 'marginRight',
  'marginBottom', 'marginLeft', 'marginStart', 'marginEnd',
  'position', 'top', 'right', 'bottom', 'left', 'start', 'end', 'zIndex',
]);

function partitionStyle(style?: StyleProp<ViewStyle>): { outerStyle: ViewStyle; contentStyle: ViewStyle } {
  const flat = StyleSheet.flatten(style);
  const outerStyle: Record<string, unknown> = {};
  const contentStyle: Record<string, unknown> = {};
  if (flat) {
    for (const key of Object.keys(flat)) {
      const value = (flat as Record<string, unknown>)[key];
      if (OUTER_STYLE_KEYS.has(key)) outerStyle[key] = value;
      else contentStyle[key] = value;
    }
  }
  if (outerStyle.minWidth === undefined) outerStyle.minWidth = 48;
  if (outerStyle.minHeight === undefined) outerStyle.minHeight = 48;
  return { outerStyle: outerStyle as ViewStyle, contentStyle: contentStyle as ViewStyle };
}

export function PressableScale({
  children, style, disabled, hitSlop = 0, pressRetentionOffset = 8, onFocus, onBlur, onPressIn, onPressOut, ...props
}: Props) {
  const reducedMotion = useReducedMotion();
  const pressed = useSharedValue(0);
  const pressMotion = useAnimatedStyle(() => {
    const p = disabled || reducedMotion ? 0 : pressed.get();
    return {
      opacity: 1 - p * 0.12,
      transform: [{ scale: 1 - p * 0.024 }],
    };
  });
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const { outerStyle, contentStyle } = useMemo(() => partitionStyle(style), [style]);
  const pressableStyle = useMemo(
    () => (Platform.OS === 'web' && !disabled ? [outerStyle, styles.webCursor] : outerStyle),
    [disabled, outerStyle],
  );

  const handlePressIn = useCallback<NonNullable<PressableProps['onPressIn']>>((event) => {
    if (!reducedMotion) pressed.set(withTiming(1, pressInTiming));
    onPressIn?.(event);
  }, [onPressIn, pressed, reducedMotion]);

  const handlePressOut = useCallback<NonNullable<PressableProps['onPressOut']>>((event) => {
    if (!reducedMotion) pressed.set(withSpring(0, pressReleaseSpring));
    onPressOut?.(event);
  }, [onPressOut, pressed, reducedMotion]);

  const handleFocus = useCallback<NonNullable<PressableProps['onFocus']>>((event) => {
    if (Platform.OS === 'web') setFocused(true);
    onFocus?.(event);
  }, [onFocus]);

  const handleBlur = useCallback<NonNullable<PressableProps['onBlur']>>((event) => {
    if (Platform.OS === 'web') setFocused(false);
    onBlur?.(event);
  }, [onBlur]);

  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      disabled={disabled}
      hitSlop={hitSlop}
      pressRetentionOffset={pressRetentionOffset}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onFocus={handleFocus}
      onBlur={handleBlur}
      style={pressableStyle}
    >
      {(state) => (
        <Animated.View style={[
          styles.content,
          contentStyle,
          focused && { outlineColor: colors.blueText, outlineStyle: 'solid', outlineWidth: 2, borderRadius: contentStyle.borderRadius },
          !reducedMotion && pressMotion,
        ]}>
          {reducedMotion && state.pressed && !disabled && (
            <View pointerEvents="none" accessible={false} style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.blueAccent + '38', borderRadius: contentStyle.borderRadius },
            ]} />
          )}
          {typeof children === 'function' ? children(state) : children}
        </Animated.View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1 },
  webCursor: { cursor: 'pointer' as never },
});
