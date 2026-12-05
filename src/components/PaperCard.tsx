import { memo, useCallback, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { prefetchPaperDetail, type PaperSummary } from '@/api/tpaper';
import { PressableScale } from '@/components/motion/PressableScale';
import { ProgressLine } from '@/components/motion/ProgressLine';
import { Text } from '@/components/ui/Text';
import { getPaperSchool } from '@/lib/paper-view';
import { useTheme } from '@/theme/ThemeProvider';

type PaperCardProps = {
  paper: Pick<PaperSummary, 'id' | 'title'> & Partial<Omit<PaperSummary, 'id' | 'title'>>;
  onPress: (id: string) => void;
  progress?: { answered: number; wrong: number };
  showSource?: boolean;
  footer?: ReactNode;
};

export { getPaperSchool };

export const PaperCard = memo(function PaperCard({ paper, onPress, progress, showSource = true, footer }: PaperCardProps) {
  const { colors } = useTheme();
  const handlePressIn = useCallback(() => {
    prefetchPaperDetail(paper.id);
  }, [paper.id]);
  const handlePress = useCallback(() => {
    onPress(paper.id);
  }, [onPress, paper.id]);
  const total = Math.max(0, paper.questionCount ?? 0);
  const answered = Math.min(Math.max(progress?.answered ?? 0, 0), total);
  const wrong = progress?.wrong ?? 0;
  const isMock = paper.generationKind === 'mock-material' || paper.generationKind === 'mock-paper';
  const source = showSource && (isMock ? '模拟' : paper.isSample ? '样例' : paper.isSample === false ? '自建' : '');
  const count = answered > 0 ? `${answered}/${total}` : total > 0 ? `${total} 题` : '';

  return (
    <PressableScale onPressIn={handlePressIn} onPress={handlePress}
      accessibilityLabel={[paper.title, source, count, wrong > 0 && `错 ${wrong} 题`].filter(Boolean).join('，')}
      style={[styles.row, { borderBottomColor: colors.border }]}>
      <View className="flex-row items-center gap-3">
        <Text className="min-w-0 flex-1 text-[15.5px] leading-[22px] font-medium" numberOfLines={2}>{paper.title}</Text>
        {!!count && <Text className="shrink-0 text-xs text-text-secondary tabular-nums">{count}</Text>}
      </View>
      {answered > 0 && (
        <View className="flex-row items-center gap-3">
          <ProgressLine value={answered} total={total} style={styles.progress} />
          {wrong > 0 && <Text className="text-xs text-red-text tabular-nums">错 {wrong}</Text>}
        </View>
      )}
      {footer}
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  row: { gap: 9, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  progress: { flex: 1 },
});
