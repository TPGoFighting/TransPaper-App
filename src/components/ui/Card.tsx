import type { ComponentPropsWithRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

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
      className={cn('gap-2.5 rounded-[20px] bg-surface p-4', className)}
      style={[{
        borderCurve: 'continuous',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: isDark ? colors.glassBorder : 'rgba(60, 60, 67, 0.08)',
        ...(Platform.OS !== 'android' && {
          shadowColor: colors.scrim,
          shadowOpacity: isDark ? 0.18 : 0.04,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 2 },
        }),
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
