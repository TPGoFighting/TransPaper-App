import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

export function AtmosphericBackdrop({ height, scrollY, tone = 'hero' }: {
  height?: number;
  scrollY?: SharedValue<number>;
  tone?: 'hero' | 'soft';
}) {
  const { colors, isDark } = useTheme();
  const id = useId();
  const washHeight = height ?? (tone === 'hero' ? 415 : 240);
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateY: scrollY ? -Math.max(0, Math.min(washHeight, scrollY.get())) : 0 }],
  }));

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}>
      <Animated.View style={[{ height: washHeight }, motion]}>
        <Svg width="100%" height="100%" accessible={false}>
          <Defs>
            <LinearGradient id={id + '-wash'} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={colors.heroStart} />
              <Stop offset={tone === 'hero' ? '67%' : '51%'} stopColor={colors.heroStart} />
              <Stop offset={tone === 'hero' ? '83%' : '73%'} stopColor={colors.heroMid} />
              <Stop offset="100%" stopColor={colors.heroEnd} />
            </LinearGradient>
            <RadialGradient id={id + '-mist'} cx="83%" cy="39%" rx="50%" ry="45%">
              <Stop offset="0%" stopColor={colors.aiGlowStart} stopOpacity={isDark ? 0.24 : 0.16} />
              <Stop offset="100%" stopColor={colors.aiGlowStart} stopOpacity={0} />
            </RadialGradient>
            <LinearGradient id={id + '-contrast'} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={colors.navyDeep} stopOpacity={0} />
              <Stop offset="12%" stopColor={colors.navyDeep} stopOpacity={0.27} />
              <Stop offset={tone === 'hero' ? '70%' : '56%'} stopColor={colors.navyDeep} stopOpacity={0.27} />
              <Stop offset={tone === 'hero' ? '87%' : '76%'} stopColor={colors.navyDeep} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={'url(#' + id + '-wash)'} />
          <Rect width="100%" height="100%" fill={'url(#' + id + '-mist)'} />
          {!isDark && <Rect width="100%" height="100%" fill={'url(#' + id + '-contrast)'} />}
        </Svg>
      </Animated.View>
    </View>
  );
}
