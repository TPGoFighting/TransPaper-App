import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Check, Minus, Plus, Search, Sparkles, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, View } from 'react-native';

import {
  fetchPapers,
  generateMockPaper,
  requestExamRubric,
  type ExamRubric,
  type ExamRubricTypeItem,
  type MockDifficulty,
  type MockScale,
  type PaperSummary,
  type SamplePaper,
} from '@/api/tpaper';
import { MetallicPillButton } from '@/components/atmosphere/MetallicPillButton';
import { MockChoice, MockConfigControls, MockFocusNoteInput, parseCustomQuestionCount } from '@/components/MockConfigControls';
import { DragSheet } from '@/components/motion/DragSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { useToast } from '@/components/motion/ToastHost';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { useActiveGeneration } from '@/context/ActiveGenerationContext';
import { getQuestionTypeLabel, roundScore } from '@/lib/exam-report';
import { useTheme } from '@/theme/ThemeProvider';

type Props = {
  visible: boolean;
  onClose: () => void;
  paper?: Pick<SamplePaper, 'id' | 'title' | 'subject'>;
  wrongIds?: number[];
  initialScope?: 'all' | 'wrong';
  navigateToWorkbench?: boolean;
};

type SheetMode = 'single' | 'rubric';

const MODE_OPTIONS: readonly { key: SheetMode; label: string }[] = [
  { key: 'single', label: '单卷仿写' },
  { key: 'rubric', label: '多卷考情' },
];

const DIFFICULTIES: readonly { key: MockDifficulty; label: string }[] = [
  { key: 'easy', label: '基础' },
  { key: 'standard', label: '标准' },
  { key: 'hard', label: '拔高' },
];

const MAX_RUBRIC_PAPERS = 5;

function recomputeTypeWeights(items: ExamRubricTypeItem[]): ExamRubricTypeItem[] {
  const activePoints = items.map((item) => Math.max(0, item.count * item.pointsEach));
  const totalPoints = activePoints.reduce((sum, val) => sum + val, 0);
  if (totalPoints <= 0) {
    return items.map((item) => ({ ...item, weightPercent: 0 }));
  }
  const raw = activePoints.map((val) => (val / totalPoints) * 100);
  const floors = raw.map(Math.floor);
  let remaining = 100 - floors.reduce((sum, val) => sum + val, 0);
  const order = raw
    .map((val, idx) => ({ idx, rem: val - floors[idx], active: items[idx].count > 0 }))
    .filter((entry) => entry.active)
    .sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < order.length && remaining > 0; i += 1, remaining -= 1) {
    floors[order[i].idx] += 1;
  }
  return items.map((item, idx) => ({ ...item, weightPercent: item.count > 0 ? floors[idx] : 0 }));
}

export function MockPaperSheet({ visible, ...rest }: Props) {
  return visible ? <MockPaperSheetBody {...rest} /> : null;
}

