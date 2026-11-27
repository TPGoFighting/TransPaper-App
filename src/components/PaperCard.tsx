import { useMemo } from 'react';
import { ChevronRight, FileText } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import type { PaperSummary } from '@/api/tpaper';
import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import { getSubjectAccent, type ThemeColors } from '@/theme/tokens';

type PaperCardProps = {
  paper: Pick<PaperSummary, 'title'> &
    Partial<Pick<PaperSummary, 'subject' | 'questionCount'>>;
  onPress: () => void;
  progress?: { answered: number; wrong: number };
};

export function PaperCard({ paper, onPress, progress }: PaperCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const total = paper.questionCount ?? 0;
  const answered = Math.min(progress?.answered ?? 0, total);
  const accent = getSubjectAccent(colors, paper.subject);
  const details = [
    paper.subject,
    paper.questionCount !== undefined ? `${total} 题` : null,
  ].filter(Boolean).join(' · ');

  return (
    <PressableScale onPress={onPress} style={styles.card}>
      <View style={styles.row}>
        <View style={[styles.badge, { backgroundColor: accent + '14' }]}><FileText color={accent} size={18} /></View>
        <View style={styles.content}>
          <Text numberOfLines={1} style={styles.title}>{paper.title}</Text>
          {details ? <Text numberOfLines={1} style={styles.details}>{details}</Text> : null}
        </View>
        {total > 0 && <Text style={styles.pill} accessibilityLabel={`已答 ${answered} / ${total} 题`}>{answered}/{total}</Text>}
        <ChevronRight color={colors.textSecondary} size={16} />
      </View>
      {total > 0 && (
        <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel="答题进度"
          accessibilityValue={{ min: 0, max: total, now: answered }}>
          <View style={[styles.fill, { width: `${answered / total * 100}%` }]} />
        </View>
      )}
    </PressableScale>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: {
    minHeight: 68,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11 },
  badge: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1, minWidth: 0, gap: 3 },
  title: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  details: { color: colors.textSecondary, fontSize: 12 },
  pill: {
    backgroundColor: colors.blueSoft,
    color: colors.blueAccent,
    overflow: 'hidden',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  track: { height: 2.5, marginHorizontal: 12, marginBottom: 9, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.blueSurface },
  fill: { height: '100%', backgroundColor: colors.blueAccent },
});
