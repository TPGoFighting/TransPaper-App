import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { BookOpen, FilePlus2, User } from 'lucide-react-native';
import { View } from 'react-native';

import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

function AppTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { colors } = useTheme();
  return (
    <View className="items-center bg-canvas pt-1 pb-2" style={{
      paddingBottom: Math.max(insets.bottom, 8) + 4,
      paddingLeft: insets.left + 16,
      paddingRight: insets.right + 16,
    }}>
      <WhiteGridBackground />
      <View accessibilityRole="tablist" className="w-full max-w-[420px] flex-row gap-1 rounded-[24px] border border-border bg-surface p-1.5 shadow-md">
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
                ? 'h-10 flex-1 gap-1.5 rounded-[18px] bg-blue-surface px-1'
                : 'h-10 flex-1 gap-1.5 rounded-[18px] px-1'}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (selected || event.defaultPrevented) return;
                void Haptics.selectionAsync().catch(() => {});
                navigateToTab(route.key);
              }}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}>
              <Icon color={selected ? colors.blueAccent : colors.textSecondary} size={18} />
              <Text numberOfLines={1} className={selected ? 'shrink text-center text-sm font-bold text-blue-accent' : 'shrink text-center text-sm text-text-secondary'}>
                {options.title}
              </Text>
            </Button>
          );
        })}
      </View>
    </View>
  );
}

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
