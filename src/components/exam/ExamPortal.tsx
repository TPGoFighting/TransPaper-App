import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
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
  starredCount?: number;
  history: ExamProgress['history'];
  resumeNumber?: number;
  onStart: () => void;
  examLabel: string;
  onExam: () => void;
  onReview: () => void;
  onStarredReview?: () => void;
  onResetProgress?: () => void;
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
const prismDark = require('@/assets/brand3d/b03-prism-dark.jpg');
const difficultyLabels: Record<MockDifficulty, string> = { easy: '基础', standard: '标准', hard: '拔高' };
const reveal = FadeIn.duration(160);
const accordion = LinearTransition.duration(160);

export function ExamPortal({
  paper, answered, choiceScore, choiceMax, wrongCount, starredCount = 0, history, resumeNumber,
  onStart, examLabel, onExam, onReview, onStarredReview, onResetProgress, onOverview, onSection, onMock, onShare, sharing,
  scrollY, menuOpen, onMenuOpenChange,
}: Props) {
  const { colors, isDark } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const localScroll = useSharedValue(0);
  const offset = scrollY ?? localScroll;
  const entrance = useSharedValue(reduced ? 1 : 0);
  const [localOpen, setLocalOpen] = useState(false);
  const open = menuOpen ?? localOpen;
  const setOpen = onMenuOpenChange ?? setLocalOpen;
  const [chaptersSheetOpen, setChaptersSheetOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const pendingAction = useRef<(() => void) | null>(null);
  const chapterAction = useRef<(() => void) | null>(null);

  useEffect(() => {
    entrance.set(reduced ? 1 : withTiming(1, { duration: 360, easing: EASE_OUT }));
  }, [entrance, reduced]);

  const onScroll = useAnimatedScrollHandler((event) => {
    offset.set(event.contentOffset.y);
  });
  const prismMotion = useAnimatedStyle(() => ({
    opacity: reduced ? 1 : 0.78 + entrance.get() * 0.22,
    transform: [
      { translateY: reduced ? 0 : interpolate(offset.get(), [0, 240], [0, -14], Extrapolation.CLAMP) },
    ],
  }));
  const closeMenu = useCallback(() => setOpen(false), [setOpen]);
  const finishMenu = useCallback(() => {
    const action = pendingAction.current;
    pendingAction.current = null;
    action?.();
  }, []);
  const finishChapter = useCallback(() => {
    const action = chapterAction.current;
    chapterAction.current = null;
    action?.();
  }, []);

  function select(action: () => void) {
    if (pendingAction.current) return;
    void Haptics.selectionAsync().catch(() => {});
    pendingAction.current = action;
    closeMenu();
  }

  function selectChapter(action: () => void) {
    if (chapterAction.current) return;
    void Haptics.selectionAsync().catch(() => {});
    chapterAction.current = action;
    setChaptersSheetOpen(false);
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
    { label: '时长', value: `${paper.durationMinutes} 分` },
  ];
  const chapterLabel = `章节目录 · ${sections.size} 节`;

  return (
    <View className="flex-1">
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <View
          style={[styles.prism, { borderColor: colors.border, backgroundColor: colors.surfaceSubtle }]}
          accessible={false}
          aria-hidden>
          <Animated.View style={[styles.prismArt, prismMotion]}>
            <Image source={isDark ? prismDark : prism} cachePolicy="memory-disk" transition={0} style={StyleSheet.absoluteFill} contentFit="cover" />
          </Animated.View>
        </View>

        <View className="gap-1.5">
          {!!paper.subject && (
            <Text style={typography.eyebrow} className="text-text-secondary">
              {paper.subject}
            </Text>
          )}
          <Text accessibilityRole="header" style={typography.portalTitle}>{paper.title}</Text>
          {!!paper.titleEn && paper.titleEn.trim() !== paper.title.trim() && (
            <Text className="text-sm leading-5 text-text-secondary">{paper.titleEn}</Text>
          )}
        </View>

        <View
          className="flex-row items-center rounded-[20px] bg-surface-subtle px-2 py-4"
          style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderCurve: 'continuous' }}>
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

        <View className="gap-3">
          <Button
            className="min-h-12 rounded-full"
            disabled={!total}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              onStart();
            }}>
            <Text>{resumeNumber ? `继续刷题 · 第 ${resumeNumber} 题` : '开始刷题'}</Text>
          </Button>
          {sections.size > 0 && (
            <DirectoryRow
              label={chapterLabel}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setChaptersSheetOpen(true);
              }}
            />
          )}
        </View>
      </Animated.ScrollView>

      <DragSheet
        visible={chaptersSheetOpen}
        title={chapterLabel}
        height={380}
        allowExpand
        onClose={() => setChaptersSheetOpen(false)}
        onDismiss={finishChapter}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
          {[...sections].map(([name, { index, count }]) => (
            <DirectoryRow key={name} label={name} detail={`${count} 题`} onPress={() => selectChapter(() => onSection(index))} />
          ))}
        </ScrollView>
      </DragSheet>

      <DragSheet visible={open} title="试卷操作" height={480} allowExpand onClose={closeMenu} onDismiss={finishMenu}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
          {!!metadata && <Text className="py-3 text-xs text-text-secondary">{metadata}</Text>}
          {total > 0 && <DirectoryRow label={examLabel} onPress={() => select(onExam)} />}
          <DirectoryRow
            label="错题回顾"
            detail={wrongCount ? `${wrongCount} 题` : undefined}
            disabled={!wrongCount}
            onPress={() => select(onReview)}
          />
          {onStarredReview && (
            <DirectoryRow
              label="收藏题回顾"
              detail={starredCount ? `${starredCount} 题` : undefined}
              disabled={!starredCount}
              onPress={() => select(onStarredReview)}
            />
          )}
          <DirectoryRow label="试题总览" disabled={!total} onPress={() => select(onOverview)} />
          {onResetProgress && (
            <DirectoryRow
              label="重置刷题进度"
              detail={answered > 0 ? `${answered} 题` : undefined}
              disabled={answered === 0}
              onPress={() => select(onResetProgress)}
            />
          )}
          {total > 0 && onMock && <DirectoryRow label="生成同款模拟卷" onPress={() => select(onMock)} />}
          {onShare && <DirectoryRow label={sharing ? '正在分享…' : '分享试卷链接'} disabled={sharing} onPress={onShare} />}
          {history.length > 0 && (
            <Animated.View layout={reduced ? undefined : accordion}>
              <DirectoryRow
                label="历史得分"
                detail={`${history.length} 次`}
                expanded={historyOpen}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  setHistoryOpen(!historyOpen);
                }}
              />
              {historyOpen && (
                <Animated.View entering={reduced ? undefined : reveal} style={styles.nested}>
                  {history.map(({ date, score, total: possible }, index) => (
                    <View key={`${date}-${index}`} className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border py-3">
                      <Text className="text-sm text-text-secondary tabular-nums">{new Date(date).toLocaleString('zh-CN')}</Text>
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
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 12, gap: 20 },
  prism: { height: 128, borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  prismArt: { position: 'absolute', left: 0, right: 0, top: 0, bottom: -16 },
  scroll: { flex: 1 },
  sheetContent: { paddingHorizontal: 24, paddingBottom: 16 },
  nested: { paddingLeft: 12 },
});
