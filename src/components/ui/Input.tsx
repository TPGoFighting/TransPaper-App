import type { ComponentPropsWithRef } from 'react';
import { TextInput } from 'react-native';

import { cn } from '@/lib/utils';

type InputProps = ComponentPropsWithRef<typeof TextInput>;

export function Input({ className, multiline, ...props }: InputProps) {
  return (
    <TextInput
      underlineColorAndroid="transparent"
      placeholderTextColorClassName="accent-text-muted"
      {...props}
      multiline={multiline}
      className={cn(
        'rounded-xl border border-border bg-surface px-3.5 text-[15px] text-ink focus:border-blue-accent disabled:opacity-50',
        multiline ? 'min-h-12 py-2' : 'h-11 py-0',
        className,
      )}
    />
  );
}
