import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { BookOpen, Home, User } from 'lucide-react-native';
import { useEffect, useId, useRef, useState } from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle, useReducedMotion, useSharedValue, withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { AppIcon } from '@/components/apple/AppIcon';
import { GlassSurface, useLiquidGlassActive } from '@/components/apple/GlassSurface';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { EASE_OUT } from '@/components/motion/worklets';
import { Text } from '@/components/ui/Text';
import { WorkbenchActionProvider } from '@/context/WorkbenchActionContext';
import { useTheme } from '@/theme/ThemeProvider';

type TabLayout = { x: number; width: number };
const dockMotion = { duration: 140, easing: EASE_OUT };

function AppTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { colors, isDark } = useTheme();
  const liquidGlassActive = useLiquidGlassActive();
  const fade = useId();
  const { reportTabBarHeight } = useToast();
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  const [layouts, setLayouts] = useState<Record<string, TabLayout>>({});
  const activeKey = state.routes[state.index]?.key;
  const measured = useRef(false);
  const visible = useSharedValue(keyboardVisible ? 0 : 1);
  const activeX = useSharedValue(0);
  const activeScale = useSharedValue(1);
  const indicatorVisible = useSharedValue(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    visible.set(reduced ? Number(!keyboardVisible) : withTiming(Number(!keyboardVisible), dockMotion));
  }, [keyboardVisible, reduced, visible]);

  const active = layouts[activeKey];
  const indicatorWidth = layouts[state.routes[0]?.key]?.width || active?.width || 1;
  useEffect(() => {
    if (!active) {
      measured.current = false;
      indicatorVisible.set(false);
      return;
    }
    const animate = measured.current && !reduced;
    const scale = active.width / indicatorWidth;
    activeX.set(animate ? withTiming(active.x, dockMotion) : active.x);
    activeScale.set(animate ? withTiming(scale, dockMotion) : scale);
    indicatorVisible.set(true);
    measured.current = true;
  }, [active, activeScale, activeX, indicatorVisible, indicatorWidth, reduced]);

  const motion = useAnimatedStyle(() => ({
    opacity: reduced ? Number(!keyboardVisible) : visible.get(),
    transform: [{ translateY: reduced ? 0 : 120 * (1 - visible.get()) }],
  }));
  const indicator = useAnimatedStyle(() => ({
    opacity: indicatorVisible.get() ? 1 : 0,
    transform: [{ translateX: activeX.get() }, { scaleX: activeScale.get() }],
  }));

  const bottom = Math.max(insets.bottom, 10);
  return (
    <>
      <Animated.View pointerEvents="none" aria-hidden style={[styles.scrim, { height: 76 + bottom }, motion]}>
        <Svg width="100%" height="100%">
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
          <GlassSurface
            accessibilityRole="tablist"
            glassStyle="regular"
            interactive
            fallbackColor={colors.glassFill}
            fallbackBorderColor={colors.glassBorder}
            style={[
              styles.dock,
              Platform.OS !== 'android' && {
                shadowColor: colors.scrim,
                shadowOpacity: isDark ? 0.34 : 0.10,
                shadowRadius: 18,
                shadowOffset: { width: 0, height: 6 },
              },
            ]}>
            <Animated.View pointerEvents="none" style={[
              styles.indicator,
              { width: indicatorWidth },
              liquidGlassActive
                ? {
                    backgroundColor: isDark ? 'rgba(78, 142, 255, 0.20)' : 'rgba(29, 99, 237, 0.12)',
                    borderWidth: 0,
                  }
                : {
                    backgroundColor: colors.blueSoft,
                    borderColor: colors.blueBorder,
                  },
              indicator,
            ]} />
            {state.routes.map((route, index) => {
              const selected = state.index === index;
              const { options } = descriptors[route.key];
              const Icon = route.name === 'index' ? Home : route.name === 'library' ? BookOpen : User;
              const sf = route.name === 'index'
                ? (selected ? 'house.fill' : 'house')
                : route.name === 'library'
                  ? (selected ? 'books.vertical.fill' : 'books.vertical')
                  : (selected ? 'person.fill' : 'person');
              const tint = selected ? colors.blueAccent : colors.textSecondary;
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
                  <AppIcon sf={sf} fallback={Icon} color={tint} size={17} weight={selected ? 'semibold' : 'regular'} />
                  <Text
                    numberOfLines={1}
                    style={{ color: tint }}
                    className={selected ? 'shrink text-[12px] font-semibold' : 'shrink text-[12px] font-medium'}>
                    {options.title}
                  </Text>
                </PressableScale>
              );
            })}
          </GlassSurface>
        </View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', zIndex: 19, bottom: 0, left: 0, right: 0 },
  floating: { position: 'absolute', zIndex: 20, alignItems: 'center' },
  row: { width: '100%', maxWidth: 404, paddingHorizontal: 24 },
  dock: {
    height: 58, flexDirection: 'row', alignItems: 'center', padding: 4,
    borderRadius: 999, borderCurve: 'continuous', overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  indicator: {
    position: 'absolute', top: 4, bottom: 4, left: 0, borderRadius: 999, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth,
    transformOrigin: 'left center',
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
