import type { SFSymbol, SymbolWeight } from 'expo-symbols';
import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

import { AppIcon } from './AppIcon';

type IconBadgeProps = {
  sf: SFSymbol;
  fallback: LucideIcon;
  /** @deprecated Icon colors are supplied by the theme. */
  color?: string;
  size?: number;
  weight?: SymbolWeight;
  dimmed?: boolean;
};

export function IconBadge({ sf, fallback, size = 16, weight = 'semibold', dimmed = false }: IconBadgeProps) {
  const { colors } = useTheme();
  const symbol = sf.replace(/\.fill$/, '') as SFSymbol;
  const ink = symbol === 'flame' ? colors.orange : colors.ink;
  return (
    <View style={[styles.badge, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border, opacity: dimmed ? 0.45 : 1 }]}>
      <AppIcon sf={symbol} fallback={fallback} size={size} color={ink} weight={weight} strokeWidth={1.75} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    width: 29,
    height: 29,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
