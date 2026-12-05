import { Image } from 'expo-image';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  Extrapolation, FadeIn, interpolate, LinearTransition, useAnimatedScrollHandler, useAnimatedStyle,
  useReducedMotion, useSharedValue, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { MockDifficulty, SamplePaper } from '@/api/tpaper';
import { DragSheet } from '@/components/motion/DragSheet';
import { ProgressLine } from '@/components/motion/ProgressLine';
import { EASE_OUT } from '@/components/motion/worklets';
import { Button } from '@/components/ui/Button';
import { DirectoryRow } from '@/components/ui/DirectoryRow';
import { Text } from '@/components/ui/Text';
import type { ExamProgress } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/tokens';

type Props = {
  paper: SamplePaper;
  answered: number;
  choiceScore: number;
  choiceMax: number;
  wrongCount: number;
  history: ExamProgress['history'];
  resumeNumber?: number;
  onStart: () => void;
  examLabel: string;
  onExam: () => void;
  onReview: () => void;
  onOverview: () => void;
  onSection: (index: number) => void;
  onMock?: () => void;
  onShare?: () => void;
  sharing?: boolean;
  scrollY?: SharedValue<number>;
  menuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
};

const prism = require('@/assets/brand3d/b03-prism.jpg');
const difficultyLabels: Record<MockDifficulty, string> = { easy: '基础', standard: '标准', hard: '拔高' };
const reveal = FadeIn.duration(240);
const accordion = LinearTransition.springify().damping(18);

