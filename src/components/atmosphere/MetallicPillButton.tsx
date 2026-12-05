import type { ComponentProps, ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { PressableScale } from '@/components/motion/PressableScale';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

type Props = Omit<ComponentProps<typeof PressableScale>, 'children' | 'style' | 'onPress'> & {
  label: string;
  icon?: ReactNode;
  variant?: 'navy' | 'glass' | 'heroGlass';
  onPress: () => void;
  className?: string;
};

export function MetallicPillButton({
  label, icon, variant = 'navy', onPress, disabled, className = '', ...props
}: Props) {
  const { colors } = useTheme();
  const layout = useResolveClassNames(className);
  const navy = variant === 'navy';
  const heroGlass = variant === 'heroGlass';
  const fill = heroGlass ? colors.heroGlass : colors.surface;
  const border = heroGlass ? colors.heroGlassBorder : colors.glassBorder;
  const ink = navy ? colors.onNavy : colors.ink;
  return (
    <PressableScale
      {...props}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.pill,
        { backgroundColor: navy ? colors.navyDeep : fill, borderColor: border, borderWidth: navy ? 0 : StyleSheet.hairlineWidth },
        variant === 'glass' && Platform.OS !== 'android' && [styles.glassShadow, { shadowColor: colors.scrim }],
        disabled && { opacity: 0.55 },
        layout,
      ]}>
      {icon && <View style={styles.foreground}>{icon}</View>}
      <Text className="shrink text-center text-sm font-medium" style={[styles.foreground, { color: ink }]}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  pill: { minHeight: 46, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 6 },
  glassShadow: { shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  foreground: { zIndex: 1 },
});
