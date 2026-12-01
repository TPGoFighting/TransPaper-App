import { router, useFocusEffect } from 'expo-router';
import { Search, SlidersHorizontal, X } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, RefreshControl, ScrollView, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fetchPapers, type PaperSummary } from '@/api/tpaper';
import { getPaperSchool, PaperCard } from '@/components/PaperCard';
import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { EmptyLibraryArt } from '@/components/illustrations/AcademicArtwork';
import { DragSheet } from '@/components/motion/DragSheet';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/context/AuthProvider';
import { loadLastStudiedPaper, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

const sourceOptions = [
  { key: 'all', label: '全部' },
  { key: 'generated', label: '我的生成' },
  { key: 'sample', label: '精选样例' },
] as const;
const sortOptions = [
  { key: 'default', label: '默认' },
  { key: 'progress', label: '最近有进度' },
  { key: 'questions', label: '题量最多' },
] as const;
type Source = (typeof sourceOptions)[number]['key'];
type Sort = (typeof sortOptions)[number]['key'];
const allSchools = '全部学校';
const allSubjects = '全部学科';
const byName = (a: string, b: string) => a.localeCompare(b, 'zh-CN');

const skeletonPulse = {
  animationName: { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.65 } },
  animationDuration: '1200ms',
  animationIterationCount: 'infinite',
  animationTimingFunction: 'ease-in-out',
} as const;

