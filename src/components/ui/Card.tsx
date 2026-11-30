import type { ComponentPropsWithRef } from 'react';
import { View } from 'react-native';

import { cn } from '@/lib/utils';

import { Text } from './Text';

type ViewProps = ComponentPropsWithRef<typeof View>;
type TextProps = ComponentPropsWithRef<typeof Text>;

export function Card({ className, ...props }: ViewProps) {
  return <View {...props} className={cn('gap-4 rounded-2xl border border-border bg-surface py-4', className)} />;
}

export function CardHeader({ className, ...props }: ViewProps) {
  return <View {...props} className={cn('gap-1 px-4', className)} />;
}

export function CardTitle({ className, ...props }: TextProps) {
  return <Text accessibilityRole="header" {...props} className={cn('text-lg font-semibold', className)} />;
}

export function CardDescription({ className, ...props }: TextProps) {
  return <Text {...props} className={cn('text-sm text-text-secondary', className)} />;
}

export function CardContent({ className, ...props }: ViewProps) {
  return <View {...props} className={cn('px-4', className)} />;
}

export function CardFooter({ className, ...props }: ViewProps) {
  return <View {...props} className={cn('flex-row items-center gap-2 px-4', className)} />;
}
