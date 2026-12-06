import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { Clock } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import type { PaperSummary } from '@/api/tpaper';
import { PaperCard } from '@/components/PaperCard';
import { AppIcon } from '@/components/apple/AppIcon';
import { AccountScreen, ActionButton, GroupedSection } from '@/components/me/AccountUI';
import { useToast } from '@/components/motion/ToastHost';
import { Button } from '@/components/ui/Button';
import { Card, CardTitle } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { clearRecentPapers, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

const emptyStylus = require('@/assets/brand3d/b08-empty-stylus.jpg');

export default function HistoryScreen() {
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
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
      const records = await loadRecentPapers();
      const summary = await loadPaperProgressSummary(records.map(({ id }) => id)).catch(() => ({}));
      if (id === requestId.current) {
        setPapers(records);
        setProgress(summary);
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

  const hasPapers = !!papers?.length;

  function confirmClear() {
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
    <AccountScreen title="浏览记录" grouped action={hasPapers && !loading && !failed
      ? <Button variant="secondary" size="sm" className="min-h-[40px] shrink rounded-full px-3.5 py-1.5" onPress={confirmClear}><Text>清空</Text></Button> : undefined}>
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
          <View style={[styles.emptyArtFrame, {
            borderColor: colors.glassBorder,
            backgroundColor: isDark ? colors.surfaceSubtle : '#F4F6FC',
          }]}>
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
            const footer = viewedAt && Number.isFinite(viewedAt.getTime()) ? (
              <View className="flex-row items-center gap-1.5">
                <AppIcon sf="clock" fallback={Clock} size={13} color={colors.textSecondary} />
                <Text className="flex-1 text-xs text-text-secondary">浏览于 {viewedAt.toLocaleString()}</Text>
              </View>
            ) : undefined;
            return (
              <PaperCard key={paper.id} paper={paper} progress={progress[paper.id]} footer={footer}
                onPress={() => router.push({ pathname: '/paper/[slug]', params: { slug: paper.id } })} />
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
});
