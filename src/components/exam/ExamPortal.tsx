import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useEffect, useState } from 'react';
import { ChevronRight, ClipboardList, History, Play, RotateCcw } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { SamplePaper } from '@/api/tpaper';
import { MascotView } from '@/components/MascotView';
import { PressableScale } from '@/components/motion/PressableScale';
import { loadExamProgress, type ExamProgress } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

const logo = require('@/assets/brand/tp-logo.png');

type Props = {
  paper: SamplePaper;
  answered: number;
  choiceScore: number;
  choiceMax: number;
  wrongCount: number;
  history: ExamProgress['history'];
  onStart: () => void;
  onReview: () => void;
  onOverview: () => void;
  onSection: (index: number) => void;
};

export function ExamPortal({
  paper, answered, choiceScore, choiceMax, wrongCount, history,
  onStart, onReview, onOverview, onSection,
}: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [resumeNumber, setResumeNumber] = useState<number>();
  const { bottom } = useSafeAreaInsets();
  const sections = new Map<string, { index: number; count: number }>();
  paper.questions.forEach((question, index) => {
    const name = question.section || '试题';
    const existing = sections.get(name);
    if (existing) existing.count += 1;
    else sections.set(name, { index, count: 1 });
  });
  const total = paper.questions.length;
  const canResume = answered > 0 && answered < total;

  useEffect(() => {
    if (!canResume) return;
    let active = true;
    void loadExamProgress(slug ?? paper.id).then(({ answers }) => {
      if (!active) return;
      const firstUnanswered = paper.questions.findIndex(({ id }) => !answers[id]?.trim());
      if (firstUnanswered >= 0) setResumeNumber(firstUnanswered + 1);
    }).catch(() => {});
    return () => { active = false; };
  }, [canResume, paper, slug]);

  return (
    <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom + 20 }]}>
      <View style={styles.brand}>
        <View style={styles.brandCopy}>
          <View style={styles.brandMark}>
            <Image source={logo} style={styles.logo} contentFit="contain" />
            <Text style={styles.wordmark}>TransPaper</Text>
          </View>
          <Text style={styles.meta}>{[paper.subject, `${paper.totalPoints} 分`, `${paper.durationMinutes} 分钟`].filter(Boolean).join(' · ')}</Text>
        </View>
        <MascotView pose="read" size={58} />
      </View>
      <View style={styles.stats}>
        {[
          { label: '总题', value: total },
          { label: '已答', value: answered },
          { label: '正确率', value: choiceMax ? `${Math.round(choiceScore / choiceMax * 100)}%` : '—' },
          { label: '错题', value: wrongCount },
        ].map(({ label, value }, index) => (
          <View key={label} style={[styles.stat, index > 0 && styles.statDivider]}
            accessibilityLabel={label === '正确率' ? `单选得分率 ${value}` : undefined}>
            <Text style={styles.value}>{value}</Text>
            <Text style={styles.meta}>{label}</Text>
          </View>
        ))}
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel="答题进度"
        accessibilityValue={{ min: 0, max: Math.max(1, total), now: answered }}>
        <View style={[styles.fill, { width: total ? `${answered / total * 100}%` : '0%' }]} />
      </View>
      <View style={styles.buttons}>
        <PressableScale disabled={!total} onPress={onStart} style={[styles.button, styles.primary, !total && styles.disabled]}>
          <View style={styles.buttonLine}>
            <Play size={17} color={colors.onPrimary} />
            <Text style={[styles.buttonText, styles.primaryText]}>{canResume ? `继续刷题 · 第 ${resumeNumber ?? answered + 1} 题` : '开始刷题'}</Text>
          </View>
        </PressableScale>
        <View style={styles.row}>
          <PressableScale disabled={!wrongCount} onPress={onReview} style={[styles.button, styles.half, styles.review, !wrongCount && styles.disabled]}>
            <View style={styles.buttonLine}>
              <RotateCcw size={16} color={colors.red} />
              <Text style={[styles.buttonText, styles.reviewText]}>错题回顾</Text>
            </View>
          </PressableScale>
          <PressableScale disabled={!total} onPress={onOverview} style={[styles.button, styles.half, !total && styles.disabled]}>
            <View style={styles.buttonLine}>
              <ClipboardList size={16} color={colors.ink} />
              <Text style={styles.buttonText}>试题总览</Text>
            </View>
          </PressableScale>
        </View>
      </View>
      {sections.size > 0 && (
        <>
          <Text accessibilityRole="header" style={styles.heading}>章节</Text>
          <View style={styles.chapters}>
            {Array.from(sections).map(([name, { index, count }], order) => (
              <PressableScale key={name} onPress={() => onSection(index)}
                style={[styles.chapter, order > 0 && styles.chapterDivider]}>
                <Text style={styles.chapterIndex}>{String(order + 1).padStart(2, '0')}</Text>
                <Text style={[styles.buttonText, styles.chapterTitle]}>{name}</Text>
                <View style={styles.chapterCount}>
                  <Text style={styles.meta}>{count} 题</Text>
                  <ChevronRight size={16} color={colors.textSecondary} />
                </View>
              </PressableScale>
            ))}
          </View>
        </>
      )}
      {history.length > 0 && (
        <View style={styles.history}>
          <View style={styles.row}>
            <History size={17} color={colors.textSecondary} />
            <Text accessibilityRole="header" style={styles.heading}>历史得分</Text>
          </View>
          {history.map(({ date, score, total }, index) => (
            <View key={`${date}-${index}`} style={styles.historyRow}>
              <Text style={styles.meta}>{new Date(date).toLocaleString('zh-CN')}</Text>
              <Text style={styles.buttonText}>{score} / {total} 分</Text>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  body: { paddingHorizontal: 18, paddingTop: 8, gap: 12 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  brandCopy: { flex: 1, minWidth: 0, gap: 5 },
  brandMark: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logo: { width: 28, height: 28 },
  wordmark: { flexShrink: 1, fontSize: 24, fontWeight: '800', letterSpacing: -0.6, color: colors.ink },
  meta: { fontSize: 13, color: colors.textSecondary },
  stats: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface },
  stat: { flex: 1, minWidth: 0, gap: 3, alignItems: 'center', paddingVertical: 9, paddingHorizontal: 2 },
  statDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  value: { fontSize: 19, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
  track: { height: 3, borderRadius: 2, backgroundColor: colors.blueSurface, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.blueAccent },
  buttons: { gap: 8, marginVertical: 4 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  half: { flex: 1 },
  button: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 8, gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
  buttonLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  primary: { backgroundColor: colors.primary, borderColor: colors.primary },
  review: { borderColor: colors.redBorder },
  disabled: { opacity: 0.5 },
  buttonText: { flexShrink: 1, fontSize: 14, fontWeight: '700', color: colors.ink },
  reviewText: { color: colors.red },
  primaryText: { color: colors.onPrimary },
  heading: { fontSize: 16, fontWeight: '800', color: colors.ink },
  chapters: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface, overflow: 'hidden' },
  chapter: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  chapterDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  chapterIndex: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  chapterTitle: { flex: 1 },
  chapterCount: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  history: { gap: 10, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
  historyRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
});
