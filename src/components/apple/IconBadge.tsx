import type { SFSymbol, SymbolWeight } from 'expo-symbols';
import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { AppIcon } from './AppIcon';

type IconBadgeProps = {
  sf: SFSymbol;
  fallback: LucideIcon;
  color: string;
  size?: number;
  weight?: SymbolWeight;
  dimmed?: boolean;
};

export function IconBadge({ sf, fallback, color, size = 16, weight = 'semibold', dimmed = false }: IconBadgeProps) {
  return (
    <View style={[styles.badge, { backgroundColor: color, opacity: dimmed ? 0.45 : 1 }]}>
      <AppIcon sf={sf} fallback={fallback} size={size} color="#FFFFFF" weight={weight} strokeWidth={2} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    width: 29,
    height: 29,
    borderRadius: 7,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
