import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, Ellipsis } from 'lucide-react-native';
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
const boyDark = require('@/assets/brand3d/b05-boy-dark.jpg');
const orb = require('@/assets/brand3d/b02-orb.jpg');
const prism = require('@/assets/brand3d/b03-prism.jpg');
const portrait = require('@/assets/brand3d/b04-avatar.jpg');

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
  const { colors, isDark } = useTheme();
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const fade = useId();
  const stageTopFade = useId();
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState<string>();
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

  const openWorkshop = (mode?: WorkMode) => {
    void Haptics.selectionAsync().catch(() => {});
    if (mode) setWorkMode(mode);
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
  const heroAnswered = Math.min(progressMap?.[heroPaper.id]?.answered ?? 0, heroTotal || 0);
  const heroPercent = heroTotal > 0 ? Math.round((heroAnswered / heroTotal) * 100) : 0;
  const isContinuing = !!latest || heroAnswered > 0;
  const progress = Object.values(progressMap ?? {});
  const answered = progress.reduce((sum, item) => sum + item.answered, 0);
  const wrong = progress.reduce((sum, item) => sum + item.wrong, 0);
  const reviewPaper = [latest, ...knownPapers.values()].find((paper) => paper && (progressMap?.[paper.id]?.wrong ?? 0) > 0);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  const examsThisWeek = progress.filter(({ lastExamAt }) => lastExamAt && lastExamAt >= weekStart.getTime()).length;
  const avatarUrl = session?.user?.image;
  const firstViewHeight = Math.max(660, height - 12);
  const stageHeight = Math.max(336, Math.min(404, Math.round(height * 0.43))) + insets.top;
  const studioTone = isDark ? '#000000' : '#E6E9F0';
  const deckBg = isDark ? colors.surface : '#F7F8FB';
  const tileBg = isDark ? colors.surfaceSubtle : '#FFFFFF';
  const displayHeroTitle = heroPaper.title.replace(/^(《[^》]{1,14}》)\s*(?=\S)/, '$1\n');
  const hangingIndent = !displayHeroTitle.includes('\n') && heroPaper.title.startsWith('《') ? -5 : 0;

  const main = (
    <Animated.ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16}
      alwaysBounceVertical showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: 108 + insets.bottom }]}
      keyboardShouldPersistTaps="handled">
      <View style={[styles.firstView, { minHeight: firstViewHeight }]}>
        {/* Full-Bleed Upper Stage with Scaled-Back 1B White-Porcelain Boy */}
        <View style={[styles.stage, { height: stageHeight, backgroundColor: studioTone }]}>
          <Animated.View pointerEvents="none" style={[styles.heroArtworkBox, {
            top: insets.top + 44,
          }, heroMotion]}>
            <View style={styles.heroArtworkInner}>
              <Image source={isDark ? boyDark : boy} style={styles.heroArtwork} contentFit="cover"
                contentPosition={{ left: '50%', top: isDark ? '12%' : '20%' }} />
              {!isDark && (
                <Svg width="100%" height={40} style={styles.edgeTop}>
                  <Defs>
                    <LinearGradient id={stageTopFade} x1="0%" y1="0%" x2="0%" y2="100%">
                      <Stop offset="0%" stopColor={studioTone} stopOpacity={1} />
                      <Stop offset="100%" stopColor={studioTone} stopOpacity={0} />
                    </LinearGradient>
                  </Defs>
                  <Rect width="100%" height="100%" fill={'url(#' + stageTopFade + ')'} />
                </Svg>
              )}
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
            </View>
          </Animated.View>

          {/* Multi-stop Bottom Optical Veil merging into Monumental Type & Canvas */}
          <Svg width="100%" height={154} style={styles.stageVeil}>
            <Defs>
              <LinearGradient id={fade} x1="0%" y1="0%" x2="0%" y2="100%">
                <Stop offset="0%" stopColor={colors.canvas} stopOpacity={0} />
                <Stop offset="42%" stopColor={colors.canvas} stopOpacity={isDark ? 0.62 : 0.48} />
                <Stop offset="76%" stopColor={colors.canvas} stopOpacity={isDark ? 0.94 : 0.9} />
                <Stop offset="100%" stopColor={colors.canvas} stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={'url(#' + fade + ')'} />
          </Svg>

          {/* Floating Quiet Top Bar (Brand Pill + Avatar + Menu) */}
          <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
            <View style={[styles.brandPill, {
              backgroundColor: isDark ? 'rgba(18, 21, 28, 0.78)' : 'rgba(255, 255, 255, 0.88)',
              borderColor: colors.glassBorder,
            }]}>
              <Text style={[styles.brandPillText, { color: colors.ink }]}>TransPaper</Text>
            </View>

            <View style={styles.topActions}>
              <PressableScale accessibilityLabel="个人中心" hitSlop={4} onPress={() => router.navigate('/me')}
                style={[styles.utility, styles.avatarButton, {
                  backgroundColor: isDark ? colors.surfaceSubtle : 'rgba(255, 255, 255, 0.88)',
                  borderColor: colors.glassBorder,
                }]}>
                <Image
                  source={avatarUrl && avatarFailed !== avatarUrl ? avatarUrl : portrait}
                  style={styles.avatarImage}
                  contentFit="cover"
                  onError={avatarUrl ? () => setAvatarFailed(avatarUrl) : undefined}
                />
              </PressableScale>
              <PressableScale accessibilityLabel="工作台更多操作" accessibilityState={{ expanded: menuOpen }}
                hitSlop={4} onPress={() => setMenuOpen(true)}
                style={[styles.utility, {
                  backgroundColor: isDark ? 'rgba(18, 21, 28, 0.78)' : 'rgba(255, 255, 255, 0.88)',
                  borderColor: colors.glassBorder,
                }]}>
                <Ellipsis size={17} color={colors.ink} />
              </PressableScale>
            </View>
          </View>

          {/* Monumental Split Editorial Typography */}
          <View style={styles.typeOverlay}>
            <View style={styles.titleCol}>
              <Text style={typography.eyebrow} className="text-blue-text">
                {heroPaper.subject?.trim() || (isContinuing ? '正在作答' : '推荐练习')}
              </Text>
              <Text accessibilityRole="header" numberOfLines={2}
                style={[styles.giantTitle, { color: colors.ink, marginLeft: hangingIndent }]}>
                {displayHeroTitle}
              </Text>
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

        {/* Raised Ceramic Command Deck (Thumb Zone) */}
        <View style={[styles.deck, {
          backgroundColor: deckBg,
          borderColor: colors.glassBorder,
          paddingBottom: 92 + insets.bottom,
        }]}>
          <UploadWorkbench bare workMode={workMode} onWorkModeChange={setWorkMode}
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
                  <View pointerEvents="none" style={[styles.tileJewel, isDark && styles.tileJewelDark, { borderColor: colors.glassBorder }]}>
                    <Image source={prism} style={styles.tileJewelImage} contentFit="cover" />
                    {!isDark && <View style={styles.tileJewelVeil} />}
                  </View>
                  <Text style={styles.tileKicker} className="text-blue-text">原卷转录</Text>
                  <Text style={[styles.tileTitle, { color: colors.ink }]} numberOfLines={1}>导入试卷资料</Text>
                  <Text className="text-[11px] text-text-secondary" numberOfLines={1}>PDF · 拍照 · 文本</Text>
                </PressableScale>

                <PressableScale accessibilityLabel="AI 出题，生成同款模拟卷" onPress={() => openWorkshop('mock')}
                  style={[styles.sculptedTile, { backgroundColor: tileBg, borderColor: colors.glassBorder }]}>
                  <View pointerEvents="none" style={[styles.tileJewel, isDark && styles.tileJewelDark, { borderColor: colors.glassBorder }]}>
                    <Image source={orb} style={styles.orbZoom} contentFit="cover" />
                    {!isDark && <View style={styles.tileJewelVeil} />}
                  </View>
                  <Text style={styles.tileKicker} className="text-blue-text">AI 出题</Text>
                  <Text style={[styles.tileTitle, { color: colors.ink }]} numberOfLines={1}>生成同款模拟</Text>
                  <Text className="text-[11px] text-text-secondary" numberOfLines={1}>错题变式 · 拔高</Text>
                </PressableScale>
              </View>

              <View style={styles.quickAnchors}>
                {reviewPaper && wrong > 0 ? (
                  <PressableScale style={styles.anchorButton}
                    onPress={() => router.push({ pathname: '/paper/[slug]', params: { slug: reviewPaper.id, review: '1' } })}>
                    <Text className="text-xs font-medium text-text-secondary">
                      错题回顾 <Text className="text-xs font-semibold text-ink tabular-nums">{wrong} 题</Text>
                    </Text>
                  </PressableScale>
                ) : (
                  <PressableScale style={styles.anchorButton} onPress={() => router.push('/history')}>
                    <Text className="text-xs font-medium text-text-secondary">浏览记录</Text>
                  </PressableScale>
                )}

                <PressableScale style={styles.anchorButton}
                  onPress={() => scrollRef.current?.scrollTo({ y: firstViewHeight - 16, animated: !reduced })}>
                  <Text className="text-xs font-medium text-text-secondary">
                    精选样例 <Text className="text-xs font-semibold text-ink tabular-nums">{featured.length} 份</Text> ›
                  </Text>
                </PressableScale>
              </View>
            </View>
          </UploadWorkbench>
        </View>
      </View>

      {/* Below-Fold Sample & Generated Catalog */}
      <View style={styles.belowFold}>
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
      </View>
    </Animated.ScrollView>
  );

  return (
    <SafeAreaView edges={['left', 'right']} style={[styles.screen, { backgroundColor: colors.canvas }]}>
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
  scrollContent: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  firstView: { flexDirection: 'column' },
  stage: { position: 'relative', overflow: 'hidden', justifyContent: 'space-between' },
  heroArtworkBox: { position: 'absolute', left: '6%', right: '6%', alignItems: 'center' },
  heroArtworkInner: { width: '100%', aspectRatio: 16 / 9, overflow: 'hidden', position: 'relative' },
  heroArtwork: { width: '100%', height: '100%' },
  edgeTop: { position: 'absolute', left: 0, right: 0, top: 0 },
  edgeBottom: { position: 'absolute', left: -1, right: -1, bottom: -1 },
  edgeLeft: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  edgeRight: { position: 'absolute', right: 0, top: 0, bottom: 0 },
  stageVeil: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 24, zIndex: 10,
  },
  brandPill: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  brandPillText: { fontSize: 13, fontWeight: '600', letterSpacing: -0.15 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  utility: {
    width: 36, height: 36, minWidth: 36, minHeight: 36, borderRadius: 18, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center',
  },
  avatarButton: { padding: 0 },
  avatarImage: { width: '100%', height: '100%' },
  typeOverlay: {
    flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between',
    gap: 12, paddingHorizontal: 24, paddingBottom: 16, zIndex: 10,
  },
  titleCol: { flex: 1, minWidth: 0, gap: 4 },
  giantTitle: { fontSize: 23, lineHeight: 30, fontWeight: '700', letterSpacing: -0.5 },
  metricCol: { alignItems: 'flex-end', flexShrink: 0, gap: 2 },
  metricRow: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
  giantPercent: { fontSize: 44, lineHeight: 46, fontWeight: '200', letterSpacing: -2.2, fontVariant: ['tabular-nums'] },
  percentUnit: { fontSize: 14, fontWeight: '500' },
  deck: {
    flex: 1, borderTopLeftRadius: 30, borderTopRightRadius: 30,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 24, paddingTop: 18,
  },
  deckControls: { gap: 12 },
  tileRow: { flexDirection: 'row', gap: 10 },
  sculptedTile: {
    flex: 1, minWidth: 0, height: 108, borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden',
    paddingHorizontal: 14, paddingBottom: 13, paddingTop: 14,
    justifyContent: 'flex-end', gap: 2,
  },
  tileJewel: {
    position: 'absolute', right: 8, top: 8, width: 52, height: 52,
    borderRadius: 26, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth,
  },
  tileJewelDark: { opacity: 0.94 },
  tileJewelImage: { width: '100%', height: '100%' },
  orbZoom: { width: 68, height: 68, marginLeft: -8, marginTop: -8 },
  tileJewelVeil: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(255, 255, 255, 0.08)' },
  tileKicker: { fontSize: 11, fontWeight: '600', letterSpacing: 0.3 },
  tileTitle: { fontSize: 14.5, fontWeight: '600', letterSpacing: -0.2 },
  quickAnchors: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 2 },
  anchorButton: { minWidth: 44, minHeight: 32, justifyContent: 'center' },
  belowFold: { paddingHorizontal: 24, paddingTop: 22, gap: 18 },
  menuContent: { gap: 5, paddingHorizontal: 24, paddingBottom: 12 },
});
