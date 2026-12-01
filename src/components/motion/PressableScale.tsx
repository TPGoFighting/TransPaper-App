import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cubicBezier, useReducedMotion } from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';

type Props = Omit<PressableProps, 'style' | 'android_ripple'> & {
  style?: StyleProp<ViewStyle>;
};

const transition = {
  transitionProperty: 'transform',
  transitionDuration: '120ms',
  transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
} as const;

export function PressableScale({ children, style, disabled, hitSlop = 0, pressRetentionOffset = 8, onFocus, onBlur, ...props }: Props) {
  const reducedMotion = useReducedMotion();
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
      onFocus={(event) => {
        if (Platform.OS === 'web') setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        if (Platform.OS === 'web') setFocused(false);
        onBlur?.(event);
      }}
      style={{
        alignSelf, aspectRatio, flex, flexBasis, flexGrow, flexShrink, width, height,
        minWidth: minWidth ?? 48, minHeight: minHeight ?? 48, maxWidth, maxHeight,
        margin, marginHorizontal, marginVertical, marginTop, marginRight, marginBottom,
        marginLeft, marginStart, marginEnd, position, top, right, bottom, left, start, end, zIndex,
      }}
    >
      {(state) => (
        <Animated.View style={[
          styles.content,
          contentStyle,
          focused && { outlineColor: colors.blueText, outlineStyle: 'solid', outlineWidth: 2 },
          !reducedMotion && {
            ...transition,
            transform: [{ scale: state.pressed && !disabled ? 0.97 : 1 }],
          },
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
});
