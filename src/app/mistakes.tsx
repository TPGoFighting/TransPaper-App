import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Star } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { fetchPapers, getCachedPapersSync, loadOfflinePapers, type PaperSummary } from '@/api/tpaper';
import { PaperCard } from '@/components/PaperCard';
import { AccountScreen, ActionButton } from '@/components/me/AccountUI';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { Card, CardDescription, CardTitle } from '@/components/ui/Card';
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

  const wrongPapers = useMemo(() => {
    if (!papers) return [];
    return papers
      .filter((paper) => (progress[paper.id]?.wrong ?? 0) > 0)
      .sort((a, b) => (progress[b.id]?.wrong ?? 0) - (progress[a.id]?.wrong ?? 0));
  }, [papers, progress]);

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
  const totalStarred = useMemo(
    () => starredPapers.reduce((sum, paper) => sum + (progress[paper.id]?.starred ?? 0), 0),
    [progress, starredPapers],
  );

  const activeList = tab === 'wrong' ? wrongPapers : starredPapers;
  const openWrongReview = useCallback((slug: string) => {
    router.push({ pathname: '/paper/[slug]', params: { slug, review: '1' } });
  }, []);
  const openStarredReview = useCallback((slug: string) => {
    router.push({ pathname: '/paper/[slug]', params: { slug, starred: '1' } });
  }, []);

  return (
    <AccountScreen title="错题与收藏">
      <SegmentedControl options={tabs} value={tab} onChange={setTab} />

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

      {!failed && !(loading && papers === null) && activeList.length === 0 && (
        <Card className="items-center rounded-3xl p-4">
          <View style={[styles.emptyArtFrame, {
            borderColor: colors.glassBorder,
            backgroundColor: isDark ? colors.surfaceSubtle : '#F4F6FC',
          }]}>
            <Image source={emptyStylus} style={styles.emptyArtImage} contentFit="cover" accessible={false} />
            {isDark && <View pointerEvents="none" style={styles.emptyDarkScrim} />}
          </View>
          <View className="gap-1">
            <CardTitle className="text-center">{tab === 'wrong' ? '暂无错题记录' : '暂无收藏题目'}</CardTitle>
            <CardDescription className="text-center">
              {tab === 'wrong' ? '作答中的错题会自动收录到这里。' : '刷题时点击星标收藏重点题目。'}
            </CardDescription>
          </View>
          <ActionButton label="前往试卷库" onPress={() => router.push('/library')} />
        </Card>
      )}

      {!failed && activeList.length > 0 && (
        <View className="gap-1">
          <Text className="text-xs text-text-secondary tabular-nums">
            {tab === 'wrong'
              ? `共 ${totalWrong} 道错题 · ${wrongPapers.length} 份试卷`
              : `共收藏 ${totalStarred} 题 · ${starredPapers.length} 份试卷`}
          </Text>
          {tab === 'wrong'
            ? wrongPapers.map((paper) => (
              <PaperCard
                key={paper.id}
                paper={paper}
                progress={progress[paper.id]}
                onPress={openWrongReview}
              />
            ))
            : starredPapers.map((paper) => {
              const starredCount = progress[paper.id]?.starred ?? 0;
              const footer = (
                <View className="flex-row items-center gap-1.5">
                  <Star size={12.5} color={colors.yellow} fill={colors.yellow} />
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
        </View>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  emptyArtFrame: {
    width: 112, height: 112, borderRadius: 28,
    overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth,
  },
  emptyArtImage: { width: '100%', height: '100%' },
  emptyDarkScrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10, 11, 14, 0.34)' },
});
