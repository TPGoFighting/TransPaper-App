import * as Haptics from 'expo-haptics';
import { X } from 'lucide-react-native';
import { Children, cloneElement, Fragment, isValidElement, useEffect, useMemo, useRef, useState, type ComponentPropsWithRef, type ReactNode } from 'react';
import { Dimensions, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  ReduceMotion,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { useResolveClassNames } from 'uniwind';

import { AppIcon } from '@/components/apple/AppIcon';
import { PressableScale } from '@/components/motion/PressableScale';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, type ThemeColors } from '@/theme/tokens';

import { EASE_OUT, project, rubberband } from './worklets';

type Props = {
  visible: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  title?: string;
  height?: number;
  allowExpand?: boolean;
  showCloseButton?: boolean;
  children: ReactNode;
};

const SPRING = { duration: 300, dampingRatio: 0.94, reduceMotion: ReduceMotion.System };
const SHEET_TIMING = { duration: 220, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
type ScrollProps = ComponentPropsWithRef<typeof ScrollView>;

function SheetScrollView({ className = '', contentContainerClassName = '', style, contentContainerStyle, ...props }: ScrollProps) {
  const resolvedStyle = useResolveClassNames(className);
  const resolvedContentStyle = useResolveClassNames(contentContainerClassName);
  return <Animated.ScrollView {...props} style={[resolvedStyle, style]} contentContainerStyle={[resolvedContentStyle, contentContainerStyle]} />;
}

// Existing drawers pass a vertical ScrollView directly or inside a layout View.
function connectScrollView(
  nodes: ReactNode,
  scrollGesture: ReturnType<typeof Gesture.Exclusive>,
  onSheetScroll: ReturnType<typeof useAnimatedScrollHandler>,
): ReactNode[] | undefined {
  const siblings = Children.toArray(nodes);
  for (const [index, child] of siblings.entries()) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue;
    const replace = (replacement: ReactNode) =>
      siblings.map((sibling, siblingIndex) => siblingIndex === index ? replacement : sibling);
    if (child.type === View || child.type === Fragment) {
      const nested = connectScrollView(child.props.children, scrollGesture, onSheetScroll);
      if (nested) return replace(cloneElement(child, {}, nested));
    }
    if (!isValidElement<ScrollProps>(child) || child.type !== ScrollView || child.props.horizontal || child.props.onScroll) continue;
    return replace(
      <GestureDetector key={child.key} gesture={scrollGesture} touchAction="pan-y">
        <SheetScrollView {...child.props} scrollEventThrottle={16} onScroll={onSheetScroll} />
      </GestureDetector>
    );
  }
  return undefined;
}

function playSettleHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function DragSheet({ visible, onClose, onDismiss, title, height, allowExpand = false, showCloseButton = true, children }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [viewportHeight, setViewportHeight] = useState(screenHeight);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [unoccludedHeight, setUnoccludedHeight] = useState(screenHeight);
  // Keep the native modal in place until the sheet and backdrop finish exiting.
  const [presented, setPresented] = useState(visible);
  if (visible && !presented) setPresented(true);
  const modalVisible = visible || presented;
  const wasVisible = useRef(false);

  useEffect(() => {
    const justClosed = wasVisible.current && !modalVisible;
    wasVisible.current = modalVisible;
    if (Platform.OS !== 'ios' && justClosed && onDismiss) {
      const frame = requestAnimationFrame(onDismiss);
      return () => cancelAnimationFrame(frame);
    }
  }, [modalVisible, onDismiss]);

  useEffect(() => {
    if (!modalVisible || Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      const { height: keyboard, screenY } = event.endCoordinates;
      setKeyboardHeight(Math.max(keyboard, Dimensions.get('screen').height - screenY));
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [modalVisible]);

  const android = Platform.OS === 'android';
  // The Android dialog may already resize for the IME. Reserve only the overlap left in its viewport.
  const resizedBy = Math.max(0, unoccludedHeight - viewportHeight);
  const keyboardOffset = android && keyboardHeight > 0 ? Math.max(0, keyboardHeight - resizedBy) : 0;
  const availableHeight = Math.max(1, Math.min(screenHeight, viewportHeight) - insets.top - keyboardOffset);
  const collapsedHeight = Math.max(1, Math.min(height ?? screenHeight * 0.67, availableHeight));
  const expandedHeight = Math.min(screenHeight * 0.92, availableHeight);
  const expandDistance = allowExpand ? Math.max(0, expandedHeight - collapsedHeight) : 0;
  const reducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  // -1 is hidden, 0 is collapsed, and 1 is expanded.
  const position = useSharedValue(-1);
  const snap = useSharedValue(0);
  const startPosition = useSharedValue(0);
  const startTranslation = useSharedValue(0);
  const scrollOffset = useSharedValue(0);
  const touchStart = useSharedValue({ x: 0, y: 0, active: false });

  useEffect(() => {
    if (!modalVisible) return;
    if (visible) {
      position.set(reducedMotion ? snap.get() : withTiming(snap.get(), SHEET_TIMING));
      return () => cancelAnimation(position);
    }

    let closing = true;
    const finishExit = () => {
      if (!closing) return;
      snap.set(0);
      scrollOffset.set(0);
      setExpanded(false);
      setKeyboardHeight(0);
      setPresented(false);
    };
    position.set(withTiming(-1, SHEET_TIMING, (finished) => {
      if (finished) scheduleOnRN(finishExit);
    }));
    return () => {
      closing = false;
      cancelAnimation(position);
    };
  }, [modalVisible, position, reducedMotion, scrollOffset, snap, visible]);

  const { headerPan, scrollGesture, settle } = useMemo(() => {
    const settle = (target: -1 | 0 | 1, velocity = 0) => {
      'worklet';
      if (target === -1) {
        scheduleOnRN(onClose);
        return;
      }
      if (snap.get() !== target) scheduleOnRN(playSettleHaptic);
      snap.set(target);
      if (reducedMotion || target === 1) {
        scheduleOnRN(setExpanded, target === 1);
      }
      position.set(withSpring(target, {
        ...SPRING,
        velocity,
        overshootClamping: true,
      }, (finished) => {
        'worklet';
        if (!finished) return;
        if (!reducedMotion && target === 0) scheduleOnRN(setExpanded, false);
      }));
    };

    const pan = () => Gesture.Pan().enabled(visible)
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
        const projected = offset + project(-velocityY, 0.996);
        const target = !success ? (snap.get() === 1 ? 1 : 0)
          : projected < -collapsedHeight * 0.3 ? -1
            : expandDistance > 0 && projected > expandDistance * 0.45 ? 1 : 0;
        if (target === -1) scheduleOnRN(playSettleHaptic);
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
  }, [collapsedHeight, expandDistance, onClose, position, reducedMotion, scrollOffset, snap, startPosition, startTranslation, touchStart, visible]);

  const sheetStyle = useAnimatedStyle(() => {
    const progress = position.get();
    const visibleExpansion = Math.min(1, progress) * expandDistance;
    return {
      opacity: reducedMotion && !visible ? 0 : 1,
      transform: [{ translateY: reducedMotion
        ? (expanded ? 0 : expandDistance)
        : expandDistance - (progress >= 0 ? visibleExpansion : 0) + Math.max(0, -progress) * collapsedHeight }],
    };
  });
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: reducedMotion ? Number(visible) : interpolate(position.get(), [-1, 0], [0, 1], Extrapolation.CLAMP),
  }));
  const dividerStyle = useAnimatedStyle(() => ({ opacity: scrollOffset.get() > 1 ? 1 : 0 }));
  const onSheetScroll = useAnimatedScrollHandler((event) => {
    scrollOffset.set(event.contentOffset.y + (event.contentInset?.top ?? 0));
  });

  const connectedChildren = useMemo(
    () => modalVisible ? connectScrollView(children, scrollGesture, onSheetScroll) ?? children : null,
    [children, modalVisible, onSheetScroll, scrollGesture],
  );

  const sheetNode = (
    <Animated.View accessibilityViewIsModal style={[styles.sheet, { height: collapsedHeight + expandDistance }, sheetStyle]}>
      <View style={[styles.inner, { paddingBottom: keyboardHeight > 0 ? Math.max(insets.bottom, 12) : insets.bottom }]}>
        <GestureDetector gesture={headerPan}>
          <View style={styles.header} collapsable={false}>
            <View style={styles.handle} />
            {(title || showCloseButton || expandDistance > 0) && (
              <View style={styles.headerRow}>
                {title ? <Text accessibilityRole="header" style={styles.title}>{title}</Text> : <View style={styles.body} />}
                {expandDistance > 0 && (
                  <Button variant="ghost" size="sm" className="min-h-8 rounded-full px-2.5" accessibilityState={{ expanded }}
                    onPress={() => scheduleOnUI(settle, expanded ? 0 : 1)}>
                    <Text className="text-xs text-text-secondary">{expanded ? '收起' : '展开'}</Text>
                  </Button>
                )}
                {showCloseButton && (
                  <PressableScale
                    style={styles.closeTouch}
                    accessibilityLabel="关闭面板"
                    onPress={onClose}>
                    <View style={styles.closeButton}>
                      <AppIcon sf="xmark" fallback={X} size={16} weight="semibold" color={colors.ink} />
                    </View>
                  </PressableScale>
                )}
              </View>
            )}
            <Animated.View pointerEvents="none" style={[styles.divider, dividerStyle]} />
          </View>
        </GestureDetector>
        <View style={styles.body}>{connectedChildren}</View>
      </View>
    </Animated.View>
  );

  return (
    <Modal visible={modalVisible} transparent animationType="none" onRequestClose={onClose} onDismiss={onDismiss}>
      <GestureHandlerRootView style={styles.body} pointerEvents={visible ? 'auto' : 'none'} onLayout={android ? ({ nativeEvent: { layout } }) => {
        if (!Keyboard.isVisible() && layout.height >= screenHeight - insets.top - insets.bottom - 24) {
          setUnoccludedHeight(layout.height);
        }
        setViewportHeight(layout.height);
      } : undefined}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭面板"
            focusable={!showCloseButton}
            aria-hidden={showCloseButton}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        {Platform.OS === 'android' ? (
          <View pointerEvents="box-none" style={[styles.root, { marginBottom: keyboardOffset }]}>
            {sheetNode}
          </View>
        ) : (
          <KeyboardAvoidingView
            behavior="height"
            enabled
            pointerEvents="box-none"
            style={styles.root}
            onLayout={({ nativeEvent: { layout } }) => setViewportHeight(layout.height)}
          >
            {sheetNode}
          </KeyboardAvoidingView>
        )}
      </GestureHandlerRootView>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: 'continuous',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  inner: { flex: 1 },
  header: { minHeight: 54, paddingTop: 10, paddingBottom: 6, paddingHorizontal: spacing.xl },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.borderStrong,
    marginBottom: 6,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 44 },
  title: { flex: 1, color: colors.ink, fontSize: 17, fontWeight: '600', letterSpacing: -0.25 },
  closeTouch: { width: 44, height: 44, minWidth: 44, minHeight: 44, borderRadius: 22 },
  closeButton: {
    width: 44, height: 44, borderRadius: 22,
    overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth,
  },
  divider: { position: 'absolute', bottom: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  body: { flex: 1 },
});
