import { ChevronRight, ClipboardList, Clock, History, Play, RotateCcw } from 'lucide-react-native';
import { Fragment } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useResolveClassNames } from 'uniwind';

import type { SamplePaper } from '@/api/tpaper';
import { PressableScale } from '@/components/motion/PressableScale';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import type { ExamProgress } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

type Props = {
  paper: SamplePaper;
  answered: number;
  choiceScore: number;
  choiceMax: number;
  wrongCount: number;
  history: ExamProgress['history'];
  resumeNumber?: number;
  onStart: () => void;
  examLabel: string;
  onExam: () => void;
  onReview: () => void;
  onOverview: () => void;
  onSection: (index: number) => void;
};

export function ExamPortal({
  paper, answered, choiceScore, choiceMax, wrongCount, history, resumeNumber,
  onStart, examLabel, onExam, onReview, onOverview, onSection,
}: Props) {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const button = useResolveClassNames('flex-row items-center justify-center gap-2 rounded-xl px-3');
  const primary = useResolveClassNames('min-h-[44px] bg-primary');
  const secondary = useResolveClassNames('min-h-[38px] min-w-0 flex-1 border border-border bg-surface');
  const review = useResolveClassNames('border-red-border bg-red-soft');
  const section = useResolveClassNames('min-h-[44px] w-full flex-row items-center gap-2 px-3 py-1');
  const sections = new Map<string, { index: number; count: number }>();
  paper.questions.forEach((question, index) => {
    const name = question.section || '试题';
    const existing = sections.get(name);
    if (existing) existing.count += 1;
    else sections.set(name, { index, count: 1 });
  });
  const total = paper.questions.length;
  const stats = [
    { label: '总题', value: total },
    { label: '已答', value: answered },
    { label: '选择题得分', accessibilityLabel: '选择题得分率', value: choiceMax ? `${Math.round(choiceScore / choiceMax * 100)}%` : '—' },
    { label: '错题', value: wrongCount },
  ];

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: bottom + 12 }}>
      <View className="mx-auto w-full max-w-2xl gap-3 px-3 pt-2.5">
        <Card className="gap-2.5 p-3">
          <CardHeader className="gap-1">
            <CardTitle className="text-[17px] leading-[22px] font-bold">{paper.title}</CardTitle>
            {!!paper.titleEn && paper.titleEn.trim() !== paper.title.trim() && <CardDescription className="text-xs leading-4">{paper.titleEn}</CardDescription>}
            {!![paper.subject, paper.school, paper.grade].some((value) => value?.trim()) && (
              <Text className="text-xs leading-4 text-text-secondary">
                {[paper.subject, paper.school, paper.grade].map((value) => value?.trim()).filter(Boolean).join(' · ')}
              </Text>
            )}
            <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
              <Text className="text-xs font-semibold tabular-nums">总分 {paper.totalPoints} 分</Text>
              <View className="flex-row items-center gap-1.5">
                <Clock size={13} color={colors.textSecondary} />
                <Text className="text-xs text-text-secondary tabular-nums">{paper.durationMinutes} 分钟</Text>
              </View>
            </View>
          </CardHeader>
          <CardContent className="gap-2">
            <View className="flex-row overflow-hidden rounded-xl border border-border bg-surface-subtle">
              {stats.map(({ label, accessibilityLabel, value }, index) => (
                <View key={label} accessible accessibilityLabel={`${accessibilityLabel ?? label} ${value}`}
                  className={index === 0
                    ? 'min-w-0 flex-1 items-center px-1 py-2'
                    : 'min-w-0 flex-1 items-center border-l border-border px-1 py-2'}>
                  <Text className="text-[16px] leading-5 font-bold tabular-nums" numberOfLines={1}>{value}</Text>
                  <Text className="text-[11px] leading-4 text-text-secondary" numberOfLines={1}>{label}</Text>
                </View>
              ))}
            </View>
            {answered > 0 && (
              <View className="h-1 overflow-hidden rounded-full bg-blue-surface"
                accessibilityRole="progressbar" accessibilityLabel="答题进度"
                accessibilityValue={{ min: 0, max: total, now: answered }}>
                <View className="h-full bg-blue-accent" style={{ width: `${answered / total * 100}%` }} />
              </View>
            )}
          </CardContent>
        </Card>

        <View className="gap-2">
          <PressableScale style={[button, primary, !total && { opacity: 0.5 }]} disabled={!total} onPress={onStart}>
            <Play size={16} color={colors.onPrimary} />
            <Text className="shrink text-sm font-semibold text-on-primary">{resumeNumber ? `继续刷题 · 第 ${resumeNumber} 题` : '开始刷题'}</Text>
          </PressableScale>
          {total > 0 && (
            <PressableScale style={[button, secondary]} onPress={onExam}>
              <Clock size={16} color={colors.ink} />
              <Text className="shrink text-sm font-semibold">{examLabel}</Text>
            </PressableScale>
          )}
          <View className="flex-row gap-2">
            <PressableScale style={[button, secondary, wrongCount ? review : { backgroundColor: colors.surfaceSubtle, opacity: 0.5 }]}
              disabled={!wrongCount} onPress={onReview}>
              <RotateCcw size={16} color={wrongCount ? colors.red : colors.textSecondary} />
              <Text className={wrongCount ? 'shrink text-sm font-semibold text-red-text' : 'shrink text-sm font-semibold'}>错题回顾</Text>
            </PressableScale>
            <PressableScale style={[button, secondary, !total && { opacity: 0.5 }]} disabled={!total} onPress={onOverview}>
              <ClipboardList size={16} color={colors.ink} />
              <Text className="shrink text-sm font-semibold">试题总览</Text>
            </PressableScale>
          </View>
        </View>

        {sections.size > 0 && (
          <View className="gap-1.5">
            <Text accessibilityRole="header" className="text-sm font-bold">章节</Text>
            <Card className="gap-0 overflow-hidden p-0">
              {[...sections].map(([name, { index, count }], order) => (
                <Fragment key={name}>
                  {order > 0 && <Separator />}
                  <PressableScale style={section} onPress={() => onSection(index)}>
                    <Text className="w-6 shrink-0 text-xs text-text-secondary tabular-nums">{String(order + 1).padStart(2, '0')}</Text>
                    <Text className="min-w-0 flex-1 text-sm leading-5">{name}</Text>
                    <Text className="shrink-0 text-xs font-medium text-text-secondary tabular-nums">{count} 题</Text>
                    <ChevronRight size={15} color={colors.textSecondary} />
                  </PressableScale>
                </Fragment>
              ))}
            </Card>
          </View>
        )}

        {history.length > 0 && (
          <Card className="gap-2">
            <CardHeader className="flex-row items-center gap-2">
              <History size={17} color={colors.textSecondary} />
              <CardTitle>历史得分</CardTitle>
            </CardHeader>
            <CardContent>
              {history.map(({ date, score, total }, index) => (
                <Fragment key={`${date}-${index}`}>
                  {index > 0 && <Separator />}
                  <View className="flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2">
                    <Text className="text-sm text-text-secondary">{new Date(date).toLocaleString('zh-CN')}</Text>
                    <Text className="text-sm font-semibold tabular-nums">{score} / {total} 分</Text>
                  </View>
                </Fragment>
              ))}
            </CardContent>
          </Card>
        )}
      </View>
    </ScrollView>
  );
}
