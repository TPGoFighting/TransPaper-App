import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { useResolveClassNames } from 'uniwind';

import { PressableScale } from '@/components/motion/PressableScale';
import { cn } from '@/lib/utils';

import { TextClassContext } from './Text';

const buttonVariants = cva('min-h-12 min-w-12 flex-row items-center justify-center gap-2 rounded-xl', {
  variants: {
    variant: {
      default: 'bg-primary',
      secondary: 'border border-blue-border bg-blue-soft',
      outline: 'border border-border bg-surface',
      ghost: 'bg-transparent',
      destructive: 'border border-red-border bg-red-soft',
    },
    size: {
      default: 'h-12 px-4',
      sm: 'h-12 px-3',
      lg: 'h-14 px-6',
      icon: 'size-12',
    },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});

const buttonTextVariants = cva('font-semibold', {
  variants: {
    variant: {
      default: 'text-on-primary',
      secondary: 'text-blue-accent',
      outline: 'text-ink',
      ghost: 'text-ink',
      destructive: 'text-red',
    },
    size: { default: 'text-base', sm: 'text-sm', lg: 'text-lg', icon: 'text-base' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});

type ButtonProps = ComponentProps<typeof PressableScale> & VariantProps<typeof buttonVariants> & {
  className?: string;
};

export function Button({ variant, size, className, children, disabled, style, ...props }: ButtonProps) {
  const resolvedStyle = useResolveClassNames(cn(buttonVariants({ variant, size }), disabled && 'opacity-50', className));

  return (
    <TextClassContext.Provider value={buttonTextVariants({ variant, size })}>
      <PressableScale {...props} disabled={disabled} style={[resolvedStyle, style]}>
        {children}
      </PressableScale>
    </TextClassContext.Provider>
  );
}
