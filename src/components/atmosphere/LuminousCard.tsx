import { useId, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { MascotView, type MascotPose } from '@/components/MascotView';
import { useTheme } from '@/theme/ThemeProvider';

export function LuminousCard({ children, className, mascot, mascotSize = 64, variant = 'luminous' }: {
  children: ReactNode;
  className?: string;
  mascot?: MascotPose;
  mascotSize?: number;
  variant?: 'luminous' | 'clean';
}) {
  const { colors, isDark } = useTheme();
  const id = useId();
  return (
    <View
      className={className}
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          marginTop: mascot ? mascotSize * 0.48 : 0,
          shadowColor: isDark ? '#000000' : '#25446B',
          shadowOpacity: isDark ? 0.28 : 0.09,
        },
      ]}>
      {!!mascot && (
        <View pointerEvents="none" style={[styles.mascot, { top: -mascotSize * 0.62, height: mascotSize * 0.62 }]}>
          <MascotView pose={mascot} size={mascotSize} />
        </View>
      )}
      {variant === 'luminous' && (
        <View pointerEvents="none" style={styles.clip}>
          <Svg width="100%" height="100%" accessible={false}>
            <Defs>
              <RadialGradient id={id} cx="22%" cy="18%" rx="78%" ry="82%">
                <Stop offset="0%" stopColor={colors.aiGlowStart} stopOpacity={0.85} />
                <Stop offset="54%" stopColor={colors.aiGlowMid} stopOpacity={0.45} />
                <Stop offset="100%" stopColor={colors.surface} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={'url(#' + id + ')'} />
          </Svg>
        </View>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 26, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  clip: { ...StyleSheet.absoluteFill, borderRadius: 26, overflow: 'hidden' },
  mascot: { position: 'absolute', right: 18, overflow: 'hidden' },
});
