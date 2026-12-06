import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Check, Search, Sparkles, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, View } from 'react-native';

import {
  fetchPapers,
  generateMockPaper,
  type MockDifficulty,
  type MockScale,
  type PaperSummary,
  type SamplePaper,
} from '@/api/tpaper';
import { MetallicPillButton } from '@/components/atmosphere/MetallicPillButton';
import { MockConfigControls, MockFocusNoteInput, parseCustomQuestionCount } from '@/components/MockConfigControls';
import { DragSheet } from '@/components/motion/DragSheet';
import { useToast } from '@/components/motion/ToastHost';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { useActiveGeneration } from '@/context/ActiveGenerationContext';
import { useTheme } from '@/theme/ThemeProvider';

type Props = {
  visible: boolean;
  onClose: () => void;
  paper?: Pick<SamplePaper, 'id' | 'title' | 'subject'>;
  wrongIds?: number[];
  navigateToWorkbench?: boolean;
};

export function MockPaperSheet({ visible, ...rest }: Props) {
  return visible ? <MockPaperSheetBody {...rest} /> : null;
}

function MockPaperSheetBody({
  onClose,
  paper,
  wrongIds = [],
  navigateToWorkbench = false,
}: Omit<Props, 'visible'>) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const { activeJob, activateJob, restoring, submitting: globalSubmitting, beginSubmission, endSubmission } = useActiveGeneration();
  const [difficulty, setDifficulty] = useState<MockDifficulty>('standard');
  const [scale, setScale] = useState<MockScale>('match');
  const [customQuestionCount, setCustomQuestionCount] = useState('');
  const [customSpec, setCustomSpec] = useState('');
  const [focusNote, setFocusNote] = useState('');
  const [scope, setScope] = useState<'all' | 'wrong'>('all');
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [loadingPapers, setLoadingPapers] = useState(!paper);
  const [selectedId, setSelectedId] = useState(paper?.id ?? '');
  const [query, setQuery] = useState('');
  const [showAllPapers, setShowAllPapers] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const noteFocused = useRef(false);

  useEffect(() => {
    if (paper) return;
    let active = true;
    void fetchPapers()
      .then((list) => {
        if (!active) return;
        setPapers(list);
        setSelectedId((prev) => prev || list[0]?.id || '');
      })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : '加载试卷列表失败');
      })
      .finally(() => {
        if (active) setLoadingPapers(false);
      });
    return () => { active = false; };
  }, [paper]);

  const filteredPapers = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return papers;
    return papers.filter((item) =>
      [item.title, item.subject, item.school].some((value) => value?.toLowerCase().includes(keyword)),
    );
  }, [papers, query]);

  const visiblePapers = useMemo(() => {
    if (showAllPapers || query.trim()) return filteredPapers;
    const top = filteredPapers.slice(0, 3);
    const chosen = filteredPapers.find((item) => item.id === selectedId);
    if (!chosen || top.some((item) => item.id === chosen.id)) return top;
    return [chosen, ...filteredPapers.filter((item) => item.id !== chosen.id).slice(0, 2)];
  }, [filteredPapers, query, selectedId, showAllPapers]);
  const effectiveSourceId = paper?.id ?? selectedId;
  const effectiveWrongIds = paper && scope === 'wrong' && wrongIds.length > 0 ? wrongIds : undefined;

  async function handleStart() {
    if (submitting || restoring) return;
    if (activeJob) {
      showToast('已有试卷正在生成，请等待完成', 'error');
      return;
    }
    if (!effectiveSourceId) {
      setError('请先选择参考试卷');
      return;
    }
    const parsedCount = parseCustomQuestionCount(customQuestionCount);
    if (scale === 'custom' && parsedCount === null) {
      setError('自定义题量必须为 1 到 50 之间的整数');
      return;
    }

    if (!beginSubmission()) return;
    Keyboard.dismiss();
    setSubmitting(true);
    setError('');
    try {
      const receipt = await generateMockPaper({
        sourcePaperId: effectiveSourceId,
        difficulty,
        scale,
        ...(scale === 'custom' && typeof parsedCount === 'number' ? { customQuestionCount: parsedCount } : {}),
        ...(scale === 'custom' && customSpec.trim() ? { customSpec: customSpec.trim() } : {}),
        ...(effectiveWrongIds ? { wrongQuestionIds: effectiveWrongIds } : {}),
        ...(focusNote.trim() ? { focusNote: focusNote.trim() } : {}),
      });
      const nextJob = {
        jobId: receipt.jobId,
        fileName: receipt.fileName || `${paper?.title ?? '模拟试卷'}`,
        mode: 'mock-paper' as const,
      };
      await activateJob(nextJob);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onClose();
      if (navigateToWorkbench) {
        router.navigate('/');
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '启动模拟卷生成失败');
    } finally {
      setSubmitting(false);
      endSubmission();
    }
  }

  return (
    <DragSheet
      visible
      onClose={onClose}
      title={paper ? '生成同款模拟卷' : '从站内试卷生成模拟卷'}
      height={paper ? 390 : 520}
      allowExpand={!paper}
    >
      <ScrollView
        ref={scrollRef}
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-3 px-4 pt-2 pb-3"
        onLayout={() => {
          if (noteFocused.current) scrollRef.current?.scrollToEnd({ animated: false });
        }}
      >
        {paper ? (
          <View className="gap-2">
            <Text className="text-xs text-text-secondary" numberOfLines={2}>
              {paper.title}
            </Text>
            {wrongIds.length > 0 && (
              <View className="flex-row gap-1.5" accessibilityRole="radiogroup" aria-label="命题范围">
                <Button
                  size="xs"
                  variant={scope === 'all' ? 'navy' : 'outline'}
                  className="min-h-[44px] flex-1 rounded-full"
                  accessibilityRole="radio"
                  accessibilityState={{ selected: scope === 'all', checked: scope === 'all' }}
                  disabled={submitting}
                  onPress={() => setScope('all')}
                >
                  <Text>整卷同款</Text>
                </Button>
                <Button
                  size="xs"
                  variant={scope === 'wrong' ? 'navy' : 'outline'}
                  className="min-h-[44px] flex-1 rounded-full"
                  accessibilityRole="radio"
                  accessibilityState={{ selected: scope === 'wrong', checked: scope === 'wrong' }}
                  disabled={submitting}
                  onPress={() => setScope('wrong')}
                >
                  <Text>错题变式 ({wrongIds.length} 题)</Text>
                </Button>
              </View>
            )}
          </View>
        ) : (
          <View className="gap-2">
            <View className="relative justify-center">
              <Input
                accessibilityLabel="搜索站内试卷"
                placeholder="搜索站内试卷或学科"
                value={query}
                onChangeText={setQuery}
                onFocus={() => scrollRef.current?.scrollTo({ y: 0, animated: false })}
                className="pr-11 pl-9 text-xs"
              />
              <View pointerEvents="none" className="absolute left-3">
                <Search size={15} color={colors.textSecondary} />
              </View>
              {!!query && (
                <Button variant="ghost" size="icon" className="absolute right-0"
                  accessibilityLabel="清空搜索" onPress={() => setQuery('')}>
                  <X size={15} color={colors.textSecondary} />
                </Button>
              )}
            </View>
            {showAllPapers && !query.trim() && filteredPapers.length > 3 && (
              <View className="flex-row items-center justify-between px-0.5">
                <Text className="text-xs text-text-secondary tabular-nums">共 {filteredPapers.length} 份</Text>
                <Button
                  variant="ghost"
                  size="xs"
                  className="min-h-7 px-1 py-0.5"
                  hitSlop={8}
                  onPress={() => {
                    setShowAllPapers(false);
                    scrollRef.current?.scrollTo({ y: 0, animated: false });
                  }}
                >
                  <Text className="text-xs text-blue-text">收起列表</Text>
                </Button>
              </View>
            )}
            <View className="gap-1.5 rounded-[20px] border border-blue-border/50 bg-ai-glow-mid p-1.5"
              accessibilityRole="radiogroup" accessibilityLabel="参考试卷">
              {loadingPapers ? (
                <View className="items-center justify-center py-8">
                  <ActivityIndicator color={colors.blueAccent} />
                </View>
              ) : filteredPapers.length === 0 ? (
                <View className="items-center justify-center py-8">
                  <Text className="text-xs text-text-secondary">暂无匹配试卷</Text>
                </View>
              ) : visiblePapers.map((item) => {
                const selected = item.id === selectedId;
                return (
                  <Button
                    key={item.id}
                    size="xs"
                    variant={selected ? 'secondary' : 'outline'}
                    className="min-h-[44px] justify-start rounded-2xl"
                    accessibilityRole="radio"
                    accessibilityState={{ selected, checked: selected }}
                    onPress={() => {
                      setSelectedId(item.id);
                      if (showAllPapers) {
                        setShowAllPapers(false);
                        scrollRef.current?.scrollTo({ y: 0, animated: false });
                      }
                    }}
                  >
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text className="text-xs" numberOfLines={1}>{item.title}</Text>
                      <Text className="text-[11px] leading-4 text-text-secondary tabular-nums" numberOfLines={1}>
                        {[item.subject, `${item.questionCount} 题`].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    {selected && <Check size={16} color={colors.blueText} />}
                  </Button>
                );
              })}
            </View>
            {!showAllPapers && !query.trim() && visiblePapers.length < filteredPapers.length && (
              <Button variant="ghost" size="xs" className="min-h-9" hitSlop={6} onPress={() => setShowAllPapers(true)}>
                <Text>查看全部 {filteredPapers.length} 份试卷</Text>
              </Button>
            )}
          </View>
        )}

        <MockConfigControls
          difficulty={difficulty}
          onDifficultyChange={setDifficulty}
          scale={scale}
          onScaleChange={setScale}
          allowMatch
          allowMaterial={false}
          customQuestionCount={customQuestionCount}
          onCustomQuestionCountChange={setCustomQuestionCount}
          customSpec={customSpec}
          onCustomSpecChange={setCustomSpec}
          disabled={submitting}
        />
        <MockFocusNoteInput
          value={focusNote}
          onChangeText={setFocusNote}
          editable={!submitting}
          onFocus={() => {
            noteFocused.current = true;
            scrollRef.current?.scrollToEnd({ animated: false });
          }}
          onBlur={() => { noteFocused.current = false; }}
        />

        {!!error && (
          <Text accessibilityRole="alert" className="text-xs text-red-text">{error}</Text>
        )}
      </ScrollView>

      <View className="px-4 pt-2 pb-3">
        <MetallicPillButton
          disabled={submitting || globalSubmitting || restoring || !effectiveSourceId}
          onPress={() => void handleStart()}
          icon={<Sparkles size={16} color={colors.onNavy} />}
          label={submitting ? '正在提交…' : '开始生成'}
        />
      </View>
    </DragSheet>
  );
}
