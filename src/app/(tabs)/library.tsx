import { router, useFocusEffect } from 'expo-router';
import { BookOpen, GraduationCap, LibraryBig, RotateCcw, School, Search, Sparkles, X } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fetchPapers, type PaperSummary } from '@/api/tpaper';
import { MascotView } from '@/components/MascotView';
import { getPaperSchool, PaperCard } from '@/components/PaperCard';
import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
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
  { key: 'default', label: '默认排序' },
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

function LibrarySkeleton() {
  const reduced = useReducedMotion();
  return (
    <Animated.View accessible accessibilityLabel="正在加载试卷" style={[{ gap: 10 }, !reduced && skeletonPulse]}>
      {[0, 1, 2].map((row) => (
        <Card key={row} className="gap-3 px-4">
          <View className="flex-row justify-between gap-2">
            <Skeleton className="h-6 w-24 rounded-full bg-blue-soft" />
            <Skeleton className="h-6 w-16 rounded-full" />
          </View>
          <Skeleton className="h-4 w-5/6 rounded" />
          <Skeleton className="h-4 w-3/5 rounded" />
          <View className="flex-row justify-between gap-2">
            <Skeleton className="h-3 w-32 rounded" />
            <Skeleton className="h-5 w-12 rounded-full bg-blue-soft" />
          </View>
          <Skeleton className="h-1 rounded-full bg-blue-soft" />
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
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 6 }}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}>
      {options.map(({ key, label: optionLabel }) => {
        const selected = key === value;
        return (
          <Button
            key={key}
            variant={selected ? 'secondary' : 'outline'}
            size="sm"
            className="rounded-full"
            accessibilityRole="radio"
            aria-checked={selected}
            onPress={() => onChange(key)}>
            <Text className="text-[13px]">{optionLabel}</Text>
          </Button>
        );
      })}
    </ScrollView>
  );
}

export default function LibraryScreen() {
  const { colors } = useTheme();
  const { profile } = useAuth();
  const profileSchool = profile?.school?.trim();
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [progressMap, setProgressMap] = useState<Awaited<ReturnType<typeof loadPaperProgressSummary>>>({});
  const [recentOrder, setRecentOrder] = useState<string[]>([]);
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
  const hasFilters = !!query || source !== 'all' || school !== allSchools || subject !== allSubjects || sort !== 'default';

  function resetFilters() {
    setQuery('');
    setSource('all');
    setSchool(allSchools);
    setSubject(allSubjects);
    setSort('default');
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

  const overview = [
    { label: '全部试卷', value: papers.length, Icon: LibraryBig },
    {
      label: '在练试卷',
      value: papers.filter(({ id, questionCount }) => {
        const answered = progressMap[id]?.answered ?? 0;
        return answered > 0 && (questionCount <= 0 || answered < questionCount);
      }).length,
      Icon: BookOpen,
    },
    { label: '精选样例', value: papers.filter(({ isSample }) => isSample).length, Icon: Sparkles },
  ];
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
              onPress={() => router.push({ pathname: '/paper/[slug]', params: { slug: item.id } })}
            />
          )}
          contentContainerStyle={{ width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1, gap: 10, paddingHorizontal: 20, paddingBottom: 20 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing && !initialLoading} onRefresh={refresh} colors={[colors.blueAccent]} tintColor={colors.blueAccent} />}
          ListHeaderComponent={(
            <View className="gap-3 pt-4 pb-2">
              <Text accessibilityRole="header" className="text-[29px] font-extrabold tracking-tight">试卷库</Text>
              <Card className="flex-row gap-0 px-1 py-3">
                {overview.map(({ label, value, Icon }, index) => (
                  <View key={label} className={index > 0 ? 'min-w-0 flex-1 gap-1 border-l border-border px-2.5' : 'min-w-0 flex-1 gap-1 px-2.5'}>
                    <Icon color={colors.blueAccent} size={16} />
                    {initialLoading ? <Skeleton className="h-7 w-10" /> : (
                      <Text className="text-xl font-bold" style={{ fontVariant: ['tabular-nums'] }}>{value}</Text>
                    )}
                    <Text className="text-xs text-text-secondary">{label}</Text>
                  </View>
                ))}
              </Card>
              <View className="relative justify-center">
                <Input
                  accessibilityLabel="搜索试卷"
                  placeholder="搜索标题、学科、学校或年级"
                  value={query}
                  onChangeText={setQuery}
                  returnKeyType="search"
                  className={query ? 'rounded-2xl pr-12 pl-10 text-sm' : 'rounded-2xl pl-10 text-sm'}
                />
                <View pointerEvents="none" className="absolute left-3">
                  <Search color={colors.textSecondary} size={18} />
                </View>
                {!!query && (
                  <Button variant="ghost" size="icon" className="absolute top-0 right-0" accessibilityLabel="清空搜索" onPress={() => setQuery('')}>
                    <X color={colors.textSecondary} size={17} />
                  </Button>
                )}
              </View>
              <SegmentedControl options={sourceOptions} value={source} onChange={setSource} />
              <View className="gap-1">
                <View className="flex-row items-center gap-2">
                  <School color={colors.textSecondary} size={16} />
                  <View className="min-w-0 flex-1">
                    <FilterRow label="学校筛选" options={schools.map((key) => ({ key, label: key }))} value={activeSchool} onChange={setSchool} />
                  </View>
                </View>
                <View className="flex-row items-center gap-2">
                  <GraduationCap color={colors.textSecondary} size={16} />
                  <View className="min-w-0 flex-1">
                    <FilterRow label="学科筛选" options={subjects.map((key) => ({ key, label: key }))} value={activeSubject} onChange={setSubject} />
                  </View>
                </View>
              </View>
              <View className="gap-1">
                <FilterRow label="试卷排序" options={sortOptions} value={sort} onChange={setSort} />
                <View className="flex-row items-center justify-between gap-2">
                  {!initialLoading && !failed && <Text className="text-xs text-text-secondary">{visiblePapers.length} 份试卷</Text>}
                  {hasFilters && (
                    <Button variant="ghost" size="sm" className="ml-auto" onPress={resetFilters}>
                      <RotateCcw color={colors.blueAccent} size={14} />
                      <Text className="text-xs text-blue-accent">重置筛选</Text>
                    </Button>
                  )}
                </View>
              </View>
              {failed && visiblePapers.length > 0 && (
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text accessibilityRole="alert" className="text-sm text-red">试卷加载失败</Text>
                  <Button variant="outline" size="sm" onPress={refresh}><Text>重新加载</Text></Button>
                </View>
              )}
            </View>
          )}
          ListEmptyComponent={initialLoading ? <LibrarySkeleton /> : (
            <Card className="items-center gap-3 px-4 py-6">
              <MascotView pose="think" size={64} />
              <Text accessibilityRole={failed ? 'alert' : undefined} className={failed ? 'text-center font-semibold text-red' : 'text-center font-semibold'}>
                {failed ? '试卷加载失败' : hasFilters ? '没有符合条件的试卷' : '试卷库暂无试卷'}
              </Text>
              <Button size="sm" onPress={failed ? refresh : hasFilters ? resetFilters : () => router.navigate('/')}>
                <Text>{failed ? '重新加载' : hasFilters ? '重置筛选' : '去工作台导入'}</Text>
              </Button>
            </Card>
          )}
        />
      </SafeAreaView>
    </View>
  );
}
