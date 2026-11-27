import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useTheme } from '@/theme/ThemeProvider';
import { radii, spacing, type ThemeColors } from '@/theme/tokens';

import { project, rubberband } from './worklets';

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  height?: number;
  children: ReactNode;
};

const SPRING = { duration: 300, dampingRatio: 0.8, reduceMotion: ReduceMotion.System };

export function DragSheet({ visible, ...props }: Props) {
  return visible ? <Sheet {...props} /> : null;
}

function Sheet({ onClose, title, height, children }: Omit<Props, 'visible'>) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetHeight = Math.max(1, Math.min(height ?? screenHeight * 0.65, screenHeight - insets.top));
  const reducedMotion = useReducedMotion();
  const translateY = useSharedValue(reducedMotion ? 0 : sheetHeight);
  const startY = useSharedValue(0);
  const startTranslation = useSharedValue(0);

  useEffect(() => {
    translateY.set(reducedMotion ? 0 : withSpring(0, { ...SPRING, overshootClamping: true }));
    return () => cancelAnimation(translateY);
  }, [reducedMotion, translateY]);

  const dismiss = () => {
    cancelAnimation(translateY);
    translateY.set(withSpring(sheetHeight, { ...SPRING, overshootClamping: true }, (finished) => {
      'worklet';
      if (finished) scheduleOnRN(onClose);
    }));
  };

  const pan = useMemo(() => Gesture.Pan()
    .activeOffsetY([-10, 10])
    .failOffsetX([-16, 16])
    .onStart(({ translationY }) => {
      'worklet';
      cancelAnimation(translateY);
      startY.set(translateY.get());
      startTranslation.set(translationY);
    })
    .onUpdate(({ translationY }) => {
      'worklet';
      const next = startY.get() + translationY - startTranslation.get();
      translateY.set(next < 0
        ? rubberband(next, sheetHeight)
        : next > sheetHeight
          ? sheetHeight + rubberband(next - sheetHeight, sheetHeight)
          : next);
    })
    .onEnd(({ velocityY }, success) => {
      'worklet';
      const velocity = success ? velocityY : 0;
      const projected = translateY.get() + project(velocity);
      if (success && projected > sheetHeight * 0.4) {
        translateY.set(withSpring(sheetHeight, {
          ...SPRING, velocity, overshootClamping: true,
        }, (finished) => {
          'worklet';
          if (finished) scheduleOnRN(onClose);
        }));
      } else {
        translateY.set(withSpring(0, { ...SPRING, velocity }));
        if (success && !reducedMotion) {
          scheduleOnRN(Haptics.impactAsync, Haptics.ImpactFeedbackStyle.Light);
        }
      }
    }), [onClose, reducedMotion, sheetHeight, startTranslation, startY, translateY]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.get(), [0, sheetHeight], [0.42, 0], Extrapolation.CLAMP),
  }));

  return (
    <Modal transparent animationType="none" onRequestClose={dismiss}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭面板" onPress={dismiss} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[styles.sheet, { height: sheetHeight, paddingBottom: insets.bottom }, sheetStyle]}
        >
          <GestureDetector gesture={pan}>
            <View style={styles.header}>
              <View style={styles.handle} />
              {title && <Text accessibilityRole="header" style={styles.title}>{title}</Text>}
            </View>
          </GestureDetector>
          <View style={styles.body}>{children}</View>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl },
  header: { minHeight: 48, padding: spacing.md, alignItems: 'center' },
  handle: { width: 36, height: 4, borderRadius: radii.pill, backgroundColor: colors.textMuted },
  title: { marginTop: spacing.sm, color: colors.ink, fontSize: 18, fontWeight: '700' },
  body: { flex: 1 },
});
