import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useFocusEffect, type Href } from 'expo-router';
import { X } from 'lucide-react-native';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, Easing, Extrapolation, interpolate, scrollTo, useAnimatedRef, useAnimatedScrollHandler,
  useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { scheduleOnUI } from 'react-native-worklets';

import { fetchPapers, getCachedPapersSync, prefetchPaperDetail, type PaperSummary } from '@/api/tpaper';
import { PaperCard } from '@/components/PaperCard';
import { UploadWorkbench, type WorkMode } from '@/components/UploadWorkbench';
import { DragSheet } from '@/components/motion/DragSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { ProgressLine } from '@/components/motion/ProgressLine';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { countDueReviewPapers, detectWeakTypeStreaks, type WeakTypeStreak } from '@/lib/exam-report';
import { computeHeroMetrics } from '@/lib/paper-view';
import { subscribeProgressSync } from '@/lib/progress-sync';
import { listStoredExamRecords, loadLastStudiedPaper, loadPaperProgressSummary, loadRecentPapers } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/tokens';

const featured: (Pick<PaperSummary, 'id' | 'title' | 'subject'> & Partial<PaperSummary>)[] = [
  { id: 'calculus-midterm', title: '微积分', subject: '微积分' },
  { id: 'njupt-physics-exam', title: '大学物理', subject: '大学物理' },
  { id: 'os-exam-b', title: '操作系统', subject: '操作系统' },
  { id: 'physics-mechanics', title: '高考物理', subject: '力学' },
];
const boy = require('@/assets/brand3d/b01-boy-writing.jpg');
const boyDark = require('@/assets/brand3d/b05-boy-dark.jpg');
const orb = require('@/assets/brand3d/b02-orb.jpg');
const prism = require('@/assets/brand3d/b03-prism.jpg');
const prismDark = require('@/assets/brand3d/b03-prism-dark.jpg');

const openPaper = (id: string) => router.push({ pathname: '/paper/[slug]', params: { slug: id } });
const startPaper = (id: string) => router.push({ pathname: '/paper/[slug]', params: { slug: id, start: '1' } });
const brandFamily = Platform.select({ ios: 'Georgia', android: 'serif', web: 'Georgia, "Times New Roman", serif' });

type ProgressMap = Awaited<ReturnType<typeof loadPaperProgressSummary>>;

