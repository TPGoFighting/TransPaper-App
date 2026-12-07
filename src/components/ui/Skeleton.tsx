import { useEffect, type ComponentPropsWithRef } from 'react';
import type { View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { useResolveClassNames } from 'uniwind';

import { cn } from '@/lib/utils';

export function Skeleton({ className, style, ...props }: ComponentPropsWithRef<typeof View>) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0.9);
  const appearance = useResolveClassNames(cn('rounded-xl bg-surface-subtle', className));
  useEffect(() => {
    if (reduced) return;
    opacity.set(withRepeat(withTiming(0.45, { duration: 850, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(opacity);
  }, [opacity, reduced]);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return <Animated.View accessible={false} {...props} style={[appearance, style, !reduced && pulse]} />;
}
