import { useId, type ComponentProps, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useResolveClassNames } from 'uniwind';

import { PressableScale } from '@/components/motion/PressableScale';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

export function NavyGradient({ orb = false }: { orb?: boolean }) {
  const id = useId();
  return (
    <View pointerEvents="none" style={styles.gradient}>
      <Svg width="100%" height="100%" accessible={false}>
        <Defs>
          <LinearGradient id={id + '-base'} x1="12%" y1="100%" x2="88%" y2="0%">
            <Stop offset="0%" stopColor="#0E2036" />
            <Stop offset="58%" stopColor="#1B395E" />
            <Stop offset="100%" stopColor="#142B47" />
          </LinearGradient>
          <RadialGradient id={id + '-dome'} cx="50%" cy="4%" rx="72%" ry="52%">
            <Stop offset="0%" stopColor="#9CD0FF" stopOpacity={0.48} />
            <Stop offset="56%" stopColor="#3E74AB" stopOpacity={0.15} />
            <Stop offset="100%" stopColor="#3E74AB" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={id + '-bounce'} cx="50%" cy="98%" rx="55%" ry="35%">
            <Stop offset="0%" stopColor="#4F86BE" stopOpacity={0.28} />
            <Stop offset="100%" stopColor="#4F86BE" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={'url(#' + id + '-base)'} />
        <Rect width="100%" height="100%" fill={'url(#' + id + '-dome)'} />
        <Rect width="100%" height="100%" fill={'url(#' + id + '-bounce)'} />
      </Svg>
      <View style={[styles.rim, orb && styles.orbRim]} />
    </View>
  );
}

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
  gradient: { ...StyleSheet.absoluteFill, borderRadius: 999, overflow: 'hidden' },
  rim: { ...StyleSheet.absoluteFill, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.30)' },
  orbRim: { borderColor: 'rgba(186, 222, 255, 0.52)', borderWidth: 1.25 },
});
