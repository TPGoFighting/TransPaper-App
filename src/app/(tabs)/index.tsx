import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { ArrowRight, Atom, Calculator, ChevronRight, Cpu, Orbit, School } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useResolveClassNames } from 'uniwind';

import { fetchPapers, type PaperSummary } from '@/api/tpaper';
import { MascotView } from '@/components/MascotView';
import { getPaperSchool, PaperCard, PaperSubjectBadge } from '@/components/PaperCard';
import { UploadWorkbench } from '@/components/UploadWorkbench';
import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { PressableScale } from '@/components/motion/PressableScale';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useActiveGeneration } from '@/context/ActiveGenerationContext';
import { loadLastStudiedPaper, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

const logo = require('@/assets/brand/tp-logo.png');
const sampleRows = [
  [
    { id: 'calculus-midterm', title: '微积分', Icon: Calculator, tint: 'surfaceSubtle', ink: 'ink' },
    { id: 'njupt-physics-exam', title: '大学物理', Icon: Atom, tint: 'blueSoft', ink: 'blueAccent' },
  ],
  [
    { id: 'os-exam-b', title: '操作系统', Icon: Cpu, tint: 'orangeSoft', ink: 'orange' },
    { id: 'physics-mechanics', title: '高考物理', Icon: Orbit, tint: 'blueSoft', ink: 'blueAccent' },
  ],
] as const;

function openPaper(id: string) {
  router.push({ pathname: '/paper/[slug]', params: { slug: id } });
}

export default function WorkbenchScreen() {
  const { colors } = useTheme();
  const sampleButton = useResolveClassNames('min-w-0 flex-1');
  const [recent, setRecent] = useState<PaperSummary[]>([]);
  const [lastStudied, setLastStudied] = useState<PaperSummary | null>(null);
  const [samples, setSamples] = useState<Record<string, PaperSummary>>({});
  const [progressMap, setProgressMap] = useState<Awaited<ReturnType<typeof loadPaperProgressSummary>>>({});
  const latestRequest = useRef(0);

  useEffect(() => {
    let active = true;
    void fetchPapers().then((papers) => {
      if (active) setSamples(Object.fromEntries(papers.filter(({ isSample }) => isSample).map((paper) => [paper.id, paper])));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const refreshRecent = useCallback(() => {
    const request = ++latestRequest.current;
    void Promise.all([loadRecentPapers(), loadLastStudiedPaper()]).then(async ([papers, studied]) => {
      const ids = [...new Set([...papers.map(({ id }) => id), ...(studied ? [studied.id] : [])])];
      const progress = await loadPaperProgressSummary(ids).catch(() => undefined);
      if (request !== latestRequest.current) return;
      setRecent(papers);
      setLastStudied(studied);
      if (progress) setProgressMap(progress);
    }).catch(() => {});
  }, []);

  useFocusEffect(useCallback(() => {
    refreshRecent();
    return () => { latestRequest.current += 1; };
  }, [refreshRecent]));

  const { generating, restoring } = useActiveGeneration();
  const latest = lastStudied ?? recent.find(({ id }) => (progressMap[id]?.answered ?? 0) > 0);
  const total = latest ? latest.questionCount || samples[latest.id]?.questionCount || 0 : 0;
  const answered = latest ? Math.min(progressMap[latest.id]?.answered ?? 0, total) : 0;
  const generated = recent.filter(({ isSample }) => !isSample);
  const prioritizeStudy = !!latest && !generating && !restoring;
  const continueCard = latest && (
    <Card className="gap-3 rounded-3xl border-blue-border bg-blue-soft px-4">
      <View className="flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <Text accessibilityRole="header" className="text-sm font-semibold text-blue-accent">继续学习</Text>
        {total > 0 && <Text className="text-xs font-semibold text-blue-accent">已答 {answered}/{total} 题</Text>}
      </View>
      <Text className="text-lg leading-6 font-bold">{latest.title}</Text>
      <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        {!!latest.subject && <PaperSubjectBadge subject={latest.subject} />}
        <View className="max-w-full flex-row items-center gap-1.5">
          <School color={colors.textSecondary} size={14} />
          <Text className="shrink text-xs text-text-secondary">{getPaperSchool(samples[latest.id] ?? latest)}</Text>
        </View>
      </View>
      {total > 0 && (
        <View
          className="h-1.5 overflow-hidden rounded-full bg-blue-surface"
          accessibilityRole="progressbar"
          accessibilityLabel="答题进度"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={answered}>
          <View className="h-full rounded-full bg-blue-accent" style={{ width: `${answered / total * 100}%` }} />
        </View>
      )}
      <Button size="sm" className="self-start" onPress={() => openPaper(latest.id)}>
        <Text>继续刷题</Text>
        <ArrowRight color={colors.onPrimary} size={16} />
      </Button>
    </Card>
  );

  return (
    <View className="flex-1">
      <WhiteGridBackground />
      <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: 24, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled">
          <View className="min-h-14 flex-row items-center justify-between gap-3">
            <View className="shrink flex-row items-center gap-2.5">
              <Image source={logo} style={{ width: 32, height: 32 }} contentFit="contain" />
              <Text accessibilityRole="header" className="shrink text-[27px] font-extrabold tracking-tight">TransPaper</Text>
            </View>
            <MascotView pose="greet" size={48} />
          </View>

          {prioritizeStudy && continueCard}
          <UploadWorkbench key="upload" onPaperReady={refreshRecent} />
          {!prioritizeStudy && continueCard}

          <View className="gap-2.5">
            <Text accessibilityRole="header" className="text-xl font-bold">精选样例</Text>
            {sampleRows.map((row) => (
              <View key={row[0].id} className="flex-row gap-2.5">
                {row.map(({ id, title, Icon, tint, ink }) => {
                  const paper = samples[id] ?? recent.find((item) => item.id === id);
                  return (
                    <PressableScale key={id} style={sampleButton} onPress={() => openPaper(id)}>
                      <Card className="flex-1 gap-2 px-3 py-3">
                        <View className="flex-row items-center justify-between gap-2">
                          <View className="size-8 items-center justify-center rounded-lg" style={{ backgroundColor: colors[tint] }}>
                            <Icon color={colors[ink]} size={18} />
                          </View>
                          <ChevronRight color={colors.textSecondary} size={15} />
                        </View>
                        <View className="gap-1">
                          <Text className="text-[15px] font-bold">{title}</Text>
                          <Text className="text-xs text-text-secondary">{getPaperSchool(paper ?? { id })}</Text>
                        </View>
                        {!!paper && (
                          <View className="mt-auto flex-row flex-wrap gap-x-2 gap-y-1">
                            {paper.totalPoints > 0 && <Text className="text-xs font-medium text-text-secondary">{paper.totalPoints} 分</Text>}
                            {paper.questionCount > 0 && <Text className="text-xs font-medium text-text-secondary">{paper.questionCount} 题</Text>}
                          </View>
                        )}
                      </Card>
                    </PressableScale>
                  );
                })}
              </View>
            ))}
          </View>

          {generated.length > 0 && (
            <View className="gap-2.5">
              <Text accessibilityRole="header" className="text-xl font-bold">最近生成</Text>
              {generated.map((paper) => (
                <PaperCard key={paper.id} paper={paper} progress={progressMap[paper.id]} onPress={() => openPaper(paper.id)} />
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
