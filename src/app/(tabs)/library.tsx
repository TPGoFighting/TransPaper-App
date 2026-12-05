import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { Search, SlidersHorizontal, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, Platform, RefreshControl, ScrollView, StyleSheet, View, type ListRenderItem } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { fetchPapers, getCachedPapersSync, loadOfflinePapers, type PaperSummary } from '@/api/tpaper';
import { getPaperSchool, PaperCard } from '@/components/PaperCard';
import { MetallicPillButton } from '@/components/atmosphere/MetallicPillButton';
import { PressableScale } from '@/components/motion/PressableScale';
import { DragSheet } from '@/components/motion/DragSheet';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { useWorkbenchAction } from '@/context/WorkbenchActionContext';
import { useAuth } from '@/context/AuthProvider';
import {
  ALL_SCHOOLS,
  ALL_SUBJECTS,
  countActiveLibraryFilters,
  filterAndSortLibraryPapers,
  type LibrarySort,
  type LibrarySource,
} from '@/lib/paper-view';
import { loadLastStudiedPaper, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/tokens';

const sourceOptions = [
  { key: 'all', label: '全部' },
  { key: 'generated', label: '我的' },
  { key: 'mock', label: '模拟' },
  { key: 'sample', label: '样例' },
] as const;
const sortOptions = [
  { key: 'default', label: '默认' },
  { key: 'progress', label: '最近有进度' },
  { key: 'questions', label: '题量最多' },
] as const;
type Source = LibrarySource;
type Sort = LibrarySort;
const allSchools = ALL_SCHOOLS;
const allSubjects = ALL_SUBJECTS;
const byName = (a: string, b: string) => a.localeCompare(b, 'zh-CN');
const paperKey = (paper: PaperSummary) => paper.id;
const openPaper = (id: string) => router.push({ pathname: '/paper/[slug]', params: { slug: id } });

const emptyStylus = require('@/assets/brand3d/b08-empty-stylus.jpg');

type ProgressMap = Awaited<ReturnType<typeof loadPaperProgressSummary>>;

function sameProgressMap(a: ProgressMap, b: ProgressMap): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const skeletonPulse = {
  animationName: { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.65 } },
  animationDuration: '1200ms',
  animationIterationCount: 'infinite',
  animationTimingFunction: 'ease-in-out',
} as const;

function LibrarySkeleton() {
  const reduced = useReducedMotion();
  return (
    <Animated.View accessible accessibilityLabel="正在加载试卷" style={!reduced ? skeletonPulse : undefined}>
      {[0, 1, 2].map((row) => (
        <View key={row} className="flex-row items-center justify-between border-b border-border py-5">
          <Skeleton className={row === 1 ? 'h-4 w-4/5 rounded' : 'h-4 w-3/5 rounded'} />
          <Skeleton className="h-3 w-8 rounded" />
        </View>
      ))}
    </Animated.View>
  );
}

function FilterRow<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
}) {
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-sm font-semibold">{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}>
        {options.map(({ key, label: optionLabel }) => {
          const selected = key === value;
          return (
            <Button
              key={key}
              variant={selected ? 'navy' : 'outline'}
              size="xs"
              className="min-h-[44px] max-w-[160px] rounded-full"
              accessibilityLabel={optionLabel}
              accessibilityRole="radio"
              aria-checked={selected}
              onPress={() => onChange(key)}>
              <Text numberOfLines={1}>{optionLabel}</Text>
            </Button>
          );
        })}
      </ScrollView>
    </View>
  );
}

