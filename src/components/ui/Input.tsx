import type { ComponentPropsWithRef } from 'react';
import { TextInput } from 'react-native';

import { cn } from '@/lib/utils';

type InputProps = ComponentPropsWithRef<typeof TextInput>;

export function Input({ className, ...props }: InputProps) {
  return (
    <TextInput
      underlineColorAndroid="transparent"
      placeholderTextColorClassName="accent-text-muted"
      {...props}
      className={cn(
        'min-h-12 rounded-xl border border-border bg-surface px-3 py-2 text-base text-ink focus:border-blue-accent disabled:opacity-50',
        className,
      )}
    />
  );
}
