import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentPropsWithRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { cn } from '@/lib/utils';

import { TextClassContext } from './Text';

const badgeVariants = cva('flex-row items-center gap-1 self-start rounded-full px-2 py-0.5', {
  variants: {
    variant: {
      default: 'border-border bg-surface-subtle',
      secondary: 'border-border bg-grouped-canvas',
      blue: 'border-blue-border bg-blue-soft',
      green: 'border-green-border bg-green-soft',
      orange: 'border-orange-border bg-orange-soft',
      red: 'border-red-border bg-red-soft',
      yellow: 'border-yellow-border bg-yellow-soft',
      outline: 'border-border bg-transparent',
    },
  },
  defaultVariants: { variant: 'default' },
});

const badgeTextVariants = cva('text-[11px] leading-[14px] font-semibold', {
  variants: {
    variant: {
      default: 'text-ink',
      secondary: 'text-text-secondary',
      blue: 'text-blue-text',
      green: 'text-green-text',
      orange: 'text-orange-text',
      red: 'text-red-text',
      yellow: 'text-yellow-text',
      outline: 'text-ink',
    },
  },
  defaultVariants: { variant: 'default' },
});

type BadgeProps = ComponentPropsWithRef<typeof View> & VariantProps<typeof badgeVariants>;

export function Badge({ variant, className, children, style, ...props }: BadgeProps) {
  return (
    <TextClassContext.Provider value={badgeTextVariants({ variant })}>
      <View {...props} className={cn(badgeVariants({ variant }), className)} style={[styles.pill, style]}>
        {children}
      </View>
    </TextClassContext.Provider>
  );
}

const styles = StyleSheet.create({
  pill: { borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth },
});
