import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Text, View } from 'react-native';

import type { PaperSummary } from '@/api/tpaper';
import { PaperCard } from '@/components/PaperCard';
import { AccountScreen, ActionButton, useAccountStyles } from '@/components/me/AccountUI';
import { useToast } from '@/components/motion/ToastHost';
import { clearRecentPapers, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

export default function HistoryScreen() {
  const styles = useAccountStyles();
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
    <AccountScreen title="浏览记录" action={papers.length && !loading
      ? <ActionButton label="清空记录" secondary onPress={confirmClear} /> : undefined}>
      {loading ? <ActivityIndicator color={colors.blueAccent} accessibilityLabel="加载浏览记录" />
        : failed ? <Text accessibilityRole="alert" style={styles.error}>无法读取浏览记录</Text>
          : !papers.length ? <Text style={styles.body}>暂无浏览记录</Text>
            : papers.map((paper) => (
              <View key={paper.id} style={{ gap: 5 }}>
                <PaperCard paper={paper} progress={progress[paper.id]}
                  onPress={() => router.push({ pathname: '/paper/[slug]', params: { slug: paper.id } })} />
                {!!paper.viewedAt && <Text style={styles.body}>{new Date(paper.viewedAt).toLocaleString()}</Text>}
              </View>
            ))}
    </AccountScreen>
  );
}
