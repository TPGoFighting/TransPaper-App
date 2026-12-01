import { X } from 'lucide-react-native';
import { Children, cloneElement, Fragment, isValidElement, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewProps } from 'react-native';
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
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { radii, spacing, type ThemeColors } from '@/theme/tokens';

import { rubberband } from './worklets';

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  height?: number;
  allowExpand?: boolean;
  showCloseButton?: boolean;
  children: ReactNode;
};

const SPRING = { duration: 300, dampingRatio: 0.9, reduceMotion: ReduceMotion.System };

export function DragSheet({ visible, ...props }: Props) {
  return visible ? <Sheet {...props} /> : null;
}

function Sheet({ onClose, title, height, allowExpand = false, showCloseButton = true, children }: Omit<Props, 'visible'>) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const availableHeight = Math.max(1, screenHeight - insets.top);
  const collapsedHeight = Math.max(1, Math.min(height ?? screenHeight * 0.67, availableHeight));
  const expandedHeight = Math.min(screenHeight * 0.92, availableHeight);
  const expandDistance = allowExpand ? Math.max(0, expandedHeight - collapsedHeight) : 0;
  const reducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  // -1 is hidden, 0 is collapsed, and 1 is expanded.
  const position = useSharedValue(reducedMotion ? 0 : -1);
  const snap = useSharedValue(0);
  const startPosition = useSharedValue(0);
  const startTranslation = useSharedValue(0);
  const scrollOffset = useSharedValue(0);
  const touchStart = useSharedValue({ x: 0, y: 0, active: false });

  useEffect(() => {
    position.set(withSpring(0, { ...SPRING, overshootClamping: true }));
    return () => cancelAnimation(position);
  }, [position]);

  const { headerPan, scrollGesture, settle } = useMemo(() => {
    const settle = (target: -1 | 0 | 1, velocity = 0) => {
      'worklet';
      if (target >= 0) {
        snap.set(target);
        scheduleOnRN(setExpanded, target === 1);
      }
      position.set(withSpring(target, {
        ...SPRING,
        velocity,
        overshootClamping: true,
      }, (finished) => {
        'worklet';
        if (finished && target === -1) scheduleOnRN(onClose);
      }));
    };

    const pan = () => Gesture.Pan()
      .onStart(({ translationY }) => {
        'worklet';
        cancelAnimation(position);
        const progress = position.get();
        startPosition.set(progress * (progress > 0 ? expandDistance : collapsedHeight));
        startTranslation.set(translationY);
      })
      .onUpdate(({ translationY }) => {
        'worklet';
        const next = startPosition.get() - (translationY - startTranslation.get());
        const offset = next > expandDistance
          ? expandDistance + rubberband(next - expandDistance, collapsedHeight)
          : Math.max(-collapsedHeight, next);
        position.set(offset / (offset > 0 && expandDistance > 0 ? expandDistance : collapsedHeight));
      })
      .onEnd(({ velocityY }, success) => {
        'worklet';
        const progress = position.get();
        const offset = progress * (progress > 0 && expandDistance > 0 ? expandDistance : collapsedHeight);
        const projected = offset - velocityY * 0.16;
        const target = !success ? (snap.get() === 1 ? 1 : 0)
          : projected < -collapsedHeight * 0.33 ? -1
            : expandDistance > 0 && projected > expandDistance * 0.5 ? 1 : 0;
        settle(target, success ? -velocityY / (target === 1 ? expandDistance : collapsedHeight) : 0);
      });

    const headerPan = pan().activeOffsetY([-8, 8]).failOffsetX([-16, 16]);
    const scrollPan = pan().manualActivation(true)
      .onTouchesDown((event, manager) => {
        'worklet';
        if (scrollOffset.get() > 1 || event.numberOfTouches !== 1) {
          manager.fail();
          return;
        }
        const { absoluteX, absoluteY } = event.allTouches[0];
        touchStart.set({ x: absoluteX, y: absoluteY, active: false });
      })
      .onTouchesMove((event, manager) => {
        'worklet';
        const start = touchStart.get();
        if (start.active) return;
        const { absoluteX, absoluteY } = event.allTouches[0];
        const dx = absoluteX - start.x;
        const dy = absoluteY - start.y;
        if (Math.abs(dx) > 12 || dy < -8) manager.fail();
        else if (dy > 8) {
          touchStart.set({ ...start, active: true });
          manager.activate();
        }
      });

    return { headerPan, scrollGesture: Gesture.Exclusive(scrollPan, Gesture.Native()), settle };
  }, [collapsedHeight, expandDistance, onClose, position, scrollOffset, snap, startPosition, startTranslation, touchStart]);

  const dismiss = () => scheduleOnUI(settle, -1);
  const sheetStyle = useAnimatedStyle(() => {
    const progress = position.get();
    return {
      height: collapsedHeight + Math.min(1, Math.max(0, progress)) * expandDistance,
      transform: [{ translateY: Math.max(0, -progress) * collapsedHeight }],
    };
  });
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(position.get(), [-1, 0], [0, 0.42], Extrapolation.CLAMP),
  }));
  const dividerStyle = useAnimatedStyle(() => ({ opacity: scrollOffset.get() > 1 ? 1 : 0 }));

  // Existing drawers pass a vertical ScrollView directly or inside a layout View.
  function connectScrollView(nodes: ReactNode): ReactNode[] | undefined {
    const siblings = Children.toArray(nodes);
    for (const [index, child] of siblings.entries()) {
      if (!isValidElement<{ children?: ReactNode }>(child)) continue;
      const replace = (replacement: ReactNode) =>
        siblings.map((sibling, siblingIndex) => siblingIndex === index ? replacement : sibling);
      if (child.type === View || child.type === Fragment) {
        const nested = connectScrollView(child.props.children);
        if (nested) return replace(cloneElement(child, {}, nested));
      }
      if (!isValidElement<ScrollViewProps>(child) || child.type !== ScrollView || child.props.horizontal) continue;
      return replace(
        <GestureDetector key={child.key} gesture={scrollGesture} touchAction="pan-y">
          {cloneElement(child, {
            scrollEventThrottle: child.props.scrollEventThrottle ?? 16,
            onScroll: (event) => {
              const { contentOffset, contentInset } = event.nativeEvent;
              scrollOffset.set(contentOffset.y + (contentInset?.top ?? 0));
              child.props.onScroll?.(event);
            },
          })}
        </GestureDetector>
      );
    }
    return undefined;
  }

  return (
    <Modal transparent animationType="none" onRequestClose={dismiss}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭面板"
            focusable={!showCloseButton}
            aria-hidden={showCloseButton}
            onPress={dismiss}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        <Animated.View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: insets.bottom }, sheetStyle]}>
          <GestureDetector gesture={headerPan}>
            <View style={styles.header}>
              <View style={styles.handle} />
              {(title || showCloseButton || expandDistance > 0) && (
                <View style={styles.headerRow}>
                  {title ? <Text accessibilityRole="header" style={styles.title}>{title}</Text> : <View style={styles.body} />}
                  {expandDistance > 0 && (
                    <Button variant="ghost" size="sm" accessibilityState={{ expanded }}
                      onPress={() => scheduleOnUI(settle, expanded ? 0 : 1)}>
                      <Text>{expanded ? '收起' : '展开'}</Text>
                    </Button>
                  )}
                  {showCloseButton && (
                    <Button variant="ghost" size="icon" accessibilityLabel="关闭面板" onPress={dismiss}>
                      <X size={18} color={colors.textSecondary} />
                    </Button>
                  )}
                </View>
              )}
              <Animated.View pointerEvents="none" style={[styles.divider, dividerStyle]} />
            </View>
          </GestureDetector>
          <View style={styles.body}>{connectScrollView(children) ?? children}</View>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl },
  header: { minHeight: 48, paddingTop: 6, paddingHorizontal: spacing.lg },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: radii.pill, backgroundColor: colors.textMuted },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 40 },
  title: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '700' },
  divider: { position: 'absolute', bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  body: { flex: 1 },
});
