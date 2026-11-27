import { useMemo } from 'react';
import { Image, StyleSheet } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';
import { radii, type ThemeColors } from '@/theme/tokens';

const images = {
  greet: require('@/assets/brand/mascot-greet.png'),
  think: require('@/assets/brand/mascot-think.png'),
  notes: require('@/assets/brand/mascot-notes.png'),
  focus: require('@/assets/brand/mascot-focus.png'),
  like: require('@/assets/brand/mascot-like.png'),
  read: require('@/assets/brand/mascot-read.png'),
  phone: require('@/assets/brand/mascot-phone.png'),
  logo: require('@/assets/brand/tp-logo.png'),
};

export type MascotPose = keyof typeof images;

const breath = {
  animationName: {
    '0%, 100%': { opacity: 0.65 },
    '50%': { opacity: 1 },
  },
  animationDuration: '2800ms',
  animationIterationCount: 'infinite',
  animationTimingFunction: 'ease-in-out',
} as const;

export function MascotView({
  pose,
  size = 96,
  breathe = false,
}: {
  pose: MascotPose;
  size?: number;
  breathe?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();
  const image = <Image source={images[pose]} style={{ width: size, height: size }} resizeMode="contain" />;
  if (!breathe) return image;

  return (
    <Animated.View style={styles.container}>
      <Animated.View pointerEvents="none" style={[styles.halo, !reducedMotion && breath]} />
      {image}
    </Animated.View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { alignSelf: 'flex-start' },
  halo: {
    ...StyleSheet.absoluteFill,
    borderRadius: radii.pill,
    backgroundColor: colors.blueSurface,
  },
});
