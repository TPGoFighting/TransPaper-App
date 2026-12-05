import type { ComponentPropsWithRef } from 'react';
import { View } from 'react-native';

import { cn } from '@/lib/utils';
import { useTheme } from '@/theme/ThemeProvider';

import { Text } from './Text';

type ViewProps = ComponentPropsWithRef<typeof View>;
type TextProps = ComponentPropsWithRef<typeof Text>;

export function Card({ className, style, ...props }: ViewProps) {
  const { colors, isDark } = useTheme();
  return (
    <View
      {...props}
      className={cn('gap-2 rounded-[26px] bg-surface p-3', className)}
      style={[{
        shadowColor: colors.scrim,
        shadowOpacity: isDark ? 0.12 : 0.06,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 1,
      }, style]}
    />
  );
}

export function CardHeader({ className, ...props }: ViewProps) {
  return <View {...props} className={cn('gap-1', className)} />;
}

export function CardTitle({ className, ...props }: TextProps) {
  return <Text accessibilityRole="header" {...props} className={cn('text-[15px] leading-5 font-semibold', className)} />;
}

export function CardDescription({ className, ...props }: TextProps) {
  return <Text {...props} className={cn('text-sm text-text-secondary', className)} />;
}

export function CardContent(props: ViewProps) {
  return <View {...props} />;
}

export function CardFooter({ className, ...props }: ViewProps) {
  return <View {...props} className={cn('flex-row items-center gap-2', className)} />;
}
