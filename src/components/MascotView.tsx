import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

const images = {
  greet: require('@/assets/brand/mascot-greet.png'),
  think: require('@/assets/brand/mascot-think.png'),
  notes: require('@/assets/brand/mascot-notes.png'),
  focus: require('@/assets/brand/mascot-focus.png'),
  like: require('@/assets/brand/mascot-like.png'),
  read: require('@/assets/brand/mascot-read.png'),
  phone: require('@/assets/brand/mascot-phone.png'),
  logo: require('@/assets/brand/tp-logo.png'),
  spark: require('@/assets/brand/mascot-spark.png'),
  portrait: require('@/assets/brand/mascot-portrait.png'),
  rest: require('@/assets/brand/mascot-rest.png'),
};

export type MascotPose = keyof typeof images;

const loop = { animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' } as const;
const breath = {
  ...loop,
  animationName: { '0%, 100%': { opacity: 0.23 }, '50%': { opacity: 0.45 } },
  animationDuration: '2800ms',
} as const;
const floating = {
  ...loop,
  animationName: {
    '0%, 100%': { transform: [{ translateY: 0 }] },
    '50%': { transform: [{ translateY: -4 }] },
  },
  animationDuration: '3200ms',
} as const;

export function MascotView({ pose, size = 96, breathe = false, float = false }: {
  pose: MascotPose;
  size?: number;
  breathe?: boolean;
  float?: boolean;
}) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const artwork = <Image accessible={false} source={images[pose]} style={{ width: size, height: size }} contentFit="contain" />;
  const image = pose !== 'greet' ? artwork : (
    <View pointerEvents="none" aria-hidden>
      {/* The open outline at the bottom of the greeting artwork leaves the hoodie transparent. */}
      <Svg width={size} height={size} viewBox="0 0 480 466" style={StyleSheet.absoluteFill} accessible={false}>
        <Path fill="#FFFFFF" d="M 10 370 C 20 347 30 328 47 318 Q 53 291 66 282 Q 89 316 131 309 Q 147 320 134 352 Q 149 372 118 451 C 73 440 30 409 10 370 Z" />
        <Path fill="#FFFFFF" d="M 118 450 Q 148 380 136 353 Q 146 327 143 310 C 161 291 177 274 194 257 Q 219 255 245 279 L 289 322 Q 325 304 354 284 Q 392 284 397 312 Q 420 327 418 350 C 447 365 461 409 468 453 Q 299 470 118 450 Z" />
      </Svg>
      {artwork}
    </View>
  );
  if (!breathe && !float) return image;
  return (
    <View pointerEvents="none" style={styles.container}>
      {breathe && (
        <Animated.View style={[styles.halo, { backgroundColor: colors.blueSurface }, !reducedMotion && breath]} />
      )}
      {float && !reducedMotion ? <Animated.View style={floating}>{image}</Animated.View> : image}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignSelf: 'flex-start' },
  halo: { position: 'absolute', left: '8%', right: '8%', top: '20%', bottom: '4%', borderRadius: 999, opacity: 0.45 },
});