function sameProgressMap(a: ProgressMap | null, b: ProgressMap): boolean {
  if (!a) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

export default function WorkbenchScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const fade = useId();
  const tabletGlow = useId();
  const headphoneGlow = useId();
  const stageBottomFade = useId();
  const edgeLeftFade = useId();
  const edgeRightFade = useId();
  const reduced = useReducedMotion();
  const scrollRef = useAnimatedRef<ScrollView>();
  const scrollY = useSharedValue(0);
  const pullY = useSharedValue(0);
  const pulling = useSharedValue(false);
  const breath = useSharedValue(0);
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [quickPapersOpen, setQuickPapersOpen] = useState(false);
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
    breath.set(withRepeat(withTiming(-2, { duration: 2400, easing: Easing.inOut(Easing.sin) }), -1, true));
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
        { translateY: interpolate(y, [0, 240], [0, -14], Extrapolation.CLAMP) + breath.get() * stillness },
        { scale: interpolate(y, [-80, 0], [1.06, 1], Extrapolation.CLAMP) },
      ],
    };
  });

  const [workMode, setWorkMode] = useState<WorkMode>('transcribe');
  const [papers, setPapers] = useState<PaperSummary[] | null>(() => getCachedPapersSync());
  const [recent, setRecent] = useState<PaperSummary[]>([]);
  const [lastStudied, setLastStudied] = useState<PaperSummary | null>(null);
  const [progressMap, setProgressMap] = useState<ProgressMap | null>(null);
  const [topStreak, setTopStreak] = useState<WeakTypeStreak | null>(null);
  const [streakDismissed, setStreakDismissed] = useState(false);
  const latestRequest = useRef(0);
  const catalogRequest = useRef(0);

  const refreshCatalog = useCallback((forceRefresh = false) => {
    const request = ++catalogRequest.current;
    void fetchPapers({ forceRefresh }).then((list) => {
      if (request === catalogRequest.current) setPapers((prev) => (prev === list ? prev : list));
    }).catch(() => {});
  }, []);

  const refreshRecent = useCallback(() => {
    const request = ++latestRequest.current;
    void Promise.all([loadRecentPapers(), loadLastStudiedPaper()]).then(([list, studied]) => {
      if (request !== latestRequest.current) return;
      setRecent((prev) => (prev === list ? prev : list));
      setLastStudied((prev) => (prev === studied ? prev : studied));
    }).catch(() => {});
  }, []);

  useFocusEffect(useCallback(() => {
    refreshCatalog();
    refreshRecent();
    return () => {
      latestRequest.current += 1;
      catalogRequest.current += 1;
    };
  }, [refreshCatalog, refreshRecent]));

  const knownPapers = useMemo(() => new Map([
    ...recent, ...(lastStudied ? [lastStudied] : []), ...(papers ?? []),
  ].map((paper) => [paper.id, paper])), [lastStudied, papers, recent]);
  const progressIds = useMemo(() => [...knownPapers.keys()], [knownPapers]);
  const refreshProgress = useCallback(() => {
    return Promise.all([
      loadPaperProgressSummary(progressIds, { includeExamDates: true }),
      listStoredExamRecords(),
    ]).then(([progress, records]) => {
      setProgressMap((prev) => (sameProgressMap(prev, progress) ? prev : progress));
      const streaks = detectWeakTypeStreaks(records.flatMap((item) => item.record.history));
      const nextTop = streaks[0] ?? null;
      setTopStreak((prev) => (
        prev?.type === nextTop?.type && prev?.streak === nextTop?.streak && prev?.avgRate === nextTop?.avgRate
          ? prev
          : nextTop
      ));
    }).catch(() => {});
  }, [progressIds]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.all([
      loadPaperProgressSummary(progressIds, { includeExamDates: true }),
      listStoredExamRecords(),
    ]).then(([progress, records]) => {
      if (!active) return;
      setProgressMap((prev) => (sameProgressMap(prev, progress) ? prev : progress));
      const streaks = detectWeakTypeStreaks(records.flatMap((item) => item.record.history));
      const nextTop = streaks[0] ?? null;
      setTopStreak((prev) => (
        prev?.type === nextTop?.type && prev?.streak === nextTop?.streak && prev?.avgRate === nextTop?.avgRate
          ? prev
          : nextTop
      ));
    }).catch(() => {});
    return () => { active = false; };
  }, [progressIds]));

  useEffect(() => subscribeProgressSync(() => {
    void refreshProgress();
  }), [refreshProgress]);

  const onPaperReady = useCallback(() => {
    refreshRecent();
    refreshCatalog(true);
  }, [refreshCatalog, refreshRecent]);

  const revealWorkbench = useCallback(() => {
    scheduleOnUI(() => {
      'worklet';
      scrollTo(scrollRef, 0, 0, !reduced);
    });
  }, [reduced, scrollRef]);

  const openWorkshop = (mode?: WorkMode) => {
    void Haptics.selectionAsync().catch(() => {});
    if (mode) setWorkMode(mode);
    setWorkshopOpen(true);
  };

  const latest = lastStudied ?? recent.find(({ id }) => (progressMap?.[id]?.answered ?? 0) > 0);
  const generated = recent.filter(({ isSample }) => !isSample);
  const paperStats = papers ?? [...knownPapers.values()];
  const heroPaper = latest
    ? knownPapers.get(latest.id) ?? latest
    : paperStats.find((paper) => paper.isSample && /web/i.test(paper.subject || paper.title))
      ?? knownPapers.get(featured[0].id) ?? paperStats.find((paper) => paper.isSample) ?? featured[0];
  const {
    total: heroTotal,
    answered: heroAnswered,
    percent: heroPercent,
    isContinuing,
    line1: heroLine1,
    line2: heroLine2,
    hangingIndent,
  } = computeHeroMetrics(heroPaper, progressMap?.[heroPaper.id]);
  const progress = Object.values(progressMap ?? {});
  const wrong = progress.reduce((sum, item) => sum + item.wrong, 0);
  const dueReviewCount = countDueReviewPapers(
    progress.map((item) => ({ wrongCount: item.wrong, reviewDueAt: item.reviewDueAt })),
  );
  const wrongPapers = [...knownPapers.values()].filter((paper) => (progressMap?.[paper.id]?.wrong ?? 0) > 0);
  const reviewPaper = [latest, ...wrongPapers].find((paper) => paper && (progressMap?.[paper.id]?.wrong ?? 0) > 0);
  const heroPaperId = heroPaper.id;
  const reviewPaperId = reviewPaper?.id;
  useEffect(() => {
    if (heroPaperId) prefetchPaperDetail(heroPaperId);
    if (reviewPaperId && reviewPaperId !== heroPaperId) prefetchPaperDetail(reviewPaperId);
  }, [heroPaperId, reviewPaperId]);

  const closeQuickPapers = useCallback(() => setQuickPapersOpen(false), []);
  const onQuickPaperPress = useCallback((id: string) => {
    setQuickPapersOpen(false);
    openPaper(id);
  }, []);
  const dockBottom = Math.max(insets.bottom, 10);
  const studioTone = isDark ? '#000000' : '#E5E8F1';
  const deckBg = isDark ? colors.surface : '#F7F8FB';
  const tileBg = isDark ? colors.surfaceSubtle : '#FFFFFF';

  const main = (
    <Animated.ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16}
      alwaysBounceVertical showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: 74 + dockBottom }]}
      keyboardShouldPersistTaps="handled">
      <View style={styles.firstView}>
        {/* Full-Bleed Upper Stage with Scaled-Back 1B White-Porcelain Boy */}
        <View style={[styles.stage, { minHeight: 336 + insets.top, backgroundColor: studioTone }]}>
          {/* Frameless Editorial Masthead */}
          <View style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
            <Text fixed accessibilityRole="header" allowFontScaling={false} style={[styles.brandWordmark, { color: colors.ink }]}>
              Trans<Text fixed style={[styles.brandWordmarkItalic, { color: colors.ink }]}>Paper</Text>
            </Text>
          </View>

          <View pointerEvents="none" style={[styles.heroSlot, !isDark && styles.heroSlotLight]}>
            <Animated.View style={[styles.heroArtworkBox, heroMotion]}>
              <View style={styles.heroArtworkInner}>
                <Image source={isDark ? boyDark : boy} cachePolicy="memory-disk" style={styles.heroArtwork} contentFit="cover"
                  contentPosition={{ left: '50%', top: isDark ? '12%' : '20%' }} />
                {!isDark && (
                  <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
                    <Defs>
                      <RadialGradient id={tabletGlow} cx="37%" cy="76%" rx="26%" ry="22%">
                        <Stop offset="0%" stopColor="#60A5FA" stopOpacity={0.34} />
                        <Stop offset="52%" stopColor="#3B82F6" stopOpacity={0.16} />
                        <Stop offset="100%" stopColor="#2563EB" stopOpacity={0} />
                      </RadialGradient>
                      <RadialGradient id={headphoneGlow} cx="58%" cy="54%" rx="18%" ry="18%">
                        <Stop offset="0%" stopColor="#60A5FA" stopOpacity={0.32} />
                        <Stop offset="55%" stopColor="#3B82F6" stopOpacity={0.14} />
                        <Stop offset="100%" stopColor="#2563EB" stopOpacity={0} />
                      </RadialGradient>
                    </Defs>
                    <Rect width="100%" height="100%" fill={'url(#' + tabletGlow + ')'} />
                    <Rect width="100%" height="100%" fill={'url(#' + headphoneGlow + ')'} />
                  </Svg>
                )}
                {isDark && (
                  <>
                    <Svg width="100%" height={64} style={styles.edgeBottom}>
                      <Defs>
                        <LinearGradient id={stageBottomFade} x1="0%" y1="0%" x2="0%" y2="100%">
                          <Stop offset="0%" stopColor={studioTone} stopOpacity={0} />
                          <Stop offset="68%" stopColor={studioTone} stopOpacity={0.9} />
                          <Stop offset="100%" stopColor={studioTone} stopOpacity={1} />
                        </LinearGradient>
                      </Defs>
                      <Rect width="100%" height="100%" fill={'url(#' + stageBottomFade + ')'} />
                    </Svg>
                    <Svg width={44} height="100%" style={styles.edgeLeft}>
                      <Defs>
                        <LinearGradient id={edgeLeftFade} x1="0%" y1="0%" x2="100%" y2="0%">
                          <Stop offset="0%" stopColor={studioTone} stopOpacity={1} />
                          <Stop offset="100%" stopColor={studioTone} stopOpacity={0} />
                        </LinearGradient>
                      </Defs>
                      <Rect width="100%" height="100%" fill={'url(#' + edgeLeftFade + ')'} />
                    </Svg>
                    <Svg width={44} height="100%" style={styles.edgeRight}>
                      <Defs>
                        <LinearGradient id={edgeRightFade} x1="0%" y1="0%" x2="100%" y2="0%">
                          <Stop offset="0%" stopColor={studioTone} stopOpacity={0} />
                          <Stop offset="100%" stopColor={studioTone} stopOpacity={1} />
                        </LinearGradient>
                      </Defs>
                      <Rect width="100%" height="100%" fill={'url(#' + edgeRightFade + ')'} />
                    </Svg>
                  </>
                )}
              </View>
            </Animated.View>
          </View>

          {/* Multi-stop Bottom Optical Veil merging into Monumental Type & Canvas */}
          <Svg width="100%" height={isDark ? 154 : 68} style={styles.stageVeil}>
            <Defs>
              <LinearGradient id={fade} x1="0%" y1="0%" x2="0%" y2="100%">
                {(isDark
                  ? [
                      { offset: '0%', opacity: 0 },
                      { offset: '42%', opacity: 0.62 },
                      { offset: '76%', opacity: 0.94 },
                      { offset: '100%', opacity: 1 },
                    ]
                  : [
                      { offset: '0%', opacity: 0 },
                      { offset: '55%', opacity: 0.58 },
                      { offset: '100%', opacity: 1 },
                    ]
                ).map((stop) => (
                  <Stop key={stop.offset} offset={stop.offset} stopColor={colors.canvas} stopOpacity={stop.opacity} />
                ))}
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={'url(#' + fade + ')'} />
          </Svg>

          {/* Monumental Split Editorial Typography */}
          <View style={styles.typeOverlay}>
            <View style={styles.titleCol}>
              <Text style={typography.eyebrow} className="text-blue-text">
                {(() => {
                  const subject = heroPaper.subject?.trim();
                  if (subject && subject !== heroLine1.trim() && subject !== heroPaper.title.trim()) return subject;
                  return isContinuing ? '正在作答' : '推荐练习';
                })()}
              </Text>
              <View accessibilityRole="header">
                <Text numberOfLines={heroLine2 ? 1 : 2}
                  style={[styles.giantTitle, { color: colors.ink, marginLeft: hangingIndent }]}>
                  {heroLine1}
                </Text>
                {!!heroLine2 && (
                  <Text numberOfLines={1} style={[styles.giantTitle, { color: colors.ink }]}>
                    {heroLine2}
                  </Text>
                )}
              </View>
            </View>

            {heroTotal > 0 && (
              <View style={styles.metricCol} accessible accessibilityLabel={`已答 ${heroAnswered} 题，共 ${heroTotal} 题`}>
                <View style={styles.metricRow}>
                  <Text style={[styles.giantPercent, { color: colors.ink }]}>{String(heroPercent).padStart(2, '0')}</Text>
                  <Text style={[styles.percentUnit, { color: colors.textSecondary }]}>%</Text>
                </View>
                <Text className="text-[11px] text-text-secondary tabular-nums">已答 {heroAnswered} / {heroTotal} 题</Text>
              </View>
            )}
          </View>
        </View>

        {/* Floating Ceramic Command Deck */}
        <View style={[styles.deck, {
          backgroundColor: deckBg,
          borderColor: colors.glassBorder,
        }]}>
          <UploadWorkbench workMode={workMode} onWorkModeChange={setWorkMode}
            onPaperReady={onPaperReady} scrollRef={scrollRef} onReveal={revealWorkbench}
            workshopOpen={workshopOpen} onWorkshopOpenChange={setWorkshopOpen}>
            <View style={styles.deckControls}>
              {heroTotal > 0 && <ProgressLine value={heroAnswered} total={heroTotal} height={2.5} />}

              <Button className="min-h-[50px] rounded-full" onPress={() => startPaper(heroPaper.id)}>
                <Text>{isContinuing ? '继续作答' : '开始作答'}</Text>
              </Button>

              <View style={styles.tileRow}>
                <PressableScale accessibilityLabel="原卷转录，导入试卷资料" onPress={() => openWorkshop('transcribe')}
                  style={[styles.sculptedTile, { backgroundColor: tileBg, borderColor: colors.glassBorder }]}>
                  <View pointerEvents="none" style={[styles.tileJewel, {
                    borderColor: colors.glassBorder,
                    backgroundColor: isDark ? '#0D1017' : '#EEF2FA',
                  }]}>
                    <Image source={isDark ? prismDark : prism} cachePolicy="memory-disk" style={styles.tileJewelImage} contentFit="cover" />
                    {!isDark && <View style={styles.tileJewelVeil} />}
                  </View>
                  <Text style={styles.tileKicker} className="text-blue-text">原卷转录</Text>
                  <Text style={[styles.tileTitle, { color: colors.ink }]} numberOfLines={1}>导入试卷资料</Text>
                </PressableScale>

                <PressableScale accessibilityLabel="AI 出题，生成同款模拟卷" onPress={() => openWorkshop('mock')}
                  style={[styles.sculptedTile, { backgroundColor: tileBg, borderColor: colors.glassBorder }]}>
                  <View pointerEvents="none" style={[styles.tileJewel, {
                    borderColor: colors.glassBorder,
                    backgroundColor: isDark ? '#111622' : '#EEF2FA',
                  }]}>
                    <Image source={orb} cachePolicy="memory-disk" style={styles.orbZoom} contentFit="cover" />
                    {isDark ? <View style={styles.orbDarkTint} /> : <View style={styles.tileJewelVeil} />}
                  </View>
                  <Text style={styles.tileKicker} className="text-blue-text">AI 出题</Text>
                  <Text style={[styles.tileTitle, { color: colors.ink }]} numberOfLines={1}>生成同款模拟</Text>
                </PressableScale>
              </View>

              {topStreak && !streakDismissed && (
                <View
                  style={[
                    styles.streakPill,
                    { backgroundColor: colors.orangeSoft, borderColor: colors.orangeBorder },
                  ]}>
                  <PressableScale
                    style={styles.streakPillTouch}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      router.push('/mistakes?tab=wrong' as Href);
                    }}>
                    <Text
                      style={{ color: colors.orangeText }}
                      className="text-xs font-semibold tabular-nums"
                      numberOfLines={1}>
                      {`${topStreak.label}连续 ${topStreak.streak} 次 < 60%`}
                    </Text>
                  </PressableScale>
                  <PressableScale
                    accessibilityLabel="忽略薄弱题型提醒"
                    hitSlop={8}
                    onPress={() => setStreakDismissed(true)}
                    style={styles.streakDismiss}>
                    <X size={13} color={colors.orangeText} />
                  </PressableScale>
                </View>
              )}

              <View style={styles.quickAnchors}>
                {reviewPaper && wrong > 0 && (
                  <PressableScale style={styles.anchorButton}
                    onPress={() => {
                      if (wrongPapers.length > 1 || dueReviewCount > 0) {
                        router.push('/mistakes?tab=wrong' as Href);
                      } else {
                        router.push({ pathname: '/paper/[slug]', params: { slug: reviewPaper.id, review: '1' } });
                      }
                    }}>
                    <View style={styles.anchorRow}>
                      <Text className="text-xs font-medium text-text-secondary">
                        错题回顾 <Text className="text-xs font-semibold text-ink tabular-nums">{wrong} 题</Text>
                      </Text>
                      {dueReviewCount > 0 && (
                        <View
                          style={[
                            styles.dueBadge,
                            { backgroundColor: colors.orangeSoft, borderColor: colors.orangeBorder },
                          ]}>
                          <Text style={{ color: colors.orangeText }} className="text-[10.5px] font-semibold tabular-nums">
                            {`到期 ${dueReviewCount}`}
                          </Text>
                        </View>
                      )}
                    </View>
                  </PressableScale>
                )}

                <PressableScale style={[styles.anchorButton, styles.anchorRight]}
                  onPress={() => setQuickPapersOpen(true)}>
                  <Text className="text-xs font-medium text-text-secondary">
                    {generated.length > 0 ? '精选与最近' : `精选样例 ${featured.length} 份`} ›
                  </Text>
                </PressableScale>
              </View>
            </View>
          </UploadWorkbench>
        </View>
      </View>
    </Animated.ScrollView>
  );

  return (
    <SafeAreaView edges={['left', 'right']} style={[styles.screen, { backgroundColor: colors.canvas }]}>
      {Platform.OS === 'android' && !reduced ? <GestureDetector gesture={pullGesture}>{main}</GestureDetector> : main}
      <DragSheet visible={quickPapersOpen} title="快捷试卷" height={460} allowExpand onClose={closeQuickPapers}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
          <Text style={typography.eyebrow} className="text-text-secondary">精选样例</Text>
          {featured.map((sample) => (
            <PaperCard key={sample.id} paper={knownPapers.get(sample.id) ?? { ...sample, isSample: true }}
              progress={progressMap?.[sample.id]}
              onPress={onQuickPaperPress} />
          ))}
          {generated.length > 0 && (
            <>
              <Text style={typography.eyebrow} className="pt-3 text-text-secondary">最近生成</Text>
              {generated.map((paper) => (
                <PaperCard key={paper.id} paper={paper} progress={progressMap?.[paper.id]} showSource={false}
                  onPress={onQuickPaperPress} />
              ))}
            </>
          )}
        </ScrollView>
      </DragSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrollContent: { width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1 },
  firstView: { flex: 1, flexDirection: 'column', justifyContent: 'space-between' },
  stage: { flex: 1, position: 'relative', overflow: 'hidden', justifyContent: 'space-between' },
  heroSlot: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4, marginTop: -6, marginBottom: -14 },
  heroSlotLight: { paddingHorizontal: 0 },
  heroArtworkBox: { width: '100%', alignItems: 'center' },
  heroArtworkInner: { width: '100%', aspectRatio: 16 / 9, overflow: 'hidden', position: 'relative' },
  heroArtwork: { width: '100%', height: '100%' },
  edgeBottom: { position: 'absolute', left: -1, right: -1, bottom: -1 },
  edgeLeft: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  edgeRight: { position: 'absolute', right: 0, top: 0, bottom: 0 },
  stageVeil: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 24, zIndex: 10,
  },
  brandWordmark: {
    fontFamily: brandFamily, fontSize: 32, lineHeight: 38,
    fontWeight: '700', fontStyle: 'normal', letterSpacing: -0.9,
  },
  brandWordmarkItalic: {
    fontFamily: brandFamily, fontSize: 32, lineHeight: 38,
    fontWeight: '400', fontStyle: 'italic', letterSpacing: -0.6,
  },
  typeOverlay: {
    flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between',
    gap: 12, paddingHorizontal: 24, paddingBottom: 16, zIndex: 10,
  },
  titleCol: { flex: 1, minWidth: 0, gap: 3 },
  giantTitle: { fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4 },
  metricCol: { alignItems: 'flex-end', flexShrink: 0, gap: 2 },
  metricRow: { flexDirection: 'row', alignItems: 'baseline', gap: 1 },
  giantPercent: { fontSize: 38, lineHeight: 40, fontWeight: '300', letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  percentUnit: { fontSize: 14, fontWeight: '500' },
  deck: {
    marginHorizontal: 24, borderRadius: 28, borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16, paddingTop: 18, paddingBottom: 16,
  },
  deckControls: { gap: 13 },
  tileRow: { flexDirection: 'row', gap: 10 },
  sculptedTile: {
    flex: 1, minWidth: 0, height: 100, borderRadius: 20, borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden',
    paddingHorizontal: 13, paddingBottom: 12, paddingTop: 12,
    justifyContent: 'flex-end', gap: 3,
  },
  tileJewel: {
    position: 'absolute', right: 10, top: 10, width: 44, height: 44,
    borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth,
  },
  tileJewelImage: { width: '100%', height: '100%' },
  orbZoom: { width: 66, height: 66, marginLeft: -11, marginTop: -11 },
  orbDarkTint: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10, 14, 24, 0.22)' },
  tileJewelVeil: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(255, 255, 255, 0.08)' },
  tileKicker: { fontSize: 11, fontWeight: '600', letterSpacing: 0.3 },
  tileTitle: { fontSize: 14.5, fontWeight: '600', letterSpacing: -0.2 },
  quickAnchors: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 2 },
  anchorButton: { minWidth: 44, minHeight: 44, justifyContent: 'center' },
  anchorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dueBadge: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 12,
    paddingRight: 8,
    minHeight: 34,
    gap: 4,
  },
  streakPillTouch: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    paddingVertical: 6,
  },
  streakDismiss: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  anchorRight: { marginLeft: 'auto' },
  sheetContent: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 20 },
});
