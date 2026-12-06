import type { ComponentProps, ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { GlassSurface } from '@/components/apple/GlassSurface';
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
  const useGlass = !navy && Platform.OS === 'ios';

  const content = (
    <>
      {icon && <View style={styles.foreground}>{icon}</View>}
      <Text className="shrink text-center text-[15px] font-semibold" style={[styles.foreground, { color: ink }]}>{label}</Text>
    </>
  );

  if (useGlass) {
    return (
      <PressableScale
        {...props}
        disabled={disabled}
        onPress={onPress}
        style={[
          styles.pillShell,
          Platform.OS !== 'android' && variant === 'glass' && [styles.glassShadow, { shadowColor: colors.scrim }],
          disabled && { opacity: 0.55 },
          layout,
        ]}>
        <GlassSurface
          glassStyle="regular"
          interactive
          fallbackColor={fill}
          fallbackBorderColor={border}
          style={styles.pillInner}>
          {content}
        </GlassSurface>
      </PressableScale>
    );
  }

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
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  pill: { minHeight: 48, borderRadius: 999, borderCurve: 'continuous', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 6 },
  pillShell: { minHeight: 48, borderRadius: 999, borderCurve: 'continuous' },
  pillInner: { minHeight: 48, borderRadius: 999, borderCurve: 'continuous', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 6 },
  glassShadow: { shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  foreground: { zIndex: 1 },
});