export function ExamPortal({
  paper, answered, choiceScore, choiceMax, wrongCount, history, resumeNumber,
  onStart, examLabel, onExam, onReview, onOverview, onSection, onMock, onShare, sharing,
  scrollY, menuOpen, onMenuOpenChange,
}: Props) {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const localScroll = useSharedValue(0);
  const offset = scrollY ?? localScroll;
  const entrance = useSharedValue(reduced ? 1 : 0);
  const [localOpen, setLocalOpen] = useState(false);
  const open = menuOpen ?? localOpen;
  const setOpen = onMenuOpenChange ?? setLocalOpen;
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [chaptersFirst, setChaptersFirst] = useState(false);
  const pendingAction = useRef<(() => void) | null>(null);

  useEffect(() => {
    entrance.set(reduced ? 1 : withTiming(1, { duration: 460, easing: EASE_OUT }));
  }, [entrance, reduced]);

  const onScroll = useAnimatedScrollHandler((event) => {
    offset.set(event.contentOffset.y);
  });
  const prismMotion = useAnimatedStyle(() => ({
    opacity: reduced ? 1 : 0.72 + entrance.get() * 0.28,
    transform: [
      { translateY: reduced ? 0 : interpolate(offset.get(), [0, 240], [0, -15], Extrapolation.CLAMP) },
      { scale: reduced ? 1 : 1.05 - entrance.get() * 0.05 },
    ],
  }));
  const closeMenu = useCallback(() => setOpen(false), [setOpen]);
  const finishMenu = useCallback(() => {
    const action = pendingAction.current;
    pendingAction.current = null;
    setChaptersFirst(false);
    action?.();
  }, []);

  function select(action: () => void) {
    if (pendingAction.current) return;
    pendingAction.current = action;
    closeMenu();
  }

  const sections = useMemo(() => {
    const entries = new Map<string, { index: number; count: number }>();
    paper.questions.forEach((question, index) => {
      const name = question.section || '试题';
      const existing = entries.get(name);
      if (existing) existing.count += 1;
      else entries.set(name, { index, count: 1 });
    });
    return entries;
  }, [paper.questions]);

  const total = paper.questions.length;
  const isMock = paper.generationKind === 'mock-material' || paper.generationKind === 'mock-paper';
  const metadata = [...new Set([
    paper.school?.trim(), paper.grade?.trim(), isMock && '模拟卷', isMock && paper.difficulty && difficultyLabels[paper.difficulty],
  ].filter(Boolean))].join(' · ');
  const stats = [
    { label: '总题', value: total },
    { label: '总分', value: paper.totalPoints },
    { label: '时长', value: `${paper.durationMinutes}m` },
  ];
  const chapterLabel = `章节目录 · ${sections.size} 节`;
  const ChaptersIcon = chaptersOpen ? ChevronUp : ChevronDown;
  const HistoryIcon = historyOpen ? ChevronUp : ChevronDown;
  const chapters = sections.size > 0 && (
    <Animated.View layout={reduced ? undefined : accordion}>
      <DirectoryRow label={chapterLabel} expanded={chaptersOpen} onPress={() => setChaptersOpen(!chaptersOpen)}
        disclosure={<ChaptersIcon size={15} color={colors.textMuted} />} />
      {chaptersOpen && (
        <Animated.View entering={reduced ? undefined : reveal} style={styles.nested}>
          {[...sections].map(([name, { index, count }]) => (
            <DirectoryRow key={name} label={name} detail={`${count} 题`} onPress={() => select(() => onSection(index))} />
          ))}
        </Animated.View>
      )}
    </Animated.View>
  );

  return (
    <View className="flex-1">
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View style={[styles.prism, { borderColor: colors.heroGlassBorder }]} accessible={false} aria-hidden>
          <Animated.View style={[styles.prismArt, prismMotion]}>
            <Image source={prism} style={StyleSheet.absoluteFill} contentFit="cover" />
          </Animated.View>
        </View>

        <View className="gap-2">
          {!!paper.subject && <Text style={typography.eyebrow} className="text-blue-text">{paper.subject}</Text>}
          <Text accessibilityRole="header" style={typography.portalTitle}>{paper.title}</Text>
          {!!paper.titleEn && paper.titleEn.trim() !== paper.title.trim() && (
            <Text className="text-sm leading-5 text-text-secondary">{paper.titleEn}</Text>
          )}
        </View>

        <View className="flex-row items-center rounded-[20px] bg-surface-subtle px-2 py-4"
          style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: colors.heroGlassBorder }}>
          {stats.map(({ label, value }, index) => (
            <Fragment key={label}>
              {index > 0 && <View style={{ width: StyleSheet.hairlineWidth, height: 26, backgroundColor: colors.border }} />}
              <View accessible accessibilityLabel={`${label} ${value}`} className="min-w-0 flex-1 items-center gap-0.5">
                <Text style={typography.metric}>{value}</Text>
                <Text className="text-xs text-text-secondary">{label}</Text>
              </View>
            </Fragment>
          ))}
        </View>

        {answered > 0 && (
          <View className="gap-2">
            <ProgressLine value={answered} total={total} height={3} />
            <Text className="text-xs leading-4 text-text-secondary tabular-nums">
              {`已答 ${answered} / ${total} 题${choiceMax ? ` · 正确率 ${Math.round(choiceScore / choiceMax * 100)}%` : ''}${wrongCount > 0 ? ` · 错题 ${wrongCount}` : ''}`}
            </Text>
          </View>
        )}

        <View>
          <Button className="min-h-12 rounded-full" disabled={!total} onPress={onStart}>
            <Text>{resumeNumber ? `继续刷题 · 第 ${resumeNumber} 题` : '开始刷题'}</Text>
          </Button>
          {sections.size > 0 && <DirectoryRow label={chapterLabel} onPress={() => {
            setChaptersOpen(true);
            setChaptersFirst(true);
            setOpen(true);
          }} />}
        </View>
      </Animated.ScrollView>

      <DragSheet visible={open} title="试卷操作" height={510} allowExpand onClose={closeMenu} onDismiss={finishMenu}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
          {chaptersFirst && chapters}
          {!!metadata && <Text className="py-3 text-xs text-text-secondary">{metadata}</Text>}
          {total > 0 && <DirectoryRow label={examLabel} onPress={() => select(onExam)} />}
          <DirectoryRow label="错题回顾" detail={wrongCount ? `${wrongCount} 题` : undefined}
            disabled={!wrongCount} onPress={() => select(onReview)} />
          <DirectoryRow label="试题总览" disabled={!total} onPress={() => select(onOverview)} />
          {total > 0 && onMock && <DirectoryRow label="生成同款模拟卷" onPress={() => select(onMock)} />}
          {onShare && <DirectoryRow label={sharing ? '正在分享…' : '分享试卷链接'} disabled={sharing} onPress={onShare} />}
          {!chaptersFirst && chapters}
          {history.length > 0 && (
            <Animated.View layout={reduced ? undefined : accordion}>
              <DirectoryRow label="历史得分" detail={`${history.length} 次`} expanded={historyOpen}
                disclosure={<HistoryIcon size={15} color={colors.textMuted} />} onPress={() => setHistoryOpen(!historyOpen)} />
              {historyOpen && (
                <Animated.View entering={reduced ? undefined : reveal} style={styles.nested}>
                  {history.map(({ date, score, total: possible }, index) => (
                    <View key={`${date}-${index}`} className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border py-3">
                      <Text className="text-sm text-text-secondary">{new Date(date).toLocaleString('zh-CN')}</Text>
                      <Text className="text-sm font-semibold tabular-nums">{score} / {possible} 分</Text>
                    </View>
                  ))}
                </Animated.View>
              )}
            </Animated.View>
          )}
        </ScrollView>
      </DragSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 12, gap: 23 },
  prism: { height: 132, borderRadius: 22, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  prismArt: { position: 'absolute', left: 0, right: 0, top: 0, bottom: -16 },
  scroll: { flex: 1 },
  sheetContent: { paddingHorizontal: 24, paddingBottom: 16 },
  nested: { paddingLeft: 12 },
});
