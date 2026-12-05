import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { useResolveClassNames } from 'uniwind';

import { PressableScale } from '@/components/motion/PressableScale';
import { cn } from '@/lib/utils';

import { TextClassContext } from './Text';

const buttonVariants = cva('flex-row items-center justify-center gap-2', {
  variants: {
    variant: {
      default: 'bg-primary',
      navy: 'bg-navy-deep',
      secondary: 'border border-blue-border bg-blue-soft',
      outline: 'border border-border bg-surface',
      ghost: 'bg-transparent',
      destructive: 'border border-red-border bg-red-soft',
    },
    size: {
      xs: 'min-h-9 gap-1.5 rounded-lg px-2.5 py-1',
      sm: 'min-h-[38px] gap-1.5 rounded-xl px-3 py-1.5',
      default: 'min-h-11 rounded-xl px-4 py-2',
      lg: 'min-h-11 rounded-2xl px-4 py-2',
      icon: 'min-h-10 min-w-10 rounded-xl',
    },
  },
  compoundVariants: [
    { size: 'default', variant: ['secondary', 'outline', 'ghost', 'destructive'], className: 'min-h-[38px]' },
  ],
  defaultVariants: { variant: 'default', size: 'default' },
});

const buttonTextVariants = cva('shrink text-sm leading-5 font-semibold', {
  variants: {
    variant: {
      default: 'text-on-primary',
      navy: 'text-on-navy',
      secondary: 'text-blue-text',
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

export function Button({ variant, size, className, children, disabled, style, ...props }: ButtonProps) {
  const resolvedStyle = useResolveClassNames(cn(buttonVariants({ variant, size }), disabled && 'opacity-50', className));

  return (
    <TextClassContext.Provider value={buttonTextVariants({ variant })}>
      <PressableScale {...props} disabled={disabled} style={[resolvedStyle, style]}>
        {children}
      </PressableScale>
    </TextClassContext.Provider>
  );
}