export default function LibraryScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { request } = useWorkbenchAction();
  const openWorkshop = useCallback(() => {
    Keyboard.dismiss();
    request('open');
    router.navigate('/');
  }, [request]);
  const { profile } = useAuth();
  const profileSchool = profile?.school?.trim();
  const [papers, setPapers] = useState<PaperSummary[]>(() => getCachedPapersSync() ?? []);
  const [progressMap, setProgressMap] = useState<ProgressMap>({});
  const [recentOrder, setRecentOrder] = useState<string[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const closeFilters = useCallback(() => setFilterOpen(false), []);
  const [source, setSource] = useState<Source>('all');
  const [school, setSchool] = useState(allSchools);
  const [subject, setSubject] = useState(allSubjects);
  const [sort, setSort] = useState<Sort>('default');
  const [wrongOnly, setWrongOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(() => !getCachedPapersSync());
  const [failed, setFailed] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const loading = useRef(false);
  const hasPapersRef = useRef(papers.length > 0);
  useEffect(() => {
    hasPapersRef.current = papers.length > 0;
  }, [papers.length]);

  const refresh = useCallback(async ({ force = false, silent = false }: { force?: boolean; silent?: boolean } = {}) => {
    if (loading.current) return;
    loading.current = true;
    if (!silent || !hasPapersRef.current) setRefreshing(true);
    setFailed(false);
    try {
      const next = await fetchPapers({ forceRefresh: force });
      setOfflineMode(false);
      setPapers((prev) => (prev === next ? prev : next));
    } catch {
      if (!hasPapersRef.current) {
        const cached = await loadOfflinePapers().catch(() => [] as PaperSummary[]);
        const fallback = cached.length > 0 ? cached : await loadRecentPapers().catch(() => [] as PaperSummary[]);
        if (fallback.length > 0) {
          setOfflineMode(true);
          setPapers(fallback);
        }
      }
      setFailed(true);
    } finally {
      loading.current = false;
      setRefreshing(false);
    }
  }, []);

  const forceRefresh = useCallback(() => {
    void refresh({ force: true });
  }, [refresh]);

  useFocusEffect(useCallback(() => {
    void refresh({ silent: true });
  }, [refresh]));

  useFocusEffect(useCallback(() => {
    let active = true;
    void loadPaperProgressSummary(papers.map(({ id }) => id)).then((progress) => {
      if (active) setProgressMap((prev) => (sameProgressMap(prev, progress) ? prev : progress));
    }).catch(() => {});
    return () => { active = false; };
  }, [papers]));

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.all([loadLastStudiedPaper(), loadRecentPapers()]).then(([last, recent]) => {
      if (!active) return;
      const nextOrder = last ? [last.id, ...recent.filter(({ id }) => id !== last.id).map(({ id }) => id)] : recent.map(({ id }) => id);
      setRecentOrder((prev) => (sameStringArray(prev, nextOrder) ? prev : nextOrder));
    }).catch(() => {});
    return () => { active = false; };
  }, []));

  const schools = useMemo(() => [...new Set([
    allSchools, ...(profileSchool ? [profileSchool] : []), ...papers.map(getPaperSchool).sort(byName), '通用',
  ])], [papers, profileSchool]);
  const subjects = useMemo(() => [allSubjects, ...new Set(papers.map((paper) => paper.subject?.trim()).filter(Boolean).sort(byName))], [papers]);
  const activeSchool = schools.includes(school) ? school : allSchools;
  const activeSubject = subjects.includes(subject) ? subject : allSubjects;
  const activeFilterCount = countActiveLibraryFilters({ school: activeSchool, subject: activeSubject, sort, wrongOnly });
  const hasFilters = !!query.trim() || source !== 'all' || activeFilterCount > 0;

  function resetDetails() {
    setSchool(allSchools);
    setSubject(allSubjects);
    setSort('default');
    setWrongOnly(false);
  }

  function resetFilters() {
    setQuery('');
    setSource('all');
    resetDetails();
  }

  const visiblePapers = useMemo(() => filterAndSortLibraryPapers({
    papers,
    progressMap,
    recentOrder,
    school: activeSchool,
    subject: activeSubject,
    source,
    sort,
    wrongOnly,
    query,
  }), [activeSchool, activeSubject, papers, progressMap, query, recentOrder, sort, source, wrongOnly]);

  const studyingCount = visiblePapers.filter(({ id, questionCount }) => {
    const answered = progressMap[id]?.answered ?? 0;
    return answered > 0 && (questionCount <= 0 || answered < questionCount);
  }).length;
  const initialLoading = refreshing && papers.length === 0;
  const totalWrongCount = papers.reduce((sum, { id }) => sum + (progressMap[id]?.wrong ?? 0), 0);
  const showSource = source === 'all';
  const renderPaper = useCallback<ListRenderItem<PaperSummary>>(({ item }) => (
    <PaperCard paper={item} progress={progressMap[item.id]} showSource={showSource} onPress={openPaper} />
  ), [progressMap, showSource]);

  const listHeader = useMemo(() => (
    <View className="gap-3 pt-3 pb-2">
      <View className="min-h-[56px] flex-row items-center gap-2.5">
        <Text accessibilityRole="header" style={typography.display} className="min-w-0 flex-1">试卷</Text>
        <PressableScale
          style={[styles.utility, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}
          accessibilityLabel={activeFilterCount ? '筛选，已启用 ' + activeFilterCount + ' 项' : '筛选'}
          accessibilityState={{ expanded: filterOpen }}
          hitSlop={4} onPress={() => { Keyboard.dismiss(); setFilterOpen(true); }}>
          <SlidersHorizontal color={colors.ink} size={17} />
          {activeFilterCount > 0 && <View className="absolute top-0 right-0 size-2.5 rounded-full bg-blue-accent" />}
        </PressableScale>
      </View>
      <View className="relative justify-center rounded-full bg-surface-subtle"
        style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder }}>
        <Input accessibilityLabel="搜索试卷" placeholder="搜索试卷" placeholderTextColor={colors.placeholder}
          value={query} onChangeText={setQuery} returnKeyType="search"
          className={'min-h-11 rounded-full border-0 bg-transparent pl-10 ' + (query ? 'pr-12' : 'pr-4')} />
        <View pointerEvents="none" className="absolute left-3.5">
          <Search color={colors.textSecondary} size={17} />
        </View>
        {!!query && (
          <Button variant="ghost" size="icon" className="absolute right-0.5 rounded-full"
            accessibilityLabel="清空搜索" onPress={() => setQuery('')}>
            <X color={colors.textSecondary} size={17} />
          </Button>
        )}
      </View>
      <SegmentedControl options={sourceOptions} value={source} onChange={setSource} />
      {failed && papers.length > 0 && (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text accessibilityRole="alert" className={offlineMode ? 'text-xs text-text-secondary' : 'text-sm text-red-text'}>
            {offlineMode ? '离线缓存 · 仅显示已同步列表' : '试卷加载失败'}
          </Text>
          <Button variant="outline" size="sm" onPress={forceRefresh}><Text>{offlineMode ? '重试' : '重新加载'}</Text></Button>
        </View>
      )}
    </View>
  ), [activeFilterCount, colors.border, colors.glassBorder, colors.ink, colors.placeholder, colors.surfaceSubtle, colors.textSecondary, failed, filterOpen, forceRefresh, offlineMode, papers.length, query, source]);

  return (
    <View className="flex-1 bg-canvas">
      <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1 }}>
        <FlatList
          data={visiblePapers}
          keyExtractor={paperKey}
          renderItem={renderPaper}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={5}
          updateCellsBatchingPeriod={30}
          removeClippedSubviews={Platform.OS === 'android'}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingBottom: 120 + insets.bottom }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing && !initialLoading} onRefresh={forceRefresh} colors={[colors.blueAccent]} tintColor={colors.blueAccent} />}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={initialLoading ? <LibrarySkeleton /> : (() => {
            const emptyError = failed && papers.length === 0;
            return (
              <View className="items-center gap-3 py-8">
                <View style={[styles.emptyArtFrame, {
                  borderColor: colors.glassBorder,
                  backgroundColor: isDark ? colors.surfaceSubtle : '#F4F6FC',
                }]}>
                  <Image source={emptyStylus} cachePolicy="memory-disk" contentFit="cover" style={styles.emptyArtImage} accessible={false} />
                  {isDark && <View pointerEvents="none" style={styles.emptyDarkScrim} />}
                </View>
                <Text accessibilityRole={emptyError ? 'alert' : undefined} className={emptyError ? 'text-center font-semibold text-red-text' : 'text-center font-semibold'}>
                  {emptyError ? '试卷加载失败' : hasFilters ? '没有符合条件的试卷' : '试卷库暂无试卷'}
                </Text>
                <Button size="sm" className="rounded-full" onPress={emptyError ? forceRefresh : hasFilters ? resetFilters : openWorkshop}>
                  <Text>{emptyError ? '重新加载' : hasFilters ? '重置筛选' : '去工作台导入'}</Text>
                </Button>
              </View>
            );
          })()}
        />
        <DragSheet visible={filterOpen} title="筛选试卷" height={452} onClose={closeFilters}>
          <View className="flex-1 px-4">
            <ScrollView
              className="flex-1"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 12, paddingTop: 4, paddingBottom: 10 }}>
              <FilterRow label="学校" options={schools.map((key) => ({ key, label: key }))} value={activeSchool} onChange={setSchool} />
              <FilterRow label="学科" options={subjects.map((key) => ({ key, label: key }))} value={activeSubject} onChange={setSubject} />
              <FilterRow label="排序" options={sortOptions} value={sort} onChange={setSort} />
              {totalWrongCount > 0 && (
                <FilterRow
                  label="错题"
                  options={[{ key: 'all', label: '全部' }, { key: 'wrong', label: `仅看有错题 (${totalWrongCount})` }]}
                  value={wrongOnly ? 'wrong' : 'all'}
                  onChange={(value) => setWrongOnly(value === 'wrong')}
                />
              )}
              {!initialLoading && (!failed || papers.length > 0) && (
                <Text className="text-xs text-text-secondary tabular-nums">{visiblePapers.length} 份试卷 · {studyingCount} 份在练</Text>
              )}
            </ScrollView>
            <View className="flex-row gap-2 border-t border-border pt-3 pb-2.5">
              <MetallicPillButton variant="glass" disabled={!hasFilters} onPress={resetFilters} label="重置" />
              <MetallicPillButton className="flex-1" onPress={closeFilters} label={'查看 ' + visiblePapers.length + ' 份试卷'} />
            </View>
          </View>
        </DragSheet>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1, paddingHorizontal: 24 },
  utility: { width: 36, height: 36, minWidth: 36, minHeight: 36, borderRadius: 18, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  emptyArtFrame: { width: 112, height: 112, borderRadius: 28, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  emptyArtImage: { width: '100%', height: '100%' },
  emptyDarkScrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10, 11, 14, 0.34)' },
});
