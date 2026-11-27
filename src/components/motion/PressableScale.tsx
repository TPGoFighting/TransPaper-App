import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cubicBezier, useReducedMotion } from 'react-native-reanimated';

type Props = Omit<PressableProps, 'style' | 'hitSlop' | 'pressRetentionOffset' | 'android_ripple'> & {
  style?: StyleProp<ViewStyle>;
};

const transition = {
  transitionProperty: 'transform',
  transitionDuration: '120ms',
  transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
} as const;

export function PressableScale({ children, style, disabled, ...props }: Props) {
  const reducedMotion = useReducedMotion();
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
      hitSlop={10}
      pressRetentionOffset={16}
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
          !reducedMotion && {
            ...transition,
            transform: [{ scale: state.pressed && !disabled ? 0.97 : 1 }],
          },
        ]}>
          {typeof children === 'function' ? children(state) : children}
        </Animated.View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1 },
});
