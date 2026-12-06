import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useEffect, useState, type ComponentProps } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

export function useReduceTransparency(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((value) => { if (active) setReduced(value); })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', (value) => {
      if (active) setReduced(value);
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  return reduced;
}

type GlassSurfaceProps = Omit<ComponentProps<typeof View>, 'style'> & {
  glassStyle?: 'regular' | 'clear';
  interactive?: boolean;
  tintColor?: string;
  fallbackColor?: string;
  fallbackBorderColor?: string;
  style?: StyleProp<ViewStyle>;
};

const glassCapable = Platform.OS === 'ios' && (() => {
  try {
    return isLiquidGlassAvailable();
  } catch {
    return false;
  }
})();

export function useLiquidGlassActive(): boolean {
  const reduceTransparency = useReduceTransparency();
  return glassCapable && !reduceTransparency;
}

export function GlassSurface({
  glassStyle = 'regular',
  interactive = false,
  tintColor,
  fallbackColor,
  fallbackBorderColor,
  style,
  children,
  ...rest
}: GlassSurfaceProps) {
  const { colors, isDark } = useTheme();
  const reduceTransparency = useReduceTransparency();

  if (glassCapable && !reduceTransparency) {
    return (
      <GlassView
        glassEffectStyle={glassStyle}
        isInteractive={interactive}
        tintColor={tintColor}
        colorScheme={isDark ? 'dark' : 'light'}
        style={[styles.continuous, style]}
        {...rest}
      >
        {children}
      </GlassView>
    );
  }

  return (
    <View
      style={[
        styles.continuous,
        {
          backgroundColor: fallbackColor ?? colors.glassFill,
          borderColor: fallbackBorderColor ?? colors.glassBorder,
          borderWidth: StyleSheet.hairlineWidth,
        },
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  continuous: {
    borderCurve: 'continuous',
  },
});
