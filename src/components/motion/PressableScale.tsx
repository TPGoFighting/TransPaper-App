import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';

import { EASE_OUT } from './worklets';

type Props = Omit<PressableProps, 'style' | 'android_ripple'> & {
  style?: StyleProp<ViewStyle>;
};

const pressReleaseSpring = { duration: 240, dampingRatio: 0.94 };

export function PressableScale({
  children, style, disabled, hitSlop = 0, pressRetentionOffset = 8, onFocus, onBlur, onPressIn, onPressOut, ...props
}: Props) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const pressOpacity = useSharedValue(1);
  const pressMotion = useAnimatedStyle(() => ({
    opacity: disabled || reducedMotion ? 1 : pressOpacity.get(),
    transform: [{ scale: disabled || reducedMotion ? 1 : scale.get() }],
  }));
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const {
    alignSelf, aspectRatio, flex, flexBasis, flexGrow, flexShrink, width, height,
    minWidth, minHeight, maxWidth, maxHeight, margin, marginHorizontal, marginVertical,
    marginTop, marginRight, marginBottom, marginLeft, marginStart, marginEnd,
    position, top, right, bottom, left, start, end, zIndex,
    ...contentStyle
  } = StyleSheet.flatten(style) ?? {};

  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      disabled={disabled}
      hitSlop={hitSlop}
      pressRetentionOffset={pressRetentionOffset}
      onPressIn={(event) => {
        if (!reducedMotion) {
          scale.set(withTiming(0.975, { duration: 90, easing: EASE_OUT }));
          pressOpacity.set(withTiming(0.92, { duration: 90, easing: EASE_OUT }));
        }
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        if (!reducedMotion) {
          scale.set(withSpring(1, pressReleaseSpring));
          pressOpacity.set(withTiming(1, { duration: 150, easing: EASE_OUT }));
        }
        onPressOut?.(event);
      }}
      onFocus={(event) => {
        if (Platform.OS === 'web') setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        if (Platform.OS === 'web') setFocused(false);
        onBlur?.(event);
      }}
      style={[{
        alignSelf, aspectRatio, flex, flexBasis, flexGrow, flexShrink, width, height,
        minWidth: minWidth ?? 48, minHeight: minHeight ?? 48, maxWidth, maxHeight,
        margin, marginHorizontal, marginVertical, marginTop, marginRight, marginBottom,
        marginLeft, marginStart, marginEnd, position, top, right, bottom, left, start, end, zIndex,
      }, Platform.OS === 'web' && !disabled && styles.webCursor]}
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
