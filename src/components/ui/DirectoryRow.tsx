import { ChevronRight } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';

import { Text } from './Text';

export function DirectoryRow({ label, detail, onPress, disabled, expanded, disclosure }: {
  label: string;
  detail?: string;
  onPress: () => void;
  disabled?: boolean;
  expanded?: boolean;
  disclosure?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityState={{ expanded, disabled }}
      disabled={disabled} onPress={onPress}
      style={[styles.row, { borderBottomColor: colors.border }, disabled && styles.disabled]}>
      <Text className="min-w-0 flex-1 text-sm leading-5">{label}</Text>
      <View style={styles.trailing}>
        {detail && <Text className="shrink text-right text-xs text-text-secondary tabular-nums">{detail}</Text>}
        {disclosure ?? <ChevronRight size={14} color={colors.textMuted} />}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 52, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  trailing: { maxWidth: '58%', flexDirection: 'row', alignItems: 'center', gap: 4 },
  disabled: { opacity: 0.5 },
});
