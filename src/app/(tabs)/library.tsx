import { router, useFocusEffect } from 'expo-router';
import { Search, X } from 'lucide-react-native';
import { useMemo, useCallback, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fetchPapers, type PaperSummary } from '@/api/tpaper';
import { MascotView } from '@/components/MascotView';
import { PaperCard } from '@/components/PaperCard';
import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { PressableScale } from '@/components/motion/PressableScale';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { useAuth } from '@/context/AuthProvider';
import { loadPaperProgressSummary } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

type Filter = 'all' | 'generated' | 'sample';
const njupt = '南京邮电大学';
const generalSchool = '通用';
const allSchools = '全部学校';

const skeletonPulse = {
  animationName: { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.55 } },
  animationDuration: '1200ms',
  animationIterationCount: 'infinite',
  animationTimingFunction: 'ease-in-out',
} as const;

function LibrarySkeleton() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reduced = useReducedMotion();
  return (
    <Animated.View accessibilityLabel="正在加载试卷" style={[styles.skeleton, !reduced && skeletonPulse]}>
      {[0, 1, 2, 3].map((row) => (
        <View key={row} style={styles.skeletonRow}>
          <View style={styles.skeletonAccent} />
          <View style={styles.skeletonCopy}>
            <View style={styles.skeletonTitle} />
            <View style={styles.skeletonMeta} />
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

export default function LibraryScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [progressMap, setProgressMap] = useState<Awaited<ReturnType<typeof loadPaperProgressSummary>>>({});
  const [filter, setFilter] = useState<Filter>('all');
  const { profile } = useAuth();
  const [school, setSchool] = useState(allSchools);
  const profileSchool = profile?.school?.trim();
  const schools = [...new Set([allSchools, njupt, generalSchool, ...(profileSchool ? [profileSchool] : [])])];
  const schoolFilter = schools.includes(school) ? school : allSchools;
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(true);
  const [failed, setFailed] = useState(false);
  const loading = useRef(false);

  const refresh = useCallback(async () => {
    if (loading.current) return;

    loading.current = true;
    setRefreshing(true);
    setFailed(false);
    try {
      setPapers(await fetchPapers());
    } catch {
      setFailed(true);
    } finally {
      loading.current = false;
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void refresh();
  }, [refresh]));

  useFocusEffect(useCallback(() => {
    let active = true;
    void loadPaperProgressSummary(papers.map(({ id }) => id)).then((progress) => {
      if (active) setProgressMap(progress);
    }).catch(() => {});
    return () => { active = false; };
  }, [papers]));

  const sampleCount = papers.filter((paper) => paper.isSample).length;
  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: `全部 ${papers.length}` },
    { key: 'generated', label: `我的生成 ${papers.length - sampleCount}` },
    { key: 'sample', label: `精选样例 ${sampleCount}` },
  ];
  const hasFilters = query.length > 0 || filter !== 'all' || schoolFilter !== allSchools;
  const keyword = query.trim().toLowerCase();
  const visiblePapers = papers.filter((paper) => {
    const paperSchool = paper.school?.trim() || (paper.id.startsWith('njupt-') ? njupt : generalSchool);
    if (schoolFilter !== allSchools && schoolFilter !== paperSchool) return false;
    if (filter === 'sample' && !paper.isSample) return false;
    if (filter === 'generated' && paper.isSample) return false;
    return !keyword || [paper.title, paper.subject].some(
      (text) => text?.toLowerCase().includes(keyword),
    );
  });

  return (
    <View style={styles.screen}>
      <WhiteGridBackground />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>试卷库</Text>
          <View style={styles.search}>
            <Search color={colors.textSecondary} size={19} />
            <TextInput
              accessibilityLabel="搜索试卷"
              placeholder="搜索试卷"
              placeholderTextColor={colors.textMuted}
              value={query}
              onChangeText={setQuery}
              returnKeyType="search"
              underlineColorAndroid="transparent"
              style={styles.searchInput}
            />
            {query.length > 0 && (
              <PressableScale accessibilityLabel="清空搜索" style={styles.clear} onPress={() => setQuery('')}>
                <X color={colors.textSecondary} size={17} />
              </PressableScale>
            )}
          </View>
          <SegmentedControl options={filters} value={filter} onChange={setFilter} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.schoolFilters}
            accessibilityRole="radiogroup" accessibilityLabel="学校筛选">
            {schools.map((item) => (
              <PressableScale key={item} accessibilityRole="radio" accessibilityState={{ checked: item === schoolFilter }}
                accessibilityLabel={item === profileSchool ? `${item}，我的学校` : item}
                style={[styles.schoolChip, item === profileSchool && styles.profileSchool, item === schoolFilter && styles.schoolSelected]}
                onPress={() => setSchool(item)}>
                <Text style={[styles.schoolLabel, (item === schoolFilter || item === profileSchool) && styles.schoolAccent]}>{item}</Text>
              </PressableScale>
            ))}
          </ScrollView>
          {failed && visiblePapers.length > 0 && (
            <View style={styles.errorRow}>
              <Text accessibilityRole="alert" style={styles.error}>试卷加载失败</Text>
              <PressableScale style={styles.action} onPress={refresh}>
                <Text style={styles.actionText}>重新加载</Text>
              </PressableScale>
            </View>
          )}
        </View>
        <FlatList
          data={visiblePapers}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <PaperCard
              paper={item}
              progress={progressMap[item.id]}
              onPress={() => router.push({ pathname: '/paper/[slug]', params: { slug: item.id } })}
            />
          )}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              colors={[colors.blueAccent]}
              tintColor={colors.blueAccent}
            />
          }
          ListEmptyComponent={refreshing && papers.length === 0 ? <LibrarySkeleton /> : (
            <View style={styles.empty}>
              <MascotView pose="think" size={64} />
              <Text accessibilityRole={failed ? 'alert' : undefined} style={failed ? styles.error : styles.emptyText}>
                {failed ? '试卷加载失败' : hasFilters ? '没有符合条件的试卷' : '试卷库暂无试卷'}
              </Text>
              <PressableScale style={styles.action} onPress={() => {
                if (failed) void refresh();
                else if (hasFilters) {
                  setQuery('');
                  setFilter('all');
                  setSchool(allSchools);
                } else router.navigate('/');
              }}>
                <Text style={styles.actionText}>{failed ? '重新加载' : hasFilters ? '清空筛选' : '去工作台导入'}</Text>
              </PressableScale>
            </View>
          )}
        />
      </SafeAreaView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  screen: { flex: 1 },
  header: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
  title: { color: colors.ink, fontSize: 29, fontWeight: '800' },
  search: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 13,
    paddingRight: 4,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
  },
  schoolFilters: { gap: 8 },
  schoolChip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  profileSchool: { borderColor: colors.blueBorder },
  schoolSelected: { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder },
  schoolLabel: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  schoolAccent: { color: colors.blueAccent },
  searchInput: { flex: 1, alignSelf: 'stretch', color: colors.ink, fontSize: 15 },
  list: { width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1, gap: 10, paddingHorizontal: 20, paddingBottom: 20 },
  clear: { justifyContent: 'center', alignItems: 'center' },
  skeleton: { gap: 10 },
  skeletonRow: {
    minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12,
    backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: 14,
  },
  skeletonAccent: { height: 36, width: 36, borderRadius: 10, backgroundColor: colors.blueSurface },
  skeletonCopy: { flex: 1, gap: 8 },
  skeletonTitle: { width: '52%', height: 12, borderRadius: 3, backgroundColor: colors.border },
  skeletonMeta: { width: '28%', height: 8, borderRadius: 3, backgroundColor: colors.border },
  empty: { alignItems: 'center', gap: 10, paddingTop: 32 },
  emptyText: { color: colors.textSecondary, textAlign: 'center' },
  action: {
    paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center',
    backgroundColor: colors.primary, borderRadius: 12,
  },
  actionText: { color: colors.onPrimary, fontWeight: '700' },
  errorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  error: { color: colors.red },
});
