import type { ComponentPropsWithRef } from 'react';
import { View } from 'react-native';

import { cn } from '@/lib/utils';

type SeparatorProps = ComponentPropsWithRef<typeof View> & {
  orientation?: 'horizontal' | 'vertical';
};

export function Separator({ className, orientation = 'horizontal', ...props }: SeparatorProps) {
  return (
    <View
      {...props}
      className={cn('shrink-0 self-stretch bg-border', orientation === 'horizontal' ? 'h-px' : 'w-px', className)}
    />
  );
}
