import * as Haptics from 'expo-haptics';
import { ChevronDown, ChevronUp, ClipboardList } from 'lucide-react-native';
import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';
import { scaleFontSize } from '@/theme/typography';

type Props = {
  bottomInset: number;
  busy: boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  canSubmitExam: boolean;
  onPrevious: () => void;
  onOpenDrawer: () => void;
  onPrimaryAction: () => void;
};

export const ExamFooterControls = memo(function ExamFooterControls({
  bottomInset,
  busy,
  hasPrevious,
  hasNext,
  canSubmitExam,
  onPrevious,
  onOpenDrawer,
  onPrimaryAction,
}: Props) {
  const { colors, fontScale, appFontFamily } = useTheme();
  const styles = useMemo(() => createStyles(colors, fontScale, appFontFamily), [appFontFamily, colors, fontScale]);

  const primaryLabel = hasNext ? '下一题' : canSubmitExam ? '交卷' : '返回大盘';

  return (
    <View style={[styles.footer, { paddingBottom: Math.max(bottomInset, 8) }]}>
      <PressableScale
        disabled={busy || !hasPrevious}
        onPress={() => {
          void Haptics.selectionAsync().catch(() => {});
          onPrevious();
        }}
        style={[styles.action, styles.footerAction, styles.footerSide, (busy || !hasPrevious) && styles.disabled]}>
        <View style={styles.navLabel}>
          <ChevronUp size={16} color={colors.ink} />
          <Text style={styles.smallButton}>上一题</Text>
        </View>
      </PressableScale>
      <PressableScale
        disabled={busy}
        onPress={() => {
          void Haptics.selectionAsync().catch(() => {});
          onOpenDrawer();
        }}
        style={[styles.action, styles.footerAction, busy && styles.disabled]}>
        <View style={styles.navLabel}>
          <ClipboardList size={16} color={colors.ink} />
          <Text style={styles.smallButton}>答题卡</Text>
        </View>
      </PressableScale>
      <PressableScale
        disabled={busy}
        onPress={() => {
          if (!hasNext && canSubmitExam) {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          } else {
            void Haptics.selectionAsync().catch(() => {});
          }
          onPrimaryAction();
        }}
        style={[styles.action, styles.footerAction, styles.footerSide, styles.primary, busy && styles.disabled]}>
        <View style={styles.navLabel}>
          <Text style={styles.primaryText}>{primaryLabel}</Text>
          {hasNext && <ChevronDown size={16} color={colors.onPrimary} />}
        </View>
      </PressableScale>
    </View>
  );
});

const createStyles = (colors: ThemeColors, fontScale = 1, appFontFamily?: string) => {
  const fontRule = appFontFamily ? { fontFamily: appFontFamily } : undefined;
  return StyleSheet.create({
    footer: {
      flexDirection: 'row',
      paddingHorizontal: 20,
      paddingTop: 10,
      gap: 10,
      backgroundColor: colors.canvas,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    footerSide: { flex: 1 },
    footerAction: { minHeight: 44 },
    action: {
      minHeight: 46,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 14,
      borderRadius: 999,
      backgroundColor: colors.surfaceSubtle,
      overflow: 'hidden',
    },
    navLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
    },
    primary: {
      backgroundColor: colors.primary,
    },
    smallButton: {
      flexShrink: 1,
      fontSize: scaleFontSize(13, fontScale),
      fontWeight: '600',
      color: colors.ink,
      ...fontRule,
    },
    primaryText: {
      flexShrink: 1,
      fontSize: scaleFontSize(13, fontScale),
      fontWeight: '600',
      color: colors.onPrimary,
      ...fontRule,
    },
    disabled: {
      opacity: 0.42,
    },
  });
};
