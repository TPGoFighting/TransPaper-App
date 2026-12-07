import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { Files, Search, SlidersHorizontal, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, Platform, RefreshControl, ScrollView, StyleSheet, View, type ListRenderItem } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { fetchPapers, getCachedPapersSync, loadOfflinePapers, type PaperSummary } from '@/api/tpaper';
import { getPaperSchool, PaperCard } from '@/components/PaperCard';
import { AppIcon } from '@/components/apple/AppIcon';
import { DragSheet } from '@/components/motion/DragSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/context/AuthProvider';
import { useWorkbenchAction } from '@/context/WorkbenchActionContext';
import { subscribeProgressSync } from '@/lib/progress-sync';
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

const sourceOptions = [
  { key: 'all', label: '全部' },
  { key: 'generated', label: '我的转录' },
  { key: 'mock', label: '我的模拟' },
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
const editorialSerif = Platform.select({ ios: 'Georgia', android: 'serif', web: 'Georgia, "Times New Roman", serif' });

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

function LibrarySkeleton() {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel="正在加载试卷">
      {[0, 1, 2].map((row) => (
        <View key={row} className="flex-row items-center justify-between py-5"
          style={[styles.rowDivider, { borderColor: colors.border }]}>
          <Skeleton className={row === 1 ? 'h-4 w-4/5 rounded' : 'h-4 w-3/5 rounded'} />
          <Skeleton className="h-3 w-8 rounded" />
        </View>
      ))}
    </View>
  );
}

function FilterRow<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
}) {
  const { colors } = useTheme();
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
              variant={selected ? 'secondary' : 'outline'}
              style={selected
                ? { backgroundColor: colors.blueSoft, borderColor: colors.blueAccent, borderWidth: 1 }
                : undefined}
              size="xs"
              className="min-h-[44px] max-w-[160px] rounded-full"
              accessibilityLabel={optionLabel}
              accessibilityRole="radio"
              aria-checked={selected}
              onPress={() => {
                if (selected) return;
                void Haptics.selectionAsync().catch(() => {});
                onChange(key);
              }}>
              <Text
                numberOfLines={1}
                style={selected ? { color: colors.blueText, fontWeight: '600' } : undefined}>
                {optionLabel}
              </Text>
            </Button>
          );
        })}
      </ScrollView>
    </View>
  );
}