function MockPaperSheetBody({
  onClose,
  paper,
  wrongIds = [],
  initialScope = 'all',
  navigateToWorkbench = false,
}: Omit<Props, 'visible'>) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const { activeJob, activateJob, restoring, submitting: globalSubmitting, beginSubmission, endSubmission } = useActiveGeneration();
  const [sheetMode, setSheetMode] = useState<SheetMode>('single');
  const [difficulty, setDifficulty] = useState<MockDifficulty>('standard');
  const [scale, setScale] = useState<MockScale>('match');
  const [customQuestionCount, setCustomQuestionCount] = useState('');
  const [customSpec, setCustomSpec] = useState('');
  const [focusNote, setFocusNote] = useState('');
  const [scope, setScope] = useState<'all' | 'wrong'>(() =>
    paper && initialScope === 'wrong' && wrongIds.length > 0 ? 'wrong' : 'all',
  );
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [loadingPapers, setLoadingPapers] = useState(!paper);
  const [selectedId, setSelectedId] = useState(paper?.id ?? '');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rubric, setRubric] = useState<ExamRubric | null>(null);
  const [extractingRubric, setExtractingRubric] = useState(false);
  const [query, setQuery] = useState('');
  const [showAllPapers, setShowAllPapers] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const noteFocused = useRef(false);
  const rubricRequestRef = useRef(0);

  const isRubricMode = !paper && sheetMode === 'rubric';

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
    if (isRubricMode) {
      const selectedSet = new Set(selectedIds);
      const chosen = filteredPapers.filter((item) => selectedSet.has(item.id));
      const rest = filteredPapers.filter((item) => !selectedSet.has(item.id));
      return [...chosen, ...rest].slice(0, Math.max(5, chosen.length));
    }
    const top = filteredPapers.slice(0, 3);
    const chosen = filteredPapers.find((item) => item.id === selectedId);
    if (!chosen || top.some((item) => item.id === chosen.id)) return top;
    return [chosen, ...filteredPapers.filter((item) => item.id !== chosen.id).slice(0, 2)];
  }, [filteredPapers, isRubricMode, query, selectedId, selectedIds, showAllPapers]);

  const rubricTotalCount = useMemo(
    () => rubric ? rubric.typeMix.reduce((sum, item) => sum + item.count, 0) : 0,
    [rubric],
  );
  const rubricTotalPoints = useMemo(
    () => rubric ? roundScore(rubric.typeMix.reduce((sum, item) => sum + item.count * item.pointsEach, 0)) : 0,
    [rubric],
  );

  const effectiveSourceId = paper?.id ?? (isRubricMode ? selectedIds[0] ?? '' : selectedId);
  const effectiveWrongIds = paper && scope === 'wrong' && wrongIds.length > 0 ? wrongIds : undefined;

  function toggleMultiSelect(id: string) {
    void Haptics.selectionAsync().catch(() => {});
    setError('');
    setSelectedIds((prev) => {
      let next: string[];
      if (prev.includes(id)) {
        next = prev.filter((item) => item !== id);
      } else {
        if (prev.length >= MAX_RUBRIC_PAPERS) {
          showToast(`最多选择 ${MAX_RUBRIC_PAPERS} 份参考试卷`, 'info');
          return prev;
        }
        next = [...prev, id];
      }
      rubricRequestRef.current += 1;
      setRubric(null);
      setExtractingRubric(false);
      return next;
    });
  }

  function adjustRubricTypeCount(type: ExamRubricTypeItem['type'], delta: number) {
    void Haptics.selectionAsync().catch(() => {});
    setRubric((current) => {
      if (!current) return current;
      const totalBefore = current.typeMix.reduce((sum, item) => sum + item.count, 0);
      const target = current.typeMix.find((item) => item.type === type);
      if (!target) return current;
      const nextCount = Math.max(0, target.count + delta);
      const nextTotal = totalBefore - target.count + nextCount;
      if (nextTotal > 50 || nextCount === target.count) return current;
      const updatedMix = recomputeTypeWeights(
        current.typeMix.map((item) => (item.type === type ? { ...item, count: nextCount } : item)),
      );
      const totalPoints = roundScore(updatedMix.reduce((sum, item) => sum + item.count * item.pointsEach, 0));
      return {
        ...current,
        questionCount: nextTotal,
        totalPoints: totalPoints > 0 ? totalPoints : current.totalPoints,
        typeMix: updatedMix,
      };
    });
  }

  async function handleExtractRubric() {
    if (extractingRubric || submitting) return;
    if (selectedIds.length < 2 || selectedIds.length > MAX_RUBRIC_PAPERS) {
      setError('请选择 2 到 5 份参考试卷');
      return;
    }
    const reqId = ++rubricRequestRef.current;
    Keyboard.dismiss();
    setExtractingRubric(true);
    setError('');
    try {
      const response = await requestExamRubric(selectedIds, focusNote);
      if (reqId !== rubricRequestRef.current) return;
      setRubric(response.rubric);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (failure) {
      if (reqId === rubricRequestRef.current) {
        setError(failure instanceof Error ? failure.message : '提取考情 Rubric 失败');
      }
    } finally {
      if (reqId === rubricRequestRef.current) {
        setExtractingRubric(false);
      }
    }
  }

  async function handleStart() {
    if (submitting || restoring) return;
    if (activeJob) {
      showToast('已有试卷正在生成，请等待完成', 'error');
      return;
    }
    if (isRubricMode) {
      if (selectedIds.length < 2 || !rubric) {
        setError('请先选择 2 到 5 份试卷并提取考情 Rubric');
        return;
      }
      const activeTypeMix = recomputeTypeWeights(rubric.typeMix.filter((item) => item.count > 0));
      const totalCount = activeTypeMix.reduce((sum, item) => sum + item.count, 0);
      if (totalCount < 1 || totalCount > 50 || activeTypeMix.length === 0) {
        setError('总题量需在 1 到 50 之间');
        return;
      }
      const totalPoints = Math.max(
        1,
        roundScore(activeTypeMix.reduce((sum, item) => sum + item.count * item.pointsEach, 0)),
      );
      const finalRubric: ExamRubric = {
        ...rubric,
        sourcePaperIds: selectedIds,
        questionCount: totalCount,
        totalPoints,
        typeMix: activeTypeMix,
        ...(focusNote.trim() ? { note: focusNote.trim().slice(0, 300) } : {}),
      };

      if (!beginSubmission()) return;
      Keyboard.dismiss();
      setSubmitting(true);
      setError('');
      try {
        const receipt = await generateMockPaper({
          sourcePaperId: selectedIds[0],
          sourcePaperIds: selectedIds,
          examRubric: finalRubric,
          difficulty,
          scale: 'custom',
          customQuestionCount: totalCount,
          ...(focusNote.trim() ? { focusNote: focusNote.trim() } : {}),
        });
        await activateJob({
          jobId: receipt.jobId,
          fileName: receipt.fileName || `${finalRubric.subject || '多卷'}融合预测卷`,
          mode: 'mock-paper',
        });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        onClose();
        if (navigateToWorkbench) router.navigate('/');
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : '启动融合预测卷生成失败');
      } finally {
        setSubmitting(false);
        endSubmission();
      }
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

  const canSubmit = isRubricMode
    ? !submitting && !globalSubmitting && !restoring && !extractingRubric && Boolean(rubric) && rubricTotalCount >= 1 && rubricTotalCount <= 50
    : !submitting && !globalSubmitting && !restoring && Boolean(effectiveSourceId);

  return (
    <DragSheet
      visible
      onClose={onClose}
      title={paper ? '生成同款模拟卷' : isRubricMode ? '多卷考情融合' : '从站内试卷生成模拟卷'}
      height={paper ? 390 : 560}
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
            <SegmentedControl
              compact
              options={MODE_OPTIONS}
              value={sheetMode}
              disabled={submitting || extractingRubric}
              onChange={(next) => {
                setSheetMode(next);
                setError('');
                if (next === 'rubric' && selectedIds.length === 0 && selectedId) {
                  setSelectedIds([selectedId]);
                }
              }}
            />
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
            {(isRubricMode || (showAllPapers && !query.trim() && filteredPapers.length > 3)) && (
              <View className="flex-row items-center justify-between px-0.5">
                <Text className="text-xs text-text-secondary tabular-nums">
                  {isRubricMode ? `已选 ${selectedIds.length} / ${MAX_RUBRIC_PAPERS} 份（需 2–5 份）` : `共 ${filteredPapers.length} 份`}
                </Text>
                {showAllPapers && !query.trim() && filteredPapers.length > (isRubricMode ? 5 : 3) && (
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
                )}
              </View>
            )}
            <View className="gap-1.5 rounded-[20px] border border-blue-border/50 bg-ai-glow-mid p-1.5"
              accessibilityRole={isRubricMode ? undefined : 'radiogroup'}
              accessibilityLabel="参考试卷">
              {loadingPapers ? (
                <View className="items-center justify-center py-8">
                  <ActivityIndicator color={colors.blueAccent} />
                </View>
              ) : filteredPapers.length === 0 ? (
                <View className="items-center justify-center py-8">
                  <Text className="text-xs text-text-secondary">暂无匹配试卷</Text>
                </View>
              ) : visiblePapers.map((item) => {
                const selected = isRubricMode ? selectedIds.includes(item.id) : item.id === selectedId;
                return (
                  <Button
                    key={item.id}
                    size="xs"
                    variant={selected ? 'secondary' : 'outline'}
                    className="min-h-[44px] justify-start rounded-2xl"
                    style={selected && isRubricMode ? { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder } : undefined}
                    accessibilityRole={isRubricMode ? 'checkbox' : 'radio'}
                    accessibilityState={{ selected, checked: selected }}
                    onPress={() => {
                      if (isRubricMode) {
                        toggleMultiSelect(item.id);
                        return;
                      }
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

        {isRubricMode ? (
          <View className="gap-2.5">
            <View className="flex-row gap-1.5" accessibilityRole="radiogroup" aria-label="难度">
              {DIFFICULTIES.map(({ key, label }) => (
                <MockChoice
                  key={key}
                  label={label}
                  selected={key === difficulty}
                  disabled={submitting}
                  onPress={() => setDifficulty(key)}
                />
              ))}
            </View>
            <MockFocusNoteInput
              value={focusNote}
              onChangeText={setFocusNote}
              editable={!submitting && !extractingRubric}
              onFocus={() => {
                noteFocused.current = true;
                scrollRef.current?.scrollToEnd({ animated: false });
              }}
              onBlur={() => { noteFocused.current = false; }}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={selectedIds.length < 2 || extractingRubric || submitting}
              style={{
                backgroundColor: colors.blueSoft,
                borderColor: colors.blueBorder,
              }}
              className="min-h-[42px] rounded-full"
              onPress={() => void handleExtractRubric()}
            >
              {extractingRubric ? (
                <ActivityIndicator size="small" color={colors.blueText} />
              ) : (
                <Sparkles size={14} color={colors.blueText} />
              )}
              <Text style={{ color: colors.blueText }} className="text-xs font-semibold">
                {extractingRubric ? '提取中…' : rubric ? '重新提取考情 Rubric' : '提取考情 Rubric'}
              </Text>
            </Button>

            {rubric && (
              <View
                style={[
                  styles.rubricCard,
                  { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                ]}>
                <View style={styles.rubricTopRow}>
                  <Text style={{ color: colors.ink }} className="text-xs font-semibold tabular-nums">
                    {`${rubricTotalCount} 题 · ${rubricTotalPoints} 分 · ${rubric.durationMinutes} 分钟`}
                  </Text>
                  <Text style={{ color: colors.textSecondary }} className="text-[11px] tabular-nums">
                    {`基础 ${rubric.difficultyMix.easy}% · 标准 ${rubric.difficultyMix.medium}% · 拔高 ${rubric.difficultyMix.hard}%`}
                  </Text>
                </View>

                <View style={[styles.typeList, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                  {rubric.typeMix.map((item, idx) => (
                    <View
                      key={item.type}
                      style={[
                        styles.typeRow,
                        idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                      ]}>
                      <Text style={{ color: colors.ink }} className="min-w-0 flex-1 text-xs font-semibold">
                        {getQuestionTypeLabel(item.type)}
                      </Text>
                      <Text style={{ color: colors.textSecondary }} className="w-10 text-right text-[11px] tabular-nums">
                        {`${item.weightPercent}%`}
                      </Text>
                      <View style={styles.stepper}>
                        <PressableScale
                          accessibilityLabel={`减少${getQuestionTypeLabel(item.type)}题数`}
                          disabled={submitting || item.count <= 0}
                          onPress={() => adjustRubricTypeCount(item.type, -1)}
                          style={[
                            styles.stepBtn,
                            { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                            item.count <= 0 && styles.stepDisabled,
                          ]}>
                          <Minus size={12} color={colors.ink} />
                        </PressableScale>
                        <Text style={{ color: colors.ink }} className="w-7 text-center text-xs font-semibold tabular-nums">
                          {item.count}
                        </Text>
                        <PressableScale
                          accessibilityLabel={`增加${getQuestionTypeLabel(item.type)}题数`}
                          disabled={submitting || rubricTotalCount >= 50}
                          onPress={() => adjustRubricTypeCount(item.type, 1)}
                          style={[
                            styles.stepBtn,
                            { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                            rubricTotalCount >= 50 && styles.stepDisabled,
                          ]}>
                          <Plus size={12} color={colors.ink} />
                        </PressableScale>
                      </View>
                    </View>
                  ))}
                </View>

                {rubric.sectionWeights.length > 0 && (
                  <View style={styles.chipWrap}>
                    {rubric.sectionWeights.map((section) => (
                      <View
                        key={section.title}
                        style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <Text style={{ color: colors.ink }} className="text-[11px] font-medium tabular-nums" numberOfLines={1}>
                          {`${section.title} ${section.weightPercent}%`}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                {rubric.styleNotes.length > 0 && (
                  <View style={styles.chipWrap}>
                    {rubric.styleNotes.map((note, idx) => (
                      <View
                        key={idx}
                        style={[styles.chip, { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder }]}>
                        <Text style={{ color: colors.blueText }} className="text-[11px]" numberOfLines={2}>
                          {note}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>
        ) : (
          <>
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
          </>
        )}

        {!!error && (
          <Text accessibilityRole="alert" className="text-xs text-red-text">{error}</Text>
        )}
      </ScrollView>

      <View className="px-4 pt-2 pb-3">
        <MetallicPillButton
          disabled={!canSubmit}
          onPress={() => void handleStart()}
          icon={<Sparkles size={16} color={colors.onNavy} />}
          label={submitting ? '正在提交…' : isRubricMode ? '生成融合预测卷' : '开始生成'}
        />
      </View>
    </DragSheet>
  );
}

const styles = StyleSheet.create({
  rubricCard: {
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  rubricTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  typeList: {
    borderRadius: 14,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  typeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDisabled: { opacity: 0.35 },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
});
