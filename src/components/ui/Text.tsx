import { Slot } from '@rn-primitives/slot';
import { createContext, useContext, type ComponentPropsWithRef } from 'react';
import { Text as NativeText } from 'react-native';

import { cn } from '@/lib/utils';

export const TextClassContext = createContext<string | undefined>(undefined);

type TextProps = ComponentPropsWithRef<typeof NativeText> & { asChild?: boolean };

export function Text({ asChild, className, ...props }: TextProps) {
  const inheritedClassName = useContext(TextClassContext);
  const classes = cn('text-base text-ink', inheritedClassName, className);

  if (asChild) {
    return <Slot<typeof NativeText> {...props} className={classes} />;
  }

  return <NativeText {...props} className={classes} />;
}
