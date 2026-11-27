import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { Atom, Calculator, ChevronRight, Cpu, Orbit } from 'lucide-react-native';
import { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fetchPapers, type PaperSummary } from '@/api/tpaper';
import { MascotView } from '@/components/MascotView';
import { PaperCard } from '@/components/PaperCard';
import { UploadWorkbench } from '@/components/UploadWorkbench';
import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { PressableScale } from '@/components/motion/PressableScale';
import { loadLastStudiedPaper, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useActiveGeneration } from '@/context/ActiveGenerationContext';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

const logo = require('@/assets/brand/tp-logo.png');



function openPaper(id: string) {
  router.push({ pathname: '/paper/[slug]', params: { slug: id } });
}

export default function WorkbenchScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const samples = [
    { id: 'calculus-midterm', title: '微积分', Icon: Calculator, tint: colors.violetSoft, ink: colors.violet },
    { id: 'njupt-physics-exam', title: '大学物理', Icon: Atom, tint: colors.blueSoft, ink: colors.blueAccent },
    { id: 'os-exam-b', title: '操作系统', Icon: Cpu, tint: colors.orangeSoft, ink: colors.orange },
    { id: 'physics-mechanics', title: '高考物理', Icon: Orbit, tint: colors.greenSoft, ink: colors.green },
  ];
  const [recent, setRecent] = useState<PaperSummary[]>([]);
  const [lastStudied, setLastStudied] = useState<PaperSummary | null>(null);
  const [sampleCounts, setSampleCounts] = useState<Record<string, number>>({});
  const [progressMap, setProgressMap] = useState<Awaited<ReturnType<typeof loadPaperProgressSummary>>>({});
  const latestRequest = useRef(0);

  useEffect(() => {
    let active = true;
    void fetchPapers().then((papers) => {
      if (active) setSampleCounts(Object.fromEntries(
        papers.filter(({ isSample }) => isSample).map(({ id, questionCount }) => [id, questionCount]),
      ));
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
  const total = latest?.questionCount ?? 0;
  const answered = latest ? Math.min(progressMap[latest.id]?.answered ?? 0, total) : 0;
  const generated = recent.filter(({ isSample }) => !isSample);

  const prioritizeStudy = Boolean(lastStudied && !generating && !restoring);
  const continueCard = latest && (
    <PressableScale
      style={styles.continueCard}
      accessibilityLabel={`继续学习，${latest.title}，已答 ${answered} / ${total} 题`}
      onPress={() => openPaper(latest.id)}>
      <View style={styles.continueHeader}>
        <Text style={styles.continueLabel}>继续学习</Text>
        <Text style={styles.continueCount}>{String(answered).padStart(2, '0')}/{String(total).padStart(2, '0')}</Text>
      </View>
      <View style={styles.continueTitle}>
        <Text numberOfLines={1} style={[styles.paperTitle, styles.continuePaper]}>{latest.title}</Text>
        <ChevronRight color={colors.textSecondary} size={17} />
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: total ? `${answered / total * 100}%` : '0%' }]} />
      </View>
    </PressableScale>
  );

  return (
    <View style={styles.screen}>
      <WhiteGridBackground />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <View style={styles.brand}>
              <Image source={logo} style={styles.logo} contentFit="contain" />
              <Text style={styles.wordmark}>TransPaper</Text>
            </View>
            <MascotView pose="greet" size={48} />
          </View>

          {prioritizeStudy && continueCard}
          <UploadWorkbench key="upload" onPaperReady={refreshRecent} />

          {!prioritizeStudy && continueCard}

          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>精选样例</Text>
            {[samples.slice(0, 2), samples.slice(2)].map((row) => (
              <View key={row[0].id} style={styles.sampleRow}>
                {row.map(({ id, title, Icon, tint, ink }) => {
                  const count = sampleCounts[id] ?? recent.find((paper) => paper.id === id)?.questionCount;
                  return (
                    <PressableScale key={id} style={styles.sampleCard} onPress={() => openPaper(id)}>
                      <View style={[styles.badge, { backgroundColor: tint }]}>
                        <Icon size={19} color={ink} />
                      </View>
                      <View style={styles.sampleCopy}>
                        <Text style={styles.paperTitle}>{title}</Text>
                        {count !== undefined && <Text style={styles.sampleCount}>{count} 题</Text>}
                      </View>
                    </PressableScale>
                  );
                })}
              </View>
            ))}
          </View>

          {generated.length > 0 && (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>最近生成</Text>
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

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 22, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
  header: { minHeight: 52, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  logo: { width: 30, height: 30 },
  wordmark: { flexShrink: 1, color: colors.ink, fontSize: 25, fontWeight: '800', letterSpacing: -0.7 },
  continueCard: {
    gap: 8, padding: 14, backgroundColor: colors.surface,
    borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16,
  },
  continueHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'space-between' },
  continueLabel: { color: colors.blueAccent, fontSize: 12, fontWeight: '700', flexShrink: 1 },
  continueCount: {
    color: colors.blueAccent, backgroundColor: colors.blueSoft, overflow: 'hidden',
    fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'],
    borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4,
  },
  continueTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  continuePaper: { flex: 1, minWidth: 0 },
  paperTitle: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  track: { height: 2.5, borderRadius: 2, backgroundColor: colors.blueSurface, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.blueAccent },
  section: { gap: 10 },
  sectionTitle: { color: colors.ink, fontSize: 19, fontWeight: '800' },
  sampleRow: { flexDirection: 'row', gap: 10 },
  sampleCard: {
    flex: 1, minWidth: 0, minHeight: 76, flexDirection: 'row', alignItems: 'center',
    gap: 8, padding: 10, backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: 14,
  },
  badge: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  sampleCopy: { flex: 1, minWidth: 0, gap: 3 },
  sampleCount: { color: colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'] },
});