export default function LibraryScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { request } = useWorkbenchAction();
  const openWorkshop = useCallback(() => {
    Keyboard.dismiss();
    request('open');
    router.navigate('/');
  }, [request]);
  const openTranscribe = useCallback(() => {
    Keyboard.dismiss();
    request('transcribe');
    router.navigate('/');
  }, [request]);
  const openMock = useCallback(() => {
    Keyboard.dismiss();
    request('mock');
    router.navigate('/');
  }, [request]);
  const openAuth = useCallback(() => {
    Keyboard.dismiss();
    router.push('/auth');
  }, []);

  const { session, profile } = useAuth();
  const user = session?.user ?? null;
  const userId = user?.id ?? null;
  const profileSchool = profile?.school?.trim();

  const [papers, setPapers] = useState<PaperSummary[]>(() => (userId ? (getCachedPapersSync() ?? []) : []));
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
  const [refreshing, setRefreshing] = useState(() => Boolean(userId) && !getCachedPapersSync());
  const [failed, setFailed] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const loading = useRef(false);
  const hasPapersRef = useRef(papers.length > 0);
  const userIdRef = useRef(userId);
  const prevAuthUserId = useRef<string | null>(userId);

  const [libraryUserId, setLibraryUserId] = useState(userId);
  if (libraryUserId !== userId) {
    setLibraryUserId(userId);
    setQuery('');
    setSource('all');
    setSchool(allSchools);
    setSubject(allSubjects);
    setSort('default');
    setWrongOnly(false);
    setOfflineMode(false);
    setFailed(false);
    setPapers([]);
    setRefreshing(Boolean(userId));
  }

  useEffect(() => {
    hasPapersRef.current = papers.length > 0;
  }, [papers.length]);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  const refresh = useCallback(async ({ force = false, silent = false }: { force?: boolean; silent?: boolean } = {}) => {
    if (!userIdRef.current) {
      setOfflineMode(false);
      setFailed(false);
      setPapers([]);
      setRefreshing(false);
      return;
    }
    if (loading.current && !force) return;
    loading.current = true;
    if (!silent || !hasPapersRef.current) setRefreshing(true);
    setFailed(false);
    try {
      const requestUserId = userIdRef.current;
      const next = await fetchPapers({ forceRefresh: force });
      if (userIdRef.current !== requestUserId) return;
      setOfflineMode(false);
      setPapers((prev) => (prev === next ? prev : next));
    } catch {
      if (!userIdRef.current) {
        setPapers([]);
        setFailed(false);
        return;
      }
      if (!hasPapersRef.current) {
        const cached = await loadOfflinePapers().catch(() => [] as PaperSummary[]);
        const fallback = cached.length > 0 ? cached : await loadRecentPapers().catch(() => [] as PaperSummary[]);
        if (fallback.length > 0 && userIdRef.current) {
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

  useEffect(() => {
    if (prevAuthUserId.current === userId) return;
    if (!userId) {
      prevAuthUserId.current = null;
      return;
    }
    const frame = requestAnimationFrame(() => {
      prevAuthUserId.current = userId;
      void refresh({ force: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [refresh, userId]);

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

  useEffect(() => subscribeProgressSync(() => {
    void loadPaperProgressSummary(papers.map(({ id }) => id)).then((progress) => {
      setProgressMap((prev) => (sameProgressMap(prev, progress) ? prev : progress));
    }).catch(() => {});
  }), [papers]);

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
    allSchools, ...(profileSchool ? [profileSchool] : []), ...papers.map(getPaperSchool).sort(byName),
  ])], [papers, profileSchool]);
  const subjects = useMemo(() => [allSubjects, ...new Set(papers.map((paper) => paper.subject?.trim()).filter(Boolean).sort(byName))], [papers]);
  const activeSchool = schools.includes(school) ? school : allSchools;
  const activeSubject = subjects.includes(subject) ? subject : allSubjects;
  const activeFilterCount = countActiveLibraryFilters({ school: activeSchool, subject: activeSubject, sort, wrongOnly });
  const hasFilters = !!query.trim() || source !== 'all' || activeFilterCount > 0;
  const showControls = papers.length > 0 || hasFilters;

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

  const initialLoading = refreshing && papers.length === 0;
  const totalWrongCount = papers.reduce((sum, { id }) => sum + (progressMap[id]?.wrong ?? 0), 0);
  const showSource = source === 'all';
  const renderPaper = useCallback<ListRenderItem<PaperSummary>>(({ item }) => (
    <PaperCard paper={item} progress={progressMap[item.id]} showSource={showSource} onPress={openPaper} />
  ), [progressMap, showSource]);

  const listHeader = useMemo(() => (
    <View className="gap-3.5 pt-4 pb-2">
      <View className="min-h-[56px] flex-row items-center gap-3">
        <View className="min-w-0 flex-1 gap-1">
          <Text accessibilityRole="header" style={[styles.editorialTitle, { fontFamily: editorialSerif }]}>我的试卷库</Text>
          {papers.length > 0 && (
            <Text numberOfLines={1} className="text-xs text-text-secondary tabular-nums">{papers.length} 份</Text>
          )}
        </View>
        <PressableScale
          style={styles.utilityTouch}
          accessibilityLabel={activeFilterCount ? '筛选，已启用 ' + activeFilterCount + ' 项' : '筛选'}
          accessibilityState={{ expanded: filterOpen }}
          onPress={() => { Keyboard.dismiss(); setFilterOpen(true); }}>
          <View style={[
            styles.utility,
            activeFilterCount > 0
              ? { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder }
              : { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
          ]}>
            <AppIcon
              sf="line.3.horizontal.decrease"
              fallback={SlidersHorizontal}
              color={activeFilterCount > 0 ? colors.blueAccent : colors.ink}
              size={18}
            />
          </View>
          {activeFilterCount > 0 && <View style={[styles.filterDot, { backgroundColor: colors.accentDot }]} />}
        </PressableScale>
      </View>
      {showControls && (
        <>
          <View className="relative justify-center">
            <Input
              accessibilityLabel="搜索试卷"
              placeholder="搜索试卷"
              placeholderTextColor={colors.placeholder}
              value={query}
              onChangeText={setQuery}
              returnKeyType="search"
              className={'min-h-11 rounded-full bg-surface-subtle pl-10 ' + (query ? 'pr-12' : 'pr-4')}
            />
            <View pointerEvents="none" className="absolute left-3.5">
              <AppIcon sf="magnifyingglass" fallback={Search} color={colors.textSecondary} size={17} />
            </View>
            {!!query && (
              <Button variant="ghost" size="icon" className="absolute right-0.5 rounded-full"
                accessibilityLabel="清空搜索" onPress={() => setQuery('')}>
                <AppIcon sf="xmark.circle.fill" fallback={X} color={colors.textSecondary} size={17} />
              </Button>
            )}
          </View>
          <SegmentedControl options={sourceOptions} value={source} onChange={setSource} />
        </>
      )}
      {failed && papers.length > 0 && (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text accessibilityRole="alert" className={offlineMode ? 'text-xs text-text-secondary' : 'text-sm text-red-text'}>
            {offlineMode ? '离线缓存' : '加载失败'}
          </Text>
          <Button variant="outline" size="sm" onPress={forceRefresh}><Text>{offlineMode ? '重试' : '重新加载'}</Text></Button>
        </View>
      )}
    </View>
  ), [activeFilterCount, colors.accentDot, colors.blueAccent, colors.blueBorder, colors.blueSoft, colors.border, colors.ink, colors.placeholder, colors.surfaceSubtle, colors.textSecondary, failed, filterOpen, forceRefresh, offlineMode, papers.length, query, showControls, source]);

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
          refreshControl={<RefreshControl refreshing={refreshing && !initialLoading} onRefresh={forceRefresh} colors={[colors.ink]} tintColor={colors.ink} />}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={initialLoading ? <LibrarySkeleton /> : (() => {
            const emptyError = failed && papers.length === 0;
            const headline = emptyError
              ? '加载失败'
              : hasFilters
                ? '无匹配试卷'
                : !user
                  ? '尚未登录'
                  : '暂无试卷';
            const primaryLabel = emptyError
              ? '重试'
              : hasFilters
                ? '重置筛选'
                : !user
                  ? '登录'
                  : '导入试卷';
            const onPrimary = emptyError
              ? forceRefresh
              : hasFilters
                ? resetFilters
                : !user
                  ? openAuth
                  : openTranscribe;

            return (
              <View style={styles.emptyStage}>
                <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}
                  accessible={false}>
                  <Files color={colors.textSecondary} size={30} strokeWidth={1.4} />
                </View>
                <Text
                  accessibilityRole={emptyError ? 'alert' : undefined}
                  style={[styles.emptyHeadline, { fontFamily: editorialSerif }]}
                  className={emptyError ? 'text-center text-red-text' : 'text-center'}>
                  {headline}
                </Text>
                <Button className="min-h-[44px] rounded-full px-6" onPress={onPrimary}>
                  <Text>{primaryLabel}</Text>
                </Button>
                {!emptyError && !hasFilters && (
                  <PressableScale hitSlop={8} onPress={!user ? openWorkshop : openMock}>
                    <Text className="text-xs font-medium text-text-secondary">
                      {!user ? '去工作台 ›' : 'AI 模拟卷 ›'}
                    </Text>
                  </PressableScale>
                )}
              </View>
            );
          })()}
        />
        <DragSheet visible={filterOpen} title="筛选试卷" height={452} onClose={closeFilters}>
          <View className="flex-1 px-6">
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
            </ScrollView>
            <View className="flex-row gap-2 pt-3 pb-2.5" style={[styles.filterFooter, { borderColor: colors.border }]}>
              <Button variant="secondary" size="lg" disabled={!hasFilters} onPress={resetFilters}><Text>重置</Text></Button>
              <Button size="lg" className="flex-1" onPress={closeFilters}><Text>查看 {visiblePapers.length} 份试卷</Text></Button>
            </View>
          </View>
        </DragSheet>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1, paddingHorizontal: 24 },
  editorialTitle: { fontSize: 28, lineHeight: 34, fontWeight: '600', letterSpacing: -0.4 },
  utilityTouch: { width: 44, height: 44, minWidth: 44, minHeight: 44, borderRadius: 22 },
  utility: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterDot: { position: 'absolute', top: 3, right: 3, width: 5, height: 5, borderRadius: 2.5 },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth },
  filterFooter: { borderTopWidth: StyleSheet.hairlineWidth },
  emptyStage: { alignItems: 'center', paddingTop: 48, paddingBottom: 24, gap: 20 },
  emptyIcon: {
    width: 68, height: 68, borderRadius: 20, borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center',
  },
  emptyHeadline: { fontSize: 21, lineHeight: 30, fontWeight: '500', letterSpacing: -0.3 },
});
