import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { StyleSheet } from 'react-native';
import { useResolveClassNames } from 'uniwind';

import { PressableScale } from '@/components/motion/PressableScale';
import { cn } from '@/lib/utils';

import { TextClassContext } from './Text';

const buttonVariants = cva('flex-row items-center justify-center gap-2', {
  variants: {
    variant: {
      default: 'bg-primary',
      navy: 'bg-navy-deep',
      secondary: 'border-border bg-surface-subtle',
      outline: 'border-border bg-surface',
      ghost: 'bg-transparent',
      destructive: 'border-red-border bg-red-soft',
    },
    size: {
      xs: 'min-h-[36px] gap-1.5 rounded-[10px] px-3 py-1',
      sm: 'min-h-[40px] gap-1.5 rounded-[12px] px-3.5 py-1.5',
      default: 'min-h-[44px] rounded-[14px] px-4 py-2',
      lg: 'min-h-[50px] rounded-full px-5 py-2.5',
      icon: 'min-h-[44px] min-w-[44px] rounded-full',
    },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});

const buttonTextVariants = cva('shrink text-[15px] leading-5 font-semibold', {
  variants: {
    variant: {
      default: 'text-on-primary',
      navy: 'text-on-navy',
      secondary: 'text-ink',
      outline: 'text-ink',
      ghost: 'text-ink',
      destructive: 'text-red-text',
    },
  },
  defaultVariants: { variant: 'default' },
});

type ButtonProps = ComponentProps<typeof PressableScale> & VariantProps<typeof buttonVariants> & {
  className?: string;
};

export function Button({ variant, size, className, children, disabled, style, hitSlop, ...props }: ButtonProps) {
  const resolvedStyle = useResolveClassNames(cn(buttonVariants({ variant, size }), disabled && 'opacity-50', className));
  const resolvedHitSlop = hitSlop ?? (size === 'xs' || size === 'sm' ? 4 : 0);
  const bordered = variant === 'secondary' || variant === 'outline' || variant === 'destructive';

  return (
    <TextClassContext.Provider value={buttonTextVariants({ variant })}>
      <PressableScale {...props} hitSlop={resolvedHitSlop} disabled={disabled}
        style={[styles.continuous, bordered && styles.hairline, resolvedStyle, style]}>
        {children}
      </PressableScale>
    </TextClassContext.Provider>
  );
}

const styles = StyleSheet.create({
  continuous: { borderCurve: 'continuous' },
  hairline: { borderWidth: StyleSheet.hairlineWidth },
});
