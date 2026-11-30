import { router, useFocusEffect } from 'expo-router';
import { Clock } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, View } from 'react-native';

import type { PaperSummary } from '@/api/tpaper';
import { PaperCard } from '@/components/PaperCard';
import { EmptyLibraryArt } from '@/components/illustrations/AcademicArtwork';
import { AccountScreen, ActionButton } from '@/components/me/AccountUI';
import { useToast } from '@/components/motion/ToastHost';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardTitle } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { clearRecentPapers, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

export default function HistoryScreen() {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [progress, setProgress] = useState<Awaited<ReturnType<typeof loadPaperProgressSummary>>>({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    void loadRecentPapers().then(async (records) => {
      const summary = await loadPaperProgressSummary(records.map(({ id }) => id)).catch(() => ({}));
      if (active) {
        setPapers(records);
        setProgress(summary);
        setLoading(false);
      }
    }).catch(() => {
      if (active) { setFailed(true); setLoading(false); }
    });
    return () => { active = false; };
  }, []));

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
    <AccountScreen title="浏览记录" action={papers.length > 0 && !loading && !failed
      ? <Button variant="secondary" size="sm" className="h-auto min-h-9 shrink py-1.5" onPress={confirmClear}><Text>清空记录</Text></Button> : undefined}>
      {loading && <ActivityIndicator color={colors.blueAccent} accessibilityLabel="加载浏览记录" />}
      {!loading && (failed ? (
        <Text accessibilityRole="alert" className="rounded-xl border border-red-border bg-red-soft p-4 text-sm text-red">无法读取浏览记录</Text>
      ) : papers.length === 0 ? (
        <Card className="items-center rounded-3xl py-6">
          <EmptyLibraryArt size={144} />
          <View className="gap-1">
            <CardTitle className="text-center">暂无浏览记录</CardTitle>
            <CardDescription className="text-center">看过的试卷会出现在这里。</CardDescription>
          </View>
          <ActionButton label="前往试卷库" onPress={() => router.push('/library')} />
        </Card>
      ) : papers.map((paper) => {
        const viewedAt = paper.viewedAt ? new Date(paper.viewedAt) : undefined;
        return (
          <View key={paper.id} className="gap-1.5">
            <PaperCard paper={paper} progress={progress[paper.id]}
              onPress={() => router.push({ pathname: '/paper/[slug]', params: { slug: paper.id } })} />
            {viewedAt && Number.isFinite(viewedAt.getTime()) && (
              <View className="flex-row items-center gap-1.5 px-2">
                <Clock size={13} color={colors.textSecondary} />
                <Text className="flex-1 text-xs text-text-secondary">浏览于 {viewedAt.toLocaleString()}</Text>
              </View>
            )}
          </View>
        );
      }))}
    </AccountScreen>
  );
}
