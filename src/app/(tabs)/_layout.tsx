import { useMemo } from 'react';
import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { BookOpen, FilePlus2, User } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

function AppTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View accessibilityRole="tablist" style={[styles.barArea, {
      paddingBottom: Math.max(insets.bottom, 6),
      paddingLeft: insets.left + 20,
      paddingRight: insets.right + 20,
    }]}>
      <View style={styles.bar}>
        {state.routes.map((route, index) => {
          const selected = state.index === index;
          const { options } = descriptors[route.key];
          const color = selected ? colors.blueAccent : colors.textSecondary;
          const Icon = route.name === 'index' ? FilePlus2 : route.name === 'library' ? BookOpen : User;

          return (
            <PressableScale
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={options.tabBarAccessibilityLabel}
              testID={options.tabBarButtonTestID}
              style={[styles.tab, selected && styles.active]}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (selected || event.defaultPrevented) return;
                void Haptics.selectionAsync().catch(() => {});
                navigateToTab(route.key);
              }}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}>
              <Icon color={color} size={18} />
              <Text style={[styles.label, { color }]}>{options.title}</Text>
            </PressableScale>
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

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  barArea: { alignItems: 'center', backgroundColor: colors.surface, paddingTop: 6 },
  bar: {
    width: '100%', maxWidth: 420, flexDirection: 'row', gap: 4, padding: 4,
    backgroundColor: colors.surfaceSubtle, borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border, borderRadius: 999,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minWidth: 0,
    borderRadius: 999,
  },
  active: { backgroundColor: colors.blueSurface },
  label: { fontSize: 14, fontWeight: '700' },
});
