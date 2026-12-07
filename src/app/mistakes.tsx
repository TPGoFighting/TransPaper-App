import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Star } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { fetchPapers, getCachedPapersSync, loadOfflinePapers, type PaperSummary } from '@/api/tpaper';
import { subscribeProgressSync } from '@/lib/progress-sync';
import { AppIcon } from '@/components/apple/AppIcon';
import { AccountScreen, ActionButton, GroupedSection } from '@/components/me/AccountUI';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { PressableScale } from '@/components/motion/PressableScale';
import { PaperCard } from '@/components/PaperCard';
import { Card, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { loadLastStudiedPaper, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

type MistakesTab = 'wrong' | 'starred';

const tabs = [
  { key: 'wrong', label: '错题本' },
  { key: 'starred', label: '我的收藏' },
] as const;

const emptyStylus = require('@/assets/brand3d/b08-empty-stylus.jpg');

export default function MistakesScreen() {
  const { colors, isDark } = useTheme();
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<MistakesTab>(() => (tabParam === 'starred' ? 'starred' : 'wrong'));
  const [lastTabParam, setLastTabParam] = useState(tabParam);
  if (tabParam !== lastTabParam) {
    setLastTabParam(tabParam);
    if (tabParam === 'starred' || tabParam === 'wrong') {
      setTab(tabParam);
    }
  }
  const [papers, setPapers] = useState<PaperSummary[] | null>(null);
  const [progress, setProgress] = useState<Awaited<ReturnType<typeof loadPaperProgressSummary>>>({});
  const [refreshedAt, setRefreshedAt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setFailed(false);
    try {
      const cached = getCachedPapersSync() ?? [];
      const [offline, recent, lastStudied] = await Promise.all([
        loadOfflinePapers().catch(() => [] as PaperSummary[]),
        loadRecentPapers().catch(() => [] as PaperSummary[]),
        loadLastStudiedPaper().catch(() => null),
      ]);

      const applyPapers = async (remote: PaperSummary[]) => {
        const byId = new Map<string, PaperSummary>();
        for (const paper of [...offline, ...recent, ...(lastStudied ? [lastStudied] : []), ...cached, ...remote]) {
          byId.set(paper.id, paper);
        }
        const merged = [...byId.values()];
        const summary = await loadPaperProgressSummary(
          merged.map((paper) => paper.id),
          { includeStarred: true },
        ).catch(() => ({}));
        if (id === requestId.current) {
          setPapers(merged);
          setProgress(summary);
          setRefreshedAt(Date.now());
        }
        return merged;
      };

      const initial = await applyPapers([]);
      if (initial.length > 0 && id === requestId.current) {
        setLoading(false);
      }

      const remote = await fetchPapers().catch(() => null);
      if (id !== requestId.current) return;
      if (remote) {
        await applyPapers(remote);
      }
    } catch {
      if (id === requestId.current) setFailed(true);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void refresh();
    return () => { requestId.current += 1; };
  }, [refresh]));

  useEffect(() => subscribeProgressSync(() => {
    void refresh();
  }), [refresh]);

  const wrongPapers = useMemo(() => {
    if (!papers) return [];
    return papers
      .filter((paper) => (progress[paper.id]?.wrong ?? 0) > 0)
      .sort((a, b) => {
        const dueA = progress[a.id]?.reviewDueAt;
        const dueB = progress[b.id]?.reviewDueAt;
        const isDueA = refreshedAt > 0 && typeof dueA === 'number' && dueA <= refreshedAt;
        const isDueB = refreshedAt > 0 && typeof dueB === 'number' && dueB <= refreshedAt;
        if (isDueA !== isDueB) return isDueA ? -1 : 1;
        if (isDueA && isDueB && dueA !== dueB) return dueA - dueB;
        return (progress[b.id]?.wrong ?? 0) - (progress[a.id]?.wrong ?? 0);
      });
  }, [papers, progress, refreshedAt]);

  const starredPapers = useMemo(() => {
    if (!papers) return [];
    return papers
      .filter((paper) => (progress[paper.id]?.starred ?? 0) > 0)
      .sort((a, b) => (progress[b.id]?.starred ?? 0) - (progress[a.id]?.starred ?? 0));
  }, [papers, progress]);

  const totalWrong = useMemo(
    () => wrongPapers.reduce((sum, paper) => sum + (progress[paper.id]?.wrong ?? 0), 0),
    [progress, wrongPapers],
  );
  const totalResolved = useMemo(
    () => Object.values(progress).reduce((sum, item) => sum + (item.resolvedWrong ?? 0), 0),
    [progress],
  );
  const totalStarred = useMemo(
    () => starredPapers.reduce((sum, paper) => sum + (progress[paper.id]?.starred ?? 0), 0),
    [progress, starredPapers],
  );
  const nextReviewPaper = wrongPapers[0];

  const activeList = tab === 'wrong' ? wrongPapers : starredPapers;
  const openWrongReview = useCallback((slug: string) => {
    router.push({ pathname: '/paper/[slug]', params: { slug, review: '1' } });
  }, []);
  const openStarredReview = useCallback((slug: string) => {
    router.push({ pathname: '/paper/[slug]', params: { slug, starred: '1' } });
  }, []);

  return (
    <AccountScreen title="错题与收藏" grouped>
      <SegmentedControl
        options={tabs}
        value={tab}
        onChange={(next) => {
          void Haptics.selectionAsync().catch(() => {});
          setTab(next);
        }}
      />

      {loading && papers === null && (
        <View accessible accessibilityLabel="正在加载错题与收藏" accessibilityState={{ busy: true }} className="gap-2">
          {[0, 1, 2].map((index) => (
            <Card key={index}>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-5/6" />
              <Skeleton className="h-3 w-3/5" />
            </Card>
          ))}
        </View>
      )}

      {failed && (
        <Card className="border-red-border bg-red-soft">
          <Text accessibilityRole="alert" className="text-sm text-red-text">无法读取本地记录</Text>
          <ActionButton label="重试" secondary onPress={() => void refresh()} />
        </Card>
      )}

      {!failed && !(loading && papers === null) && tab === 'wrong' && (totalWrong > 0 || totalResolved > 0) && (
        <View
          style={[
            styles.summaryBar,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}>
          <View style={styles.summaryMetrics}>
            <Text style={{ color: colors.ink }} className="text-[13px] font-semibold tabular-nums">
              {`待修复 ${totalWrong} 题`}
            </Text>
            {totalResolved > 0 && (
              <Text style={{ color: colors.greenText }} className="text-[13px] font-medium tabular-nums">
                {`· 已封堵 ${totalResolved} 题`}
              </Text>
            )}
          </View>
          {nextReviewPaper && (
            <PressableScale
              style={[styles.streakCta, { backgroundColor: colors.primary }]}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                openWrongReview(nextReviewPaper.id);
              }}>
              <Text style={{ color: colors.onPrimary }} className="text-xs font-semibold">
                一键连刷错题
              </Text>
            </PressableScale>
          )}
        </View>
      )}

      {!failed && !(loading && papers === null) && activeList.length === 0 && (
        <Card className="items-center rounded-[24px] p-5">
          <View style={[styles.emptyArtFrame, { borderColor: colors.border, backgroundColor: colors.surfaceSubtle }]}>
            <Image source={emptyStylus} style={styles.emptyArtImage} contentFit="cover" accessible={false} />
            {isDark && <View pointerEvents="none" style={styles.emptyDarkScrim} />}
          </View>
          <CardTitle className="text-center">
            {tab === 'wrong' ? (totalResolved > 0 ? '错题已全部清零' : '暂无错题记录') : '暂无收藏题目'}
          </CardTitle>
          <ActionButton label="前往试卷库" onPress={() => router.push('/library')} />
        </Card>
      )}

      {!failed && activeList.length > 0 && (
        <GroupedSection
          title={tab === 'wrong'
            ? `${wrongPapers.length} 份试卷`
            : `共收藏 ${totalStarred} 题 · ${starredPapers.length} 份试卷`}>
          {tab === 'wrong'
            ? wrongPapers.map((paper) => {
              const itemProgress = progress[paper.id];
              const isDue = refreshedAt > 0 && typeof itemProgress?.reviewDueAt === 'number' && itemProgress.reviewDueAt <= refreshedAt;
              const resolvedCount = itemProgress?.resolvedWrong ?? 0;
              const footer = isDue || resolvedCount > 0 ? (
                <View className="flex-row items-center gap-2">
                  {isDue && (
                    <View
                      style={[
                        styles.duePill,
                        { backgroundColor: colors.orangeSoft, borderColor: colors.orangeBorder },
                      ]}>
                      <View style={[styles.dueDot, { backgroundColor: colors.orange }]} />
                      <Text style={{ color: colors.orangeText }} className="text-[11px] font-semibold">
                        到期复盘
                      </Text>
                    </View>
                  )}
                  {resolvedCount > 0 && (
                    <Text style={{ color: colors.greenText }} className="text-[11px] font-medium tabular-nums">
                      {`已封堵 ${resolvedCount} 题`}
                    </Text>
                  )}
                </View>
              ) : undefined;
              return (
                <PaperCard
                  key={paper.id}
                  paper={paper}
                  progress={itemProgress}
                  footer={footer}
                  onPress={openWrongReview}
                />
              );
            })
            : starredPapers.map((paper) => {
              const starredCount = progress[paper.id]?.starred ?? 0;
              const footer = (
                <View className="flex-row items-center gap-1.5">
                  <AppIcon sf="star" fallback={Star} size={13} color={colors.textSecondary} />
                  <Text className="flex-1 text-xs text-text-secondary tabular-nums">已收藏 {starredCount} 题</Text>
                </View>
              );
              return (
                <PaperCard
                  key={paper.id}
                  paper={paper}
                  progress={progress[paper.id]}
                  footer={footer}
                  onPress={openStarredReview}
                />
              );
            })}
        </GroupedSection>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  emptyArtFrame: {
    width: 112, height: 112, borderRadius: 28, borderCurve: 'continuous',
    overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth,
  },
  emptyArtImage: { width: '100%', height: '100%' },
  emptyDarkScrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10, 11, 14, 0.34)' },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  summaryMetrics: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  streakCta: {
    minHeight: 34,
    paddingHorizontal: 13,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  dueDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
