import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { useResolveClassNames } from 'uniwind';

import { PressableScale } from '@/components/motion/PressableScale';
import { cn } from '@/lib/utils';

import { TextClassContext } from './Text';

// Override PressableScale's 48dp layout minimum. Its hitSlop still expands the touch area.
const buttonVariants = cva('min-h-0 min-w-0 flex-row items-center justify-center gap-2', {
  variants: {
    variant: {
      default: 'bg-primary',
      secondary: 'border border-blue-border bg-blue-soft',
      outline: 'border border-border bg-surface',
      ghost: 'bg-transparent',
      destructive: 'border border-red-border bg-red-soft',
    },
    size: {
      xs: 'h-8 gap-1.5 rounded-lg px-2.5',
      sm: 'h-9 gap-1.5 rounded-xl px-3.5',
      default: 'h-11 rounded-xl px-4',
      lg: 'h-12 rounded-2xl px-5',
      icon: 'size-10 rounded-xl',
    },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});

const buttonTextVariants = cva('shrink font-semibold', {
  variants: {
    variant: {
      default: 'text-on-primary',
      secondary: 'text-blue-accent',
      outline: 'text-ink',
      ghost: 'text-ink',
      destructive: 'text-red',
    },
    size: { xs: 'text-xs', sm: 'text-sm', default: 'text-base', lg: 'text-lg', icon: 'text-base' },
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
