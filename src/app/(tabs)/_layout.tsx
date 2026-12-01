import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { BookOpen, FilePlus2, User } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { useToast } from '@/components/motion/ToastHost';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

function AppTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { colors } = useTheme();
  const { reportTabBarHeight } = useToast();
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  const measuredHeight = useSharedValue(Math.max(insets.bottom, 6) + 58);
  const visibility = useSharedValue(keyboardVisible ? 0 : 1);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    visibility.set(withTiming(keyboardVisible ? 0 : 1, { duration: 160, reduceMotion: ReduceMotion.System }));
  }, [keyboardVisible, visibility]);

  const motion = useAnimatedStyle(() => ({
    height: measuredHeight.get() * visibility.get(),
    opacity: visibility.get(),
  }));

  return (
    <Animated.View
      pointerEvents={keyboardVisible ? 'none' : 'auto'}
      accessibilityElementsHidden={keyboardVisible}
      importantForAccessibility={keyboardVisible ? 'no-hide-descendants' : 'auto'}
      style={[styles.clip, motion]}>
      <View
        className="items-center bg-canvas pt-1"
        onLayout={({ nativeEvent: { layout } }) => {
          measuredHeight.set(layout.height);
          reportTabBarHeight(Math.max(0, layout.height - insets.bottom));
        }}
        style={{
          ...styles.content,
          paddingBottom: Math.max(insets.bottom, 6) + 2,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
        }}>
        <WhiteGridBackground />
        <View accessibilityRole="tablist" className="w-full max-w-[420px] flex-row gap-1 rounded-[24px] border border-border bg-surface p-1 shadow-md">
          {state.routes.map((route, index) => {
            const selected = state.index === index;
            const { options } = descriptors[route.key];
            const Icon = route.name === 'index' ? FilePlus2 : route.name === 'library' ? BookOpen : User;

            return (
              <Button
                key={route.key}
                variant="ghost"
                accessibilityRole="tab"
                aria-selected={selected}
                accessibilityLabel={options.tabBarAccessibilityLabel}
                testID={options.tabBarButtonTestID}
                className={selected
                  ? 'min-h-[42px] flex-1 gap-1.5 rounded-[18px] bg-blue-surface px-1 py-0'
                  : 'min-h-[42px] flex-1 gap-1.5 rounded-[18px] px-1 py-0'}
                onPress={() => {
                  const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                  if (selected || event.defaultPrevented) return;
                  void Haptics.selectionAsync().catch(() => {});
                  navigateToTab(route.key);
                }}
                onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}>
                <Icon color={selected ? colors.blueText : colors.textSecondary} size={18} />
                <Text className={selected ? 'shrink text-center text-xs font-bold text-blue-text' : 'shrink text-center text-xs text-text-secondary'}>
                  {options.title}
                </Text>
              </Button>
            );
          })}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden', flexShrink: 0 },
  content: { position: 'absolute', top: 0, left: 0, right: 0 },
});

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <AppTabBar {...props} />}
      screenOptions={{ animation: 'none', headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: '工作台', lazy: false }} />
      <Tabs.Screen name="library" options={{ title: '试卷库' }} />
      <Tabs.Screen name="me" options={{ title: '我的' }} />
    </Tabs>
  );
}
