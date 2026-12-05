import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { BookOpen, Home, User } from 'lucide-react-native';
import { useEffect, useId, useRef, useState } from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { Text } from '@/components/ui/Text';
import { WorkbenchActionProvider } from '@/context/WorkbenchActionContext';
import { useTheme } from '@/theme/ThemeProvider';

type TabLayout = { x: number; width: number };
const dockSpring = { duration: 280, dampingRatio: 0.96 };

function AppTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { colors } = useTheme();
  const fade = useId();
  const { reportTabBarHeight } = useToast();
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  const [layouts, setLayouts] = useState<Record<string, TabLayout>>({});
  const activeKey = state.routes[state.index]?.key;
  const measured = useRef(false);
  const visible = useSharedValue(keyboardVisible ? 0 : 1);
  const activeX = useSharedValue(0);
  const activeWidth = useSharedValue(0);
  const reduced = useReducedMotion();

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    visible.set(reduced ? Number(!keyboardVisible) : withTiming(Number(!keyboardVisible), { duration: 160 }));
  }, [keyboardVisible, reduced, visible]);

  const active = layouts[activeKey];
  useEffect(() => {
    if (!active) return;
    const animate = measured.current && !reduced;
    activeX.set(animate ? withSpring(active.x, dockSpring) : active.x);
    activeWidth.set(animate ? withSpring(active.width, dockSpring) : active.width);
    measured.current = true;
  }, [active, activeWidth, activeX, reduced]);

  const motion = useAnimatedStyle(() => ({
    opacity: visible.get(),
    transform: [{ translateY: reduced ? 0 : 120 * (1 - visible.get()) }],
  }));
  const indicator = useAnimatedStyle(() => ({
    width: activeWidth.get(),
    transform: [{ translateX: activeX.get() }],
  }));

  const bottom = Math.max(insets.bottom, 10);
  return (
    <>
      <Animated.View pointerEvents="none" aria-hidden style={[styles.scrim, { height: 118 + bottom }, motion]}>
        <Svg width="100%" height="100%" accessible={false}>
          <Defs>
            <LinearGradient id={fade} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={colors.canvas} stopOpacity={0} />
              <Stop offset="28%" stopColor={colors.canvas} stopOpacity={0.72} />
              <Stop offset="52%" stopColor={colors.canvas} stopOpacity={0.98} />
              <Stop offset="100%" stopColor={colors.canvas} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={'url(#' + fade + ')'} />
        </Svg>
      </Animated.View>
      <Animated.View
        pointerEvents={keyboardVisible ? 'none' : 'box-none'}
        accessibilityElementsHidden={keyboardVisible}
        importantForAccessibility={keyboardVisible ? 'no-hide-descendants' : 'auto'}
        style={[styles.floating, { bottom, left: insets.left, right: insets.right }, motion]}>
        <View pointerEvents="box-none" style={styles.row}
          onLayout={({ nativeEvent: { layout } }) => reportTabBarHeight(layout.height + bottom - insets.bottom)}>
          <View accessibilityRole="tablist" style={[styles.dock, { backgroundColor: colors.surfaceSubtle, borderColor: colors.glassBorder }]}>
            <Animated.View pointerEvents="none" style={[
              styles.indicator, { backgroundColor: colors.surface, borderColor: colors.glassBorder, shadowColor: colors.scrim }, indicator,
            ]} />
            {state.routes.map((route, index) => {
              const selected = state.index === index;
              const { options } = descriptors[route.key];
              const Icon = route.name === 'index' ? Home : route.name === 'library' ? BookOpen : User;
              return (
                <PressableScale
                  key={route.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={options.tabBarAccessibilityLabel ?? options.title}
                  testID={options.tabBarButtonTestID}
                  style={styles.tab}
                  onLayout={({ nativeEvent: { layout: { x, width } } }) => {
                    setLayouts((previous) => previous[route.key]?.x === x && previous[route.key]?.width === width
                      ? previous : { ...previous, [route.key]: { x, width } });
                  }}
                  onPress={() => {
                    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                    if (selected || event.defaultPrevented) return;
                    void Haptics.selectionAsync().catch(() => {});
                    navigateToTab(route.key);
                  }}
                  onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}>
                  <Icon color={selected ? colors.ink : colors.textSecondary} size={15} />
                  <Text numberOfLines={1}
                    className={selected ? 'shrink text-xs font-semibold' : 'shrink text-xs text-text-secondary'}>{options.title}</Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', zIndex: 19, bottom: 0, left: 0, right: 0 },
  floating: { position: 'absolute', zIndex: 20, alignItems: 'center' },
  row: { width: '100%', maxWidth: 404, paddingHorizontal: 24 },
  dock: { height: 54, flexDirection: 'row', alignItems: 'center', padding: 4, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth },
  indicator: {
    position: 'absolute', top: 4, bottom: 4, left: 0, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth,
    ...(Platform.OS !== 'android' && { shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }),
  },
  tab: {
    flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 3, zIndex: 1,
    borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
  },
});

export default function TabsLayout() {
  return (
    <WorkbenchActionProvider>
      <Tabs tabBar={(props) => <AppTabBar {...props} />} screenOptions={{ animation: 'none', headerShown: false }}>
        <Tabs.Screen name="index" options={{ title: '工作台', lazy: false }} />
        <Tabs.Screen name="library" options={{ title: '试卷' }} />
        <Tabs.Screen name="me" options={{ title: '我的' }} />
      </Tabs>
    </WorkbenchActionProvider>
  );
}
