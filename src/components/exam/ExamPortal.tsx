import { useLocalSearchParams } from 'expo-router';
import { ChevronRight, ClipboardList, Clock, History, Play, RotateCcw } from 'lucide-react-native';
import { Fragment, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SamplePaper } from '@/api/tpaper';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { loadExamProgress, type ExamProgress } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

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
  const stats = [
    { label: '总题量', value: total },
    { label: '已作答', value: answered },
    { label: '单选得分率', value: choiceMax ? `${Math.round(choiceScore / choiceMax * 100)}%` : '—' },
    { label: '错题', value: wrongCount },
  ];

  useEffect(() => {
    if (!canResume) return;
    let active = true;
    void loadExamProgress(slug ?? paper.id).then(({ answers }) => {
      if (!active) return;
      const firstUnanswered = paper.questions.findIndex(({ id }) => !answers[id]?.trim());
      setResumeNumber(firstUnanswered >= 0 ? firstUnanswered + 1 : undefined);
    }).catch(() => {});
    return () => { active = false; };
  }, [canResume, paper, slug]);

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: bottom + 20 }}>
      <View className="mx-auto w-full max-w-2xl gap-5 px-4 pt-3">
        <Card className="gap-4">
          <CardHeader className="gap-2">
            {(!!paper.subject || !!paper.grade) && (
              <View className="flex-row flex-wrap gap-2">
                {!!paper.subject && <Badge variant="blue"><Text>{paper.subject}</Text></Badge>}
                {!!paper.grade && <Badge variant="secondary"><Text>{paper.grade}</Text></Badge>}
              </View>
            )}
            <CardTitle className="text-2xl font-bold leading-8">{paper.title}</CardTitle>
            {!!paper.titleEn && paper.titleEn.trim() !== paper.title.trim() && <CardDescription>{paper.titleEn}</CardDescription>}
            {!!paper.school && <Text className="text-sm font-medium text-text-secondary">{paper.school}</Text>}
          </CardHeader>
          <CardContent className="gap-4">
            <Separator />
            <View className="flex-row flex-wrap items-center gap-x-4 gap-y-2">
              <Text className="text-sm font-semibold">总分 {paper.totalPoints} 分</Text>
              <View className="flex-row items-center gap-1.5">
                <Clock size={15} color={colors.textSecondary} />
                <Text className="text-sm text-text-secondary">{paper.durationMinutes} 分钟</Text>
              </View>
            </View>
            <View className="overflow-hidden rounded-xl border border-border bg-surface-subtle">
              {[stats.slice(0, 2), stats.slice(2)].map((row, index) => (
                <Fragment key={index}>
                  {index > 0 && <Separator />}
                  <View className="flex-row">
                    {row.map(({ label, value }, column) => (
                      <Fragment key={label}>
                        {column > 0 && <Separator orientation="vertical" />}
                        <View className="min-w-0 flex-1 gap-0.5 px-3 py-2">
                          <Text className="text-xl font-bold tabular-nums">{value}</Text>
                          <Text className="text-xs text-text-secondary">{label}</Text>
                        </View>
                      </Fragment>
                    ))}
                  </View>
                </Fragment>
              ))}
            </View>
            <View className="h-1 overflow-hidden rounded-full bg-blue-surface"
              accessibilityRole="progressbar" accessibilityLabel="答题进度"
              accessibilityValue={{ min: 0, max: Math.max(1, total), now: answered }}>
              <View className="h-full bg-blue-accent" style={{ width: total ? `${answered / total * 100}%` : '0%' }} />
            </View>
          </CardContent>
        </Card>

        <View className="gap-2">
          <Button size="lg" disabled={!total} onPress={onStart}>
            <Play size={18} color={colors.onPrimary} />
            <Text className="shrink">{canResume ? (resumeNumber ? `继续刷题 · 第 ${resumeNumber} 题` : '继续刷题') : '开始刷题'}</Text>
          </Button>
          <View className="flex-row gap-2">
            <Button className="min-w-0 flex-1 px-2" size="sm" variant="destructive" disabled={!wrongCount} onPress={onReview}>
              <RotateCcw size={16} color={colors.red} />
              <Text className="shrink">错题回顾</Text>
            </Button>
            <Button className="min-w-0 flex-1 px-2" size="sm" variant="outline" disabled={!total} onPress={onOverview}>
              <ClipboardList size={16} color={colors.ink} />
              <Text className="shrink">试题总览</Text>
            </Button>
          </View>
        </View>

        {sections.size > 0 && (
          <View className="gap-2">
            <Text accessibilityRole="header" className="text-lg font-bold">章节</Text>
            <Card className="gap-0 overflow-hidden py-0">
              {[...sections].map(([name, { index, count }], order) => (
                <Fragment key={name}>
                  {order > 0 && <Separator />}
                  <Button variant="ghost" className="h-auto min-h-12 w-full justify-start rounded-none px-3 py-2" onPress={() => onSection(index)}>
                    <Text className="min-w-0 flex-1">{name}</Text>
                    <Badge variant="secondary"><Text>{count} 题</Text></Badge>
                    <ChevronRight size={17} color={colors.textSecondary} />
                  </Button>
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