function LibrarySkeleton({ showSource }: { showSource: boolean }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View accessible accessibilityLabel="正在加载试卷" style={[{ gap: 8 }, !reduced && skeletonPulse]}>
      {[0, 1, 2].map((row) => (
        <Card key={row} className="gap-1 p-3">
          <View className="flex-row items-center gap-2">
            <View className="min-h-5 flex-1 justify-center">
              <Skeleton className={row === 1 ? 'h-4 w-4/5 rounded' : 'h-4 w-3/5 rounded'} />
            </View>
            {showSource && <Skeleton className="h-5 w-10 rounded-md" />}
            <Skeleton className="h-3 w-4 rounded" />
          </View>
          <View className="h-4 justify-center">
            <Skeleton className="h-3 w-4/5 rounded" />
          </View>
        </Card>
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
              variant={selected ? 'secondary' : 'outline'}
              size="xs"
              className="max-w-[160px]"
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
  const { colors } = useTheme();
  const { profile } = useAuth();
  const profileSchool = profile?.school?.trim();
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [progressMap, setProgressMap] = useState<Awaited<ReturnType<typeof loadPaperProgressSummary>>>({});
  const [recentOrder, setRecentOrder] = useState<string[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const closeFilters = useCallback(() => setFilterOpen(false), []);
  const [source, setSource] = useState<Source>('all');
  const [school, setSchool] = useState(allSchools);
  const [subject, setSubject] = useState(allSubjects);
  const [sort, setSort] = useState<Sort>('default');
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

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.all([loadLastStudiedPaper(), loadRecentPapers()]).then(([last, recent]) => {
      if (active) setRecentOrder(last ? [last.id, ...recent.filter(({ id }) => id !== last.id).map(({ id }) => id)] : recent.map(({ id }) => id));
    }).catch(() => {});
    return () => { active = false; };
  }, []));

  const schools = useMemo(() => [...new Set([
    allSchools, ...(profileSchool ? [profileSchool] : []), '南京邮电大学', '通用', ...papers.map(getPaperSchool).sort(byName),
  ])], [papers, profileSchool]);
  const subjects = useMemo(() => [allSubjects, ...new Set(papers.map((paper) => paper.subject?.trim()).filter(Boolean).sort(byName))], [papers]);
  const activeSchool = schools.includes(school) ? school : allSchools;
  const activeSubject = subjects.includes(subject) ? subject : allSubjects;
  const activeFilterCount = Number(activeSchool !== allSchools) + Number(activeSubject !== allSubjects) + Number(sort !== 'default');
  const hasFilters = !!query.trim() || source !== 'all' || activeFilterCount > 0;

  function resetDetails() {
    setSchool(allSchools);
    setSubject(allSubjects);
    setSort('default');
  }

  function resetFilters() {
    setQuery('');
    setSource('all');
    resetDetails();
  }

  const visiblePapers = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const matches = papers.filter((paper) => {
      const paperSchool = getPaperSchool(paper);
      if (activeSchool !== allSchools && activeSchool !== paperSchool) return false;
      if (activeSubject !== allSubjects && activeSubject !== paper.subject?.trim()) return false;
      if (source !== 'all' && (source === 'sample') !== !!paper.isSample) return false;
      return !keyword || [paper.title, paper.subject, paperSchool, paper.grade].some((value) => value?.toLowerCase().includes(keyword));
    });

    if (sort === 'questions') return matches.sort((a, b) => (b.questionCount ?? 0) - (a.questionCount ?? 0));
    if (sort === 'progress') {
      const recentRanks = new Map(recentOrder.map((id, index) => [id, index]));
      const rank = (paper: PaperSummary) => recentRanks.get(paper.id) ?? recentOrder.length;
      const date = (paper: PaperSummary) => Date.parse(paper.viewedAt ?? '') || 0;
      const hasProgress = (paper: PaperSummary) => Number((progressMap[paper.id]?.answered ?? 0) > 0);
      return matches.sort((a, b) => hasProgress(b) - hasProgress(a) || rank(a) - rank(b) || date(b) - date(a));
    }
    return matches;
  }, [activeSchool, activeSubject, papers, progressMap, query, recentOrder, sort, source]);

  const studyingCount = visiblePapers.filter(({ id, questionCount }) => {
    const answered = progressMap[id]?.answered ?? 0;
    return answered > 0 && (questionCount <= 0 || answered < questionCount);
  }).length;
  const initialLoading = refreshing && papers.length === 0;

  return (
    <View className="flex-1">
      <WhiteGridBackground />
      <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1 }}>
        <FlatList
          data={visiblePapers}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <PaperCard
              paper={item}
              progress={progressMap[item.id]}
              showSource={source === 'all'}
              onPress={() => router.push({ pathname: '/paper/[slug]', params: { slug: item.id } })}
            />
          )}
          contentContainerStyle={{ width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1, gap: 8, paddingHorizontal: 16, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing && !initialLoading} onRefresh={refresh} colors={[colors.blueAccent]} tintColor={colors.blueAccent} />}
          ListHeaderComponent={(
            <View className="gap-2 pt-2 pb-1">
              <View className="flex-row items-center justify-between gap-2">
                <Text accessibilityRole="header" className="text-[21px] leading-7 font-extrabold tracking-tight">试卷库</Text>
                {!initialLoading && (
                  <View className="flex-row items-center gap-1.5">
                    <Badge variant="secondary" className="rounded-full"><Text>{visiblePapers.length} 份</Text></Badge>
                    <Badge variant="blue" className="rounded-full"><Text>{studyingCount} 在练</Text></Badge>
                  </View>
                )}
              </View>
              <View className="flex-row items-center gap-2">
                <View className="relative min-w-0 flex-1 justify-center">
                  <Input
                    accessibilityLabel="搜索试卷"
                    placeholder="搜索试卷"
                    value={query}
                    onChangeText={setQuery}
                    returnKeyType="search"
                    className={query ? 'min-h-10 pr-11 pl-10' : 'min-h-10 pl-10'}
                  />
                  <View pointerEvents="none" className="absolute left-3">
                    <Search color={colors.textSecondary} size={17} />
                  </View>
                  {!!query && (
                    <Button variant="ghost" size="icon" className="absolute top-0 right-0" accessibilityLabel="清空搜索" onPress={() => setQuery('')}>
                      <X color={colors.textSecondary} size={16} />
                    </Button>
                  )}
                </View>
                <Button
                  variant={filterOpen || activeFilterCount > 0 ? 'secondary' : 'outline'}
                  className="min-h-10 gap-1.5 px-3 py-1"
                  accessibilityLabel={activeFilterCount ? `筛选，已启用 ${activeFilterCount} 项` : '筛选'}
                  aria-expanded={filterOpen}
                  onPress={() => {
                    Keyboard.dismiss();
                    setFilterOpen(true);
                  }}>
                  <SlidersHorizontal color={filterOpen || activeFilterCount > 0 ? colors.blueAccent : colors.textSecondary} size={16} />
                  <Text className="text-sm" numberOfLines={1}>筛选</Text>
                  {activeFilterCount > 0 && (
                    <View className="min-w-[18px] items-center justify-center rounded-full bg-blue-surface px-1">
                      <Text className="text-[11px] leading-[18px] text-blue-text">{activeFilterCount}</Text>
                    </View>
                  )}
                </Button>
              </View>
              <View accessibilityRole="tablist" className="flex-row gap-0.5 rounded-xl border border-border bg-surface-subtle p-0.5">
                {sourceOptions.map(({ key, label }) => (
                  <Button
                    key={key}
                    accessibilityRole="tab"
                    aria-selected={source === key}
                    size="xs"
                    variant={source === key ? 'secondary' : 'ghost'}
                    className="min-h-8 flex-1 px-1 py-0.5"
                    onPress={() => setSource(key)}>
                    <Text className="text-[13px]" numberOfLines={1}>{label}</Text>
                  </Button>
                ))}
              </View>
              {failed && visiblePapers.length > 0 && (
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text accessibilityRole="alert" className="text-sm text-red-text">试卷加载失败</Text>
                  <Button variant="outline" size="sm" onPress={refresh}><Text>重新加载</Text></Button>
                </View>
              )}
            </View>
          )}
          ListEmptyComponent={initialLoading ? <LibrarySkeleton showSource={source === 'all'} /> : (
            <Card className="items-center p-3.5">
              <EmptyLibraryArt size={112} />
              <Text accessibilityRole={failed ? 'alert' : undefined} className={failed ? 'text-center font-semibold text-red-text' : 'text-center font-semibold'}>
                {failed ? '试卷加载失败' : hasFilters ? '没有符合条件的试卷' : '试卷库暂无试卷'}
              </Text>
              <Button size="sm" onPress={failed ? refresh : hasFilters ? resetFilters : () => router.navigate('/')}>
                <Text>{failed ? '重新加载' : hasFilters ? '重置筛选' : '去工作台导入'}</Text>
              </Button>
            </Card>
          )}
        />
        <DragSheet visible={filterOpen} title="筛选试卷" height={368} onClose={closeFilters}>
          <View className="flex-1 px-4">
            <ScrollView
              className="flex-1"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 12, paddingTop: 4, paddingBottom: 10 }}>
              <FilterRow label="学校" options={schools.map((key) => ({ key, label: key }))} value={activeSchool} onChange={setSchool} />
              <FilterRow label="学科" options={subjects.map((key) => ({ key, label: key }))} value={activeSubject} onChange={setSubject} />
              <FilterRow label="排序" options={sortOptions} value={sort} onChange={setSort} />
            </ScrollView>
            <View className="flex-row gap-2 border-t border-border pt-3 pb-2.5">
              <Button variant="outline" size="xs" disabled={!activeFilterCount} onPress={resetDetails}>
                <Text>重置</Text>
              </Button>
              <Button size="xs" className="flex-1" onPress={closeFilters}>
                <Text>查看 {visiblePapers.length} 份试卷</Text>
              </Button>
            </View>
          </View>
        </DragSheet>
      </SafeAreaView>
    </View>
  );
}
