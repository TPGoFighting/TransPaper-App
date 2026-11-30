import type { ComponentPropsWithRef } from 'react';
import { View } from 'react-native';

import { cn } from '@/lib/utils';

export function Skeleton({ className, ...props }: ComponentPropsWithRef<typeof View>) {
  return <View accessible={false} {...props} className={cn('rounded-xl bg-surface-subtle', className)} />;
}
