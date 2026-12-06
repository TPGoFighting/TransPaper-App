import { ChevronRight } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppIcon } from '@/components/apple/AppIcon';
import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';

import { Text } from './Text';

export function DirectoryRow({
  label,
  detail,
  onPress,
  disabled,
  expanded,
  disclosure,
  icon,
  destructive = false,
  isLast = false,
  insetDivider = false,
}: {
  label: string;
  detail?: string;
  onPress: () => void;
  disabled?: boolean;
  expanded?: boolean;
  disclosure?: ReactNode;
  icon?: ReactNode;
  destructive?: boolean;
  isLast?: boolean;
  insetDivider?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={disabled && styles.disabled}>
      <PressableScale
        accessibilityRole="button"
        accessibilityState={{ expanded, disabled }}
        disabled={disabled}
        onPress={onPress}
        style={styles.row}
      >
        {icon}
        <Text
          className="min-w-0 flex-1 text-[15.5px] leading-[21px] font-normal"
          style={destructive ? { color: colors.redText } : undefined}
        >
          {label}
        </Text>
        <View style={styles.trailing}>
          {detail && <Text className="shrink text-right text-[14.5px] text-text-secondary tabular-nums">{detail}</Text>}
          {disclosure !== undefined ? disclosure : (
            <AppIcon sf="chevron.right" fallback={ChevronRight} size={14} weight="semibold" color={colors.textMuted} />
          )}
        </View>
      </PressableScale>
      {!isLast && (
        <View
          pointerEvents="none"
          style={[
            styles.separator,
            { backgroundColor: colors.border },
            insetDivider && icon ? styles.insetSeparator : null,
          ]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 50,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  trailing: { maxWidth: '58%', flexDirection: 'row', alignItems: 'center', gap: 6 },
  separator: { height: StyleSheet.hairlineWidth },
  insetSeparator: { marginLeft: 41 },
  disabled: { opacity: 0.5 },
});
