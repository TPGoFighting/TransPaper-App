import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, Ellipsis, Plus } from 'lucide-react-native';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, Easing, Extrapolation, interpolate, scrollTo, useAnimatedRef, useAnimatedScrollHandler,
  useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { scheduleOnUI } from 'react-native-worklets';

import { fetchPapers, type PaperSummary } from '@/api/tpaper';
import { PaperCard } from '@/components/PaperCard';
import { UploadWorkbench, type WorkMode } from '@/components/UploadWorkbench';
import { DragSheet } from '@/components/motion/DragSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { ProgressLine } from '@/components/motion/ProgressLine';
import { Button } from '@/components/ui/Button';
import { DirectoryRow } from '@/components/ui/DirectoryRow';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/context/AuthProvider';
import { loadLastStudiedPaper, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/tokens';

const featured: (Pick<PaperSummary, 'id' | 'title' | 'subject'> & Partial<PaperSummary>)[] = [
  { id: 'calculus-midterm', title: '微积分', subject: '微积分' },
  { id: 'njupt-physics-exam', title: '大学物理', subject: '大学物理' },
  { id: 'os-exam-b', title: '操作系统', subject: '操作系统' },
  { id: 'physics-mechanics', title: '高考物理', subject: '力学' },
];
const boy = require('@/assets/brand3d/b01-boy-writing.jpg');
const openLibrary = () => router.navigate('/library');
const openPaper = (id: string) => router.push({ pathname: '/paper/[slug]', params: { slug: id } });
const startPaper = (id: string) => router.push({ pathname: '/paper/[slug]', params: { slug: id, start: '1' } });

function SectionHeader({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row items-center justify-between gap-2">
      <Text accessibilityRole="header" className="shrink text-lg font-semibold">{title}</Text>
      <Button variant="ghost" size="sm" onPress={openLibrary}>
        <Text className="text-xs text-text-secondary">查看全部</Text><ChevronRight size={14} color={colors.textMuted} />
      </Button>
    </View>
  );
}

export default function WorkbenchScreen() {
  const { colors } = useTheme();
  const { session, profile } = useAuth();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const fade = useId();
  const reduced = useReducedMotion();
  const scrollRef = useAnimatedRef<ScrollView>();
  const scrollY = useSharedValue(0);
  const pullY = useSharedValue(0);
  const pulling = useSharedValue(false);
  const breath = useSharedValue(0);
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAction = useRef<(() => void) | null>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const finishMenu = useCallback(() => {
    const action = menuAction.current;
    menuAction.current = null;
    action?.();
  }, []);
  const selectMenu = (action: () => void) => {
    if (menuAction.current) return;
    menuAction.current = action;
    closeMenu();
  };
  const onScroll = useAnimatedScrollHandler((event) => { scrollY.set(event.contentOffset.y); });
  const pullGesture = useMemo(() => {
    const scroll = Gesture.Native();
    const pull = Gesture.Pan().enabled(!reduced).activeOffsetY(8).failOffsetY(-8).failOffsetX([-16, 16])
      .onBegin(() => {
        pulling.set(scrollY.get() <= 0);
      })
      .onUpdate(({ translationY }) => {
        if (pulling.get()) pullY.set(Math.max(-80, -translationY * 0.65));
      })
      .onFinalize(() => {
        if (pulling.get()) pullY.set(withSpring(0, { duration: 280, dampingRatio: 0.88 }));
        pulling.set(false);
      });
    return Gesture.Simultaneous(scroll, pull);
  }, [pullY, pulling, reduced, scrollY]);

  useFocusEffect(useCallback(() => {
    if (reduced) return;
    breath.set(2);
    breath.set(withRepeat(withTiming(-2, { duration: 2300, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(breath);
  }, [breath, reduced]));

  const heroMotion = useAnimatedStyle(() => {
    if (reduced) return { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] };
    const offset = scrollY.get();
    const y = offset <= 0 ? Math.min(offset, pullY.get()) : offset;
    const stillness = interpolate(Math.abs(y), [0, 24], [1, 0], Extrapolation.CLAMP);
    return {
      opacity: interpolate(y, [0, 240], [1, 0.9], Extrapolation.CLAMP),
      transform: [
        { translateY: interpolate(y, [0, 240], [0, -18], Extrapolation.CLAMP) + breath.get() * stillness },
        { scale: interpolate(y, [-80, 0], [1.08, 1], Extrapolation.CLAMP) },
      ],
    };
  });
  const [now, setNow] = useState(() => new Date());
  const [workMode, setWorkMode] = useState<WorkMode>('transcribe');
  const [papers, setPapers] = useState<PaperSummary[] | null>(null);
  const [recent, setRecent] = useState<PaperSummary[]>([]);
  const [lastStudied, setLastStudied] = useState<PaperSummary | null>(null);
  const [progressMap, setProgressMap] = useState<Awaited<ReturnType<typeof loadPaperProgressSummary>> | null>(null);
  const latestRequest = useRef(0);
  const catalogRequest = useRef(0);

  const refreshCatalog = useCallback(() => {
    const request = ++catalogRequest.current;
    void fetchPapers().then((list) => {
      if (request === catalogRequest.current) setPapers(list);
    }).catch(() => {});
  }, []);

  const refreshRecent = useCallback(() => {
    const request = ++latestRequest.current;
    void Promise.all([loadRecentPapers(), loadLastStudiedPaper()]).then(([list, studied]) => {
      if (request !== latestRequest.current) return;
      setRecent(list);
      setLastStudied(studied);
    }).catch(() => {});
  }, []);

  useFocusEffect(useCallback(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 60_000);
    refreshCatalog();
    refreshRecent();
    return () => {
      clearInterval(timer);
      latestRequest.current += 1;
      catalogRequest.current += 1;
    };
  }, [refreshCatalog, refreshRecent]));

  const knownPapers = useMemo(() => new Map([
    ...recent, ...(lastStudied ? [lastStudied] : []), ...(papers ?? []),
  ].map((paper) => [paper.id, paper])), [lastStudied, papers, recent]);
  const progressIds = useMemo(() => [...knownPapers.keys()], [knownPapers]);
  useFocusEffect(useCallback(() => {
    let active = true;
    void loadPaperProgressSummary(progressIds, { includeExamDates: true }).then((progress) => {
      if (active) setProgressMap(progress);
    }).catch(() => {});
    return () => { active = false; };
  }, [progressIds]));

  const onPaperReady = useCallback(() => {
    refreshRecent();
    refreshCatalog();
  }, [refreshCatalog, refreshRecent]);

  const revealWorkbench = useCallback(() => {
    scheduleOnUI(() => {
      'worklet';
      scrollTo(scrollRef, 0, 0, !reduced);
    });
  }, [reduced, scrollRef]);

  const openWorkshop = () => {
    void Haptics.selectionAsync().catch(() => {});
    setWorkshopOpen(true);
  };
  const latest = lastStudied ?? recent.find(({ id }) => (progressMap?.[id]?.answered ?? 0) > 0);
  const generated = recent.filter(({ isSample }) => !isSample);
  const paperStats = papers ?? [...knownPapers.values()];
  const samples = paperStats.filter(({ isSample }) => isSample).length;
  const mocks = paperStats.filter(({ generationKind }) => generationKind === 'mock-material' || generationKind === 'mock-paper').length;
  const heroPaper = latest
    ? knownPapers.get(latest.id) ?? latest
    : paperStats.find((paper) => paper.isSample && /web/i.test(paper.subject || paper.title))
      ?? knownPapers.get(featured[0].id) ?? paperStats.find((paper) => paper.isSample) ?? featured[0];
  const heroTotal = Math.max(0, heroPaper.questionCount ?? 0);
  const heroAnswered = progressMap?.[heroPaper.id]?.answered ?? 0;
  const isContinuing = !!latest || heroAnswered > 0;
  const progress = Object.values(progressMap ?? {});
  const answered = progress.reduce((sum, item) => sum + item.answered, 0);
  const wrong = progress.reduce((sum, item) => sum + item.wrong, 0);
  const reviewPaper = [latest, ...knownPapers.values()].find((paper) => paper && (progressMap?.[paper.id]?.wrong ?? 0) > 0);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  const examsThisWeek = progress.filter(({ lastExamAt }) => lastExamAt && lastExamAt >= weekStart.getTime()).length;
  const name = session?.user ? profile?.name?.trim() || session.user.name : '';
  const hour = now.getHours();
  const greeting = hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';

  const main = (
    <Animated.ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16}
      alwaysBounceVertical showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.content, { paddingBottom: 90 + insets.bottom }]}
      keyboardShouldPersistTaps="handled">
      <View style={[styles.firstView, { minHeight: Math.max(0, height - insets.top - 12) }]}>
        <View className="min-h-11 flex-row items-center gap-2.5">
          <Text accessibilityRole="header" style={typography.display} className="min-w-0 flex-1" numberOfLines={2}>
            {greeting}{name ? '，' + name : ''}
          </Text>
          <PressableScale accessibilityLabel="导入资料或生成模拟卷" accessibilityState={{ expanded: workshopOpen }}
            style={[styles.utility, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]} hitSlop={4} onPress={openWorkshop}>
            <Plus size={18} color={colors.ink} />
          </PressableScale>
          <PressableScale accessibilityLabel="工作台更多操作" accessibilityState={{ expanded: menuOpen }}
            style={[styles.utility, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]} hitSlop={4} onPress={() => setMenuOpen(true)}>
            <Ellipsis size={17} color={colors.ink} />
          </PressableScale>
        </View>

        <View className="overflow-hidden rounded-[26px] bg-surface-subtle" style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: colors.heroGlassBorder }}>
          <View pointerEvents="none" aria-hidden style={styles.heroArt}>
            <Animated.View style={[styles.heroImage, heroMotion]}>
              <Image source={boy} style={StyleSheet.absoluteFill} contentFit="cover"
                contentPosition={{ left: '50%', top: '18%' }} />
            </Animated.View>
            <Svg width="100%" height={76} style={styles.heroFade} accessible={false}>
              <Defs>
                <LinearGradient id={fade} x1="0%" y1="0%" x2="0%" y2="100%">
                  <Stop offset="0%" stopColor={colors.surfaceSubtle} stopOpacity={0} />
                  <Stop offset="45%" stopColor={colors.surfaceSubtle} stopOpacity={0.42} />
                  <Stop offset="85%" stopColor={colors.surfaceSubtle} stopOpacity={0.92} />
                  <Stop offset="100%" stopColor={colors.surfaceSubtle} stopOpacity={1} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={'url(#' + fade + ')'} />
            </Svg>
          </View>

          <UploadWorkbench workMode={workMode} onWorkModeChange={setWorkMode}
            onPaperReady={onPaperReady} scrollRef={scrollRef} onReveal={revealWorkbench}
            workshopOpen={workshopOpen} onWorkshopOpenChange={setWorkshopOpen}>
            <View className="gap-3">
              <Text style={typography.eyebrow} className="text-blue-text">{isContinuing ? '正在作答' : '推荐练习'}</Text>
              <Text accessibilityRole="header" style={typography.cardTitle} numberOfLines={2}>{heroPaper.title}</Text>
              {heroTotal > 0 && (
                <View className="gap-2 pt-1">
                  <ProgressLine value={heroAnswered} total={heroTotal} height={3} />
                  <Text className="text-xs text-text-secondary tabular-nums">{Math.min(heroAnswered, heroTotal)} / {heroTotal} 题</Text>
                </View>
              )}
              <Button className="mt-2 min-h-12 rounded-full" onPress={() => startPaper(heroPaper.id)}>
                <Text>{isContinuing ? '继续作答' : '开始作答'}</Text>
              </Button>
            </View>
          </UploadWorkbench>
        </View>

        <Button variant="outline" className="min-h-12 rounded-full bg-surface"
          style={[styles.importButton, { borderColor: colors.glassBorder, shadowColor: colors.scrim }]} onPress={openWorkshop}>
          <Plus size={16} color={colors.textSecondary} />
          <Text className="text-sm text-text-secondary">导入资料或生成模拟卷</Text>
        </Button>
      </View>

      {reviewPaper && wrong > 0 && <DirectoryRow label="错题回顾" detail={`${wrong} 题`}
        onPress={() => router.push({ pathname: '/paper/[slug]', params: { slug: reviewPaper.id, review: '1' } })} />}

      <View>
        <SectionHeader title="精选样例" />
        {featured.map((sample) => (
          <PaperCard key={sample.id} paper={knownPapers.get(sample.id) ?? { ...sample, isSample: true }}
            progress={progressMap?.[sample.id]} onPress={openPaper} />
        ))}
      </View>

      {generated.length > 0 && (
        <View>
          <SectionHeader title="最近生成" />
          {generated.map((paper) => <PaperCard key={paper.id} paper={paper} progress={progressMap?.[paper.id]}
            showSource={false} onPress={openPaper} />)}
        </View>
      )}
    </Animated.ScrollView>
  );
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.screen, { backgroundColor: colors.canvas }]}>
      {Platform.OS === 'android' && !reduced ? <GestureDetector gesture={pullGesture}>{main}</GestureDetector> : main}
      <DragSheet visible={menuOpen} title="工作台" height={352} onClose={closeMenu} onDismiss={finishMenu}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.menuContent}>
          <Text className="pt-3 text-sm text-text-secondary tabular-nums">
            已练 {answered} 题 · {paperStats.length} 份试卷 · {wrong} 道错题
          </Text>
          <Text className="text-xs text-text-secondary tabular-nums">{mocks} 份模拟 · {samples} 份样例</Text>
          {examsThisWeek > 0 && <Text className="pb-2 text-xs text-text-secondary">本周完成 {examsThisWeek} 份考试</Text>}
          <DirectoryRow label="浏览记录" onPress={() => selectMenu(() => router.push('/history'))} />
          <DirectoryRow label="全部试卷" onPress={() => selectMenu(openLibrary)} />
          <DirectoryRow label="应用设置" onPress={() => selectMenu(() => router.push('/settings'))} />
        </ScrollView>
      </DragSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 18, paddingHorizontal: 24, paddingTop: 12 },
  menuContent: { gap: 5, paddingHorizontal: 24, paddingBottom: 12 },
  firstView: { gap: 18, paddingBottom: 44 },
  utility: { width: 36, height: 36, minWidth: 36, minHeight: 36, borderRadius: 18, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  heroArt: { height: 212, overflow: 'hidden' },
  heroImage: { position: 'absolute', left: 0, right: 0, top: 0, bottom: -21 },
  heroFade: { position: 'absolute', left: 0, bottom: 0 },
  importButton: Platform.OS === 'android' ? {} : { shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
});
