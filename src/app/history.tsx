import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { Clock } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import { fetchPapers, getCachedPapersSync, loadOfflinePapers, type PaperSummary } from '@/api/tpaper';
import { pickLatestHistoryEntry } from '@/components/exam/ExamReportSheet';
import { computePredictionDelta } from '@/lib/exam-report';
import { subscribeProgressSync } from '@/lib/progress-sync';
import { AppIcon } from '@/components/apple/AppIcon';
import { AccountScreen, ActionButton, GroupedSection } from '@/components/me/AccountUI';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { PaperCard } from '@/components/PaperCard';
import { Button } from '@/components/ui/Button';
import { Card, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import {
  clearRecentPapers,
  listStoredExamRecords,
  loadPaperProgressSummary,
  loadRecentPapers,
  type ExamHistoryEntry,
} from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

const emptyStylus = require('@/assets/brand3d/b08-empty-stylus.jpg');

export default function HistoryScreen() {
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const [papers, setPapers] = useState<PaperSummary[] | null>(null);
  const [progress, setProgress] = useState<Awaited<ReturnType<typeof loadPaperProgressSummary>>>({});
  const [latestEntries, setLatestEntries] = useState<Record<string, ExamHistoryEntry>>({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setFailed(false);
    try {
      const [records, offline, remote] = await Promise.all([
        loadRecentPapers(),
        loadOfflinePapers().catch(() => [] as PaperSummary[]),
        fetchPapers().catch(() => [] as PaperSummary[]),
      ]);
      const cached = getCachedPapersSync() ?? [];
      const recentIds = new Set(records.map(({ id: paperId }) => paperId));
      const candidates = new Map<string, PaperSummary>();
      for (const item of [...records, ...offline, ...cached, ...remote]) {
        if (!candidates.has(item.id)) candidates.set(item.id, item);
      }
      const allIds = [...candidates.keys()];
      const [summary, storedRecords] = await Promise.all([
        loadPaperProgressSummary(allIds, { includeExamDates: true, includeStarred: true })
          .catch(() => ({} as Awaited<ReturnType<typeof loadPaperProgressSummary>>)),
        listStoredExamRecords().catch(() => []),
      ]);
      const latestMap: Record<string, ExamHistoryEntry> = {};
      for (const item of storedRecords) {
        const latest = pickLatestHistoryEntry(item.record.history);
        if (latest) latestMap[item.paperId] = latest;
      }
      const merged = [
        ...records,
        ...[...candidates.values()].filter((paper) => {
          if (recentIds.has(paper.id)) return false;
          const item = summary[paper.id];
          return Boolean(item && (item.answered > 0 || item.wrong > 0 || (item.starred ?? 0) > 0 || (item.lastExamAt ?? 0) > 0));
        }),
      ];
      if (id === requestId.current) {
        setPapers(merged);
        setProgress(summary);
        setLatestEntries(latestMap);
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

  const hasPapers = !!papers?.length;

  function confirmClear() {
    void Haptics.selectionAsync().catch(() => {});
    function clear() {
      void clearRecentPapers().then(() => setPapers([])).catch(() => showToast('清空浏览记录失败', 'error'));
    }
    if (Platform.OS === 'web') {
      if (window.confirm('确定清空浏览记录？答题进度会保留。')) clear();
      return;
    }
    Alert.alert('清空浏览记录', '确定清空浏览记录？答题进度会保留。', [
      { text: '取消', style: 'cancel' }, { text: '清空', style: 'destructive', onPress: clear },
    ]);
  }

  return (
    <AccountScreen
      title="浏览记录"
      grouped
      action={hasPapers && !loading && !failed ? (
        <Button
          variant="outline"
          size="sm"
          style={{
            backgroundColor: colors.surfaceSubtle,
            borderColor: colors.border,
            borderWidth: StyleSheet.hairlineWidth,
          }}
          className="min-h-[38px] shrink rounded-full px-3.5 py-1.5"
          onPress={confirmClear}>
          <Text style={{ color: colors.ink }} className="text-[13px] font-semibold">清空</Text>
        </Button>
      ) : undefined}>
      {loading && papers === null && (
        <View accessible accessibilityLabel="正在加载浏览记录" accessibilityState={{ busy: true }} className="gap-2">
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
          <Text accessibilityRole="alert" className="text-sm text-red-text">无法读取浏览记录</Text>
          <ActionButton label="重试" secondary onPress={() => void refresh()} />
        </Card>
      )}
      {!failed && papers?.length === 0 && (
        <Card className="items-center rounded-[24px] p-5">
          <View style={[styles.emptyArtFrame, { borderColor: colors.border, backgroundColor: colors.surfaceSubtle }]}>
            <Image source={emptyStylus} style={styles.emptyArtImage} contentFit="cover" accessible={false} />
            {isDark && <View pointerEvents="none" style={styles.emptyDarkScrim} />}
          </View>
          <CardTitle className="text-center">暂无浏览记录</CardTitle>
          <ActionButton label="前往试卷库" onPress={() => router.push('/library')} />
        </Card>
      )}
      {hasPapers && (
        <GroupedSection>
          {papers?.map((paper) => {
            const viewedAt = paper.viewedAt ? new Date(paper.viewedAt) : undefined;
            const latest = latestEntries[paper.id];
            const delta = latest ? computePredictionDelta(latest.predictedScore, latest.score) : null;
            const deltaLabel = delta
              ? delta.status === 'exact'
                ? '精准'
                : delta.status === 'over'
                  ? `高估 ${delta.delta}`
                  : `低估 ${Math.abs(delta.delta)}`
              : null;
            const deltaColors = delta?.status === 'exact'
              ? { bg: colors.greenSoft, border: colors.greenBorder, text: colors.greenText }
              : delta?.status === 'over'
                ? { bg: colors.redSoft, border: colors.redBorder, text: colors.redText }
                : { bg: colors.blueSoft, border: colors.blueBorder, text: colors.blueText };
            const footer = latest ? (
              <View style={styles.historyFooter}>
                <Text style={{ color: colors.ink }} className="text-xs font-semibold tabular-nums">
                  {`${latest.score}/${latest.total} 分`}
                </Text>
                {deltaLabel && (
                  <View
                    style={[
                      styles.deltaChip,
                      { backgroundColor: deltaColors.bg, borderColor: deltaColors.border },
                    ]}>
                    <Text style={{ color: deltaColors.text }} className="text-[10.5px] font-semibold tabular-nums">
                      {deltaLabel}
                    </Text>
                  </View>
                )}
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={`查看 ${paper.title} 诊断报告`}
                  hitSlop={6}
                  style={[
                    styles.reportPill,
                    { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder },
                  ]}
                  onPress={(event) => {
                    event.stopPropagation?.();
                    void Haptics.selectionAsync().catch(() => {});
                    router.push({ pathname: '/paper/[slug]', params: { slug: paper.id, report: 'latest' } });
                  }}>
                  <Text style={{ color: colors.blueText }} className="text-[11px] font-semibold">
                    诊断
                  </Text>
                </PressableScale>
              </View>
            ) : viewedAt && Number.isFinite(viewedAt.getTime()) ? (
              <View className="flex-row items-center gap-1.5">
                <AppIcon sf="clock" fallback={Clock} size={13} color={colors.textSecondary} />
                <Text className="flex-1 text-xs text-text-secondary tabular-nums">浏览于 {viewedAt.toLocaleString()}</Text>
              </View>
            ) : undefined;
            return (
              <PaperCard
                key={paper.id}
                paper={paper}
                progress={progress[paper.id]}
                footer={footer}
                onPress={() => router.push({ pathname: '/paper/[slug]', params: { slug: paper.id } })}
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
  historyFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  deltaChip: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  reportPill: {
    marginLeft: 'auto',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 3,
    minHeight: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
