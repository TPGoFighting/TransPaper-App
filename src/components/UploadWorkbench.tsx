import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { BookOpen, Camera, ChevronDown, ChevronUp, ClipboardPaste, FileText, FileUp, Images, Library, ScanLine, X, type LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { ActivityIndicator, Alert, AppState, Keyboard, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, FadeIn, FadeOut, LinearTransition, useAnimatedStyle,
  useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';

import {
  fetchJobStatus,
  uploadPaperFiles,
  uploadPaperText,
  type JobState,
  type MockDifficulty,
  type MockScale,
  type UploadMode,
  type UploadOptions,
} from '@/api/tpaper';
import { MockChoice, MockConfigControls, MockFocusNoteInput, parseCustomQuestionCount } from '@/components/MockConfigControls';
import { MockPaperSheet } from '@/components/MockPaperSheet';
import { PipelineProgressCard } from '@/components/PipelineProgressCard';
import { DragSheet } from '@/components/motion/DragSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { SegmentedControl } from '@/components/motion/SegmentedControl';
import { useToast } from '@/components/motion/ToastHost';
import { Button } from '@/components/ui/Button';
import { DirectoryRow } from '@/components/ui/DirectoryRow';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { useActiveGeneration } from '@/context/ActiveGenerationContext';
import { useWorkbenchAction, type WorkbenchAction } from '@/context/WorkbenchActionContext';
import { sendPaperReadyNotification } from '@/lib/notifications';
import { pickWorkbenchFiles, type PickedWorkbenchFile, type WorkbenchSelection } from '@/lib/workbench-picker';
import { recordMyPaperId, recordRecentPaper, saveActiveJob, type ActiveJob } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

const pollInterval = 2500;
const maxPolls = 720;

export type WorkMode = 'transcribe' | 'mock';
const accordion = LinearTransition.springify().damping(18);
const drawerIn = FadeIn.duration(180);
const drawerOut = FadeOut.duration(140);
const workshopModes = [
  { key: 'transcribe', label: '原卷转录' },
  { key: 'mock', label: 'AI 生成模拟卷' },
] as const;
const difficultyLabels: Record<MockDifficulty, string> = { easy: '基础', standard: '标准', hard: '拔高' };
const scaleLabels: Record<MockScale, string> = { match: '与原卷一致', material: '按资料规定', custom: '自定义' };
type MockSource = 'mock-material' | 'mock-paper' | 'existing-paper';
const MAX_QUEUED_FILES = 30;

function isImagePickedFile(file: PickedWorkbenchFile): boolean {
  return Boolean(file.mimeType?.startsWith('image/'))
    || /\.(?:png|jpe?g|webp|heic|heif|bmp)$/i.test(file.name);
}

export function UploadWorkbench({ workMode, onWorkModeChange, onPaperReady, onReveal, workshopOpen, onWorkshopOpenChange, children }: {
  workMode: WorkMode;
  onWorkModeChange: (mode: WorkMode) => void;
  onPaperReady: () => void;
  onReveal: () => void;
  scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
  workshopOpen?: boolean;
  onWorkshopOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [mockSource, setMockSource] = useState<MockSource>('mock-material');
  const [difficulty, setDifficulty] = useState<MockDifficulty>('standard');
  const [scale, setScale] = useState<MockScale>('material');
  const [customQuestionCount, setCustomQuestionCount] = useState('');
  const [customSpec, setCustomSpec] = useState('');
  const [focusNote, setFocusNote] = useState('');
  const [configOpen, setConfigOpen] = useState(false);
  const [localOpen, setLocalOpen] = useState(workshopOpen === undefined);
  const open = workshopOpen ?? localOpen;
  const setOpen = onWorkshopOpenChange ?? setLocalOpen;
  const openMockAfterDismiss = useRef(false);
  const [focusNoteExpanded, setFocusNoteExpanded] = useState(false);
  const [mockSheetOpen, setMockSheetOpen] = useState(false);

  const [showText, setShowText] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [importStatus, setImportStatus] = useState<'selecting' | 'uploading' | 'submittingText'>();
  const [selectedFiles, setSelectedFiles] = useState<PickedWorkbenchFile[]>([]);
  const [lastPickKind, setLastPickKind] = useState<'file' | 'camera' | 'photos'>('file');
  const [uploadingLabel, setUploadingLabel] = useState('');
  const [textSubmitFailed, setTextSubmitFailed] = useState(false);
  const { activeJob, setActiveJob, setGenerating, activateJob, restoring, restoreFailed, submitting: globalSubmitting, beginSubmission, endSubmission } = useActiveGeneration();
  const [job, setJob] = useState<JobState | null>(null);
  const [readyId, setReadyId] = useState<string>();
  const [paused, setPaused] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [error, setError] = useState<string>();
  const visibleError = error ?? (restoreFailed ? '无法读取上次的生成任务' : '');
  const submitting = useRef(false);
  const sheetScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const textFocused = useRef(false);
  const revealNewDraft = useRef(false);
  const focused = useIsFocused();
  const { pending, consume } = useWorkbenchAction();
  const reduced = useReducedMotion();

  const close = useCallback(() => {
    Keyboard.dismiss();
    setOpen(false);
  }, [setOpen]);

  const finishClose = useCallback(() => {
    if (!openMockAfterDismiss.current) return;
    openMockAfterDismiss.current = false;
    setMockSheetOpen(true);
  }, []);

  const revealTextForm = useCallback(() => {
    sheetScroll.current?.scrollToEnd({ animated: false });
  }, []);

  useEffect(() => {
    if (!open) return;
    const subscription = Keyboard.addListener('keyboardDidShow', () => {
      if (textFocused.current) revealTextForm();
    });
    return () => subscription.remove();
  }, [open, revealTextForm]);

  useEffect(() => {
    if (globalSubmitting || !focused || !activeJob || readyId) return;
    close();
    onReveal();
  }, [activeJob, close, focused, globalSubmitting, onReveal, readyId]);

  useEffect(() => {
    if (!activeJob || paused || readyId) return;

    const { jobId, fileName, sampleId } = activeJob;
    let stopped = false;
    let inFlight = false;
    let foreground = !AppState.currentState || AppState.currentState === 'active';
    let attempts = 0;
    let consecutiveFailures = 0;
    let lastAdvanceAt = Date.now();
    let previous: JobState | undefined;
    let timer: ReturnType<typeof setTimeout>;

    function pause(message: string) {
      stopped = true;
      clearTimeout(timer);
      setReconnecting(false);
      setMinimized(false);
      setError(message);
      setPaused(true);
    }

    async function poll() {
      if (stopped || inFlight || !foreground) return;
      inFlight = true;
      attempts += 1;

      const latest = await fetchJobStatus(jobId).catch(() => null);
      if (stopped) return;

      if (latest) {
        if (consecutiveFailures > 0) setReconnecting(false);
        consecutiveFailures = 0;
        if (latest.status === 'failed' || latest.status === 'ready') {
          if (latest.status === 'failed') {
            await saveActiveJob(null).catch(() => {});
            if (stopped) return;
            setMinimized(false);
            setError(latest.error || '试卷生成失败，请重试');
            setActiveJob(null);
            setGenerating(false);
            setJob(null);
            return;
          }

          const paper = latest.paper;
          const paperId = latest.paperId || paper?.id;
          if (!paperId) {
            pause('服务器未返回试卷编号');
            return;
          }

          void recordMyPaperId(paperId).catch(() => {});
          try {
            await recordRecentPaper({
              id: paperId,
              title: paper?.title || latest.fileName || fileName,
              subject: paper?.subject ?? '',
              grade: paper?.grade ?? '',
              durationMinutes: paper?.durationMinutes ?? 0,
              totalPoints: paper?.totalPoints ?? 0,
              questionCount: paper?.questions.length ?? 0,
              isSample: Boolean(sampleId),
              school: paper?.school,
              accessTier: paper?.accessTier,
              generationKind: paper?.generationKind,
              sourcePaperId: paper?.sourcePaperId,
              difficulty: paper?.difficulty,
            });
            await saveActiveJob(null);
          } catch {
            if (!stopped) showToast('无法保存本次生成记录', 'error');
          }

          if (stopped) return;
          setError('');
          setMinimized(false);
          setJob(latest);
          setReadyId(paperId);
          setGenerating(false);
          onPaperReady();
          void sendPaperReadyNotification(paper?.title || latest.fileName || fileName).catch(() => {});
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          return;
        }
        const advancing = !previous
          || (latest.updatedAt != null && latest.updatedAt !== previous.updatedAt)
          || (latest.liveActivity != null && latest.liveActivity !== previous.liveActivity)
          || latest.progressPercent > previous.progressPercent
          || latest.status !== previous.status;
        if (advancing) {
          lastAdvanceAt = Date.now();
          attempts = 0;
        }
        previous = latest;
        setJob(latest);
      } else {
        consecutiveFailures += 1;
        if (consecutiveFailures === 1) setReconnecting(true);
      }

      inFlight = false;
      if (!foreground) return;
      const expired = Date.now() - lastAdvanceAt >= pollInterval * maxPolls;
      if (attempts >= maxPolls || (expired && (latest || consecutiveFailures >= 3))) {
        pause(consecutiveFailures > 0 ? '网络连接持续不稳定' : '查询进度已超时');
        return;
      }
      timer = setTimeout(poll, pollInterval);
    }

    const subscription = AppState.addEventListener('change', (nextState) => {
      const wasForeground = foreground;
      foreground = nextState === 'active';
      if (foreground === wasForeground) return;
      clearTimeout(timer);
      if (foreground) void poll();
    });

    timer = setTimeout(poll, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [activeJob, onPaperReady, paused, readyId, setActiveJob, setGenerating, showToast]);

  async function submit(status: typeof importStatus, select: () => Promise<ActiveJob | null>) {
    if (restoring || busy || activeJob || submitting.current || !beginSubmission()) return;
    submitting.current = true;
    setBusy(true);
    setMinimized(false);
    setImportStatus(status);
    setTextSubmitFailed(false);
    setError('');
    try {
      const next = await select();
      if (next) {
        if (!await activateJob(next)) setError('无法保存任务，关闭应用后可能无法恢复');
        setSelectedFiles([]);
        setUploadingLabel('');
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '提交失败，请重试');
      setTextSubmitFailed(status === 'submittingText');
    } finally {
      submitting.current = false;
      setBusy(false);
      setImportStatus(undefined);
      endSubmission();
    }
  }

  function getUploadOptions(mode = workMode): UploadOptions | undefined {
    if (mode !== 'mock') return undefined;
    const effectiveMode: UploadMode = mockSource === 'mock-paper' ? 'mock-paper' : 'mock-material';
    const effectiveScale: MockScale = effectiveMode === 'mock-material' && scale === 'match' ? 'material' : scale;
    const parsedCount = parseCustomQuestionCount(customQuestionCount);
    if (effectiveScale === 'custom' && parsedCount === null) {
      throw new Error('自定义题量必须为 1 到 50 之间的整数');
    }
    return {
      mode: effectiveMode,
      mockConfig: {
        difficulty,
        scale: effectiveScale,
        ...(effectiveScale === 'custom' && typeof parsedCount === 'number' ? { customQuestionCount: parsedCount } : {}),
        ...(effectiveScale === 'custom' && customSpec.trim() ? { customSpec: customSpec.trim() } : {}),
        ...(focusNote.trim() ? { focusNote: focusNote.trim() } : {}),
      },
    };
  }

  function appendSelectedFiles(files: PickedWorkbenchFile[], kind: 'file' | 'camera' | 'photos') {
    setLastPickKind(kind);
    setSelectedFiles((prev) => {
      const seen = new Set(prev.map((item) => item.uri));
      const next = [...prev];
      for (const file of files) {
        if (seen.has(file.uri) || next.length >= MAX_QUEUED_FILES) continue;
        seen.add(file.uri);
        next.push(file);
      }
      return next;
    });
  }

  async function uploadSelectedFiles(files: PickedWorkbenchFile[], mode = workMode) {
    if (!files.length) return null;
    const options = getUploadOptions(mode);
    const label = files.length === 1
      ? files[0].name
      : `${files[0].name.replace(/\.[^.]+$/, '')} 等 ${files.length} 个文件`;
    setUploadingLabel(label);
    setImportStatus('uploading');
    const receipt = await uploadPaperFiles(files, options);
    return {
      jobId: receipt.jobId,
      fileName: receipt.fileName || label,
      ...(options?.mode && { mode: options.mode }),
    };
  }

  function chooseImport(kind: 'file' | 'camera' | 'photos', _mode = workMode, selection?: WorkbenchSelection) {
    if (restoring || busy || activeJob || submitting.current) return;
    setImportStatus('selecting');
    setError('');
    void (selection ?? pickWorkbenchFiles(kind))
      .then((picked) => {
        if (picked.length) appendSelectedFiles(picked, kind);
      })
      .catch((failure: unknown) => {
        setError(failure instanceof Error ? failure.message : '选择文件失败，请重试');
      })
      .finally(() => {
        setImportStatus(undefined);
      });
  }

  function sendSelectedFiles(mode = workMode) {
    if (!selectedFiles.length) return;
    void submit('uploading', () => uploadSelectedFiles(selectedFiles, mode));
  }

  function sendText() {
    const text = draft.trim();
    if (!text) return;
    Keyboard.dismiss();
    void submit('submittingText', async () => {
      const options = getUploadOptions();
      const receipt = await uploadPaperText(text, options);
      return {
        jobId: receipt.jobId,
        fileName: receipt.fileName || (options?.mode === 'mock-material' ? '学习资料' : '文本试卷'),
        ...(options?.mode && { mode: options.mode }),
      };
    });
  }

  function reset() {
    setActiveJob(null);
    setGenerating(false);
    setJob(null);
    setReadyId(undefined);
    setPaused(false);
    setMinimized(false);
    setReconnecting(false);
    setError('');
  }

  async function dismissJob() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await saveActiveJob(null);
      reset();
    } catch {
      showToast('无法从本机移除任务', 'error');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function confirmDismissJob() {
    if (paused || readyId) {
      void dismissJob();
      return;
    }
    const message = '取消后将不再显示当前生成进度，但已提交的任务仍会在服务端继续完成。';
    if (Platform.OS === 'web') {
      if (window.confirm(message)) void dismissJob();
      return;
    }
    Alert.alert('取消进度跟踪', message, [
      { text: '继续等待', style: 'cancel' },
      { text: '取消跟踪', style: 'destructive', onPress: () => { void dismissJob(); } },
    ]);
  }

  const runAction = useEffectEvent((action: WorkbenchAction, selection?: WorkbenchSelection) => {
    onReveal();
    if (action === 'open' || action === 'mock' || action === 'transcribe') {
      if (action !== 'open') onWorkModeChange(action);
      setOpen(true);
      return;
    }
    if (activeJob || globalSubmitting || submitting.current) {
      showToast('当前有试卷任务，请先处理该任务', 'error');
      return;
    }
    const mode = workMode === 'mock' && mockSource === 'existing-paper' ? 'transcribe' : workMode;
    if (mode !== workMode) onWorkModeChange(mode);
    if (action === 'paste') {
      revealNewDraft.current = !showText;
      setShowText(true);
      setFocusNoteExpanded(false);
      setOpen(true);
    } else {
      setOpen(true);
      chooseImport(action, mode, selection);
    }
  });

  useEffect(() => {
    if (!focused || !pending || restoring) return;
    const frame = requestAnimationFrame(() => {
      if (consume(pending)) runAction(pending.action, pending.selection);
    });
    return () => cancelAnimationFrame(frame);
  }, [consume, focused, pending, restoring]);

  const disabled = restoring || busy || globalSubmitting;
  const selecting = importStatus === 'selecting';
  const importMessage = selecting ? '正在选择文件…'
    : importStatus === 'uploading' ? `正在上传 ${uploadingLabel}`
      : importStatus === 'submittingText' ? '正在提交文本…' : '';

  const layout = reduced ? undefined : accordion;
  const entering = reduced ? undefined : drawerIn;
  const exiting = reduced ? undefined : drawerOut;
  const canMinimize = Boolean(activeJob && !readyId && !paused && !visibleError && !importStatus && !globalSubmitting);
  const showExpandedStatus = Boolean((activeJob && (!minimized || !canMinimize)) || readyId || paused || visibleError || importStatus || globalSubmitting);
  const showMinimizedPill = Boolean(canMinimize && minimized);
  const retryInSheet = Boolean(selectedFiles.length > 0 || (textSubmitFailed && showText));
  const ConfigIcon = configOpen ? ChevronUp : ChevronDown;
  const effectiveDetailScale: MockScale = mockSource === 'mock-material' && scale === 'match' ? 'material' : scale;
  const customDetail = effectiveDetailScale === 'custom'
    ? (customQuestionCount.trim() ? `${customQuestionCount.trim()} 题` : (customSpec.trim() ? '自定义标准' : '自定义'))
    : scaleLabels[effectiveDetailScale];

  return (
    <>
      <Animated.View layout={layout}>
        <Animated.View key={showExpandedStatus ? 'status' : 'paper'} entering={entering}>
          {showExpandedStatus ? (
            <View className="gap-3">
              {activeJob && (
                <PipelineProgressCard
                  job={job}
                  isMock={activeJob.mode === 'mock-material' || activeJob.mode === 'mock-paper'}
                  paused={paused}
                  onMinimize={canMinimize ? () => setMinimized(true) : undefined}
                  onDismiss={activeJob && !readyId && !paused ? confirmDismissJob : undefined}
                  onStart={readyId ? () => {
                    router.push({ pathname: '/paper/[slug]', params: { slug: readyId, start: '1' } });
                    reset();
                  } : undefined}
                />
              )}
              {!!importMessage && <Text accessibilityLiveRegion="polite" className="text-sm text-text-secondary">{importMessage}</Text>}
              {!activeJob && !importMessage && globalSubmitting && (
                <View className="flex-row items-center gap-2.5 rounded-2xl bg-surface-subtle px-3.5 py-2.5">
                  <ActivityIndicator size="small" color={colors.blueAccent} />
                  <Text accessibilityLiveRegion="polite" className="text-sm text-text-secondary">正在启动生成任务…</Text>
                </View>
              )}
              {reconnecting && (
                <Text accessibilityLiveRegion="polite" className="text-sm text-orange-text">网络波动，正在自动重连…</Text>
              )}
              {!!visibleError && <Text accessibilityRole="alert" className="text-sm text-red-text">{visibleError}</Text>}
              {retryInSheet && !busy && !activeJob && (
                <Button variant="outline" className="rounded-full" onPress={() => setOpen(true)}><Text>重试</Text></Button>
              )}
              {paused && (
                <View className="flex-row flex-wrap gap-2">
                  <Button disabled={disabled} variant="secondary" onPress={() => {
                    if (submitting.current) return;
                    setError('');
                    setPaused(false);
                  }}><Text>重新查询</Text></Button>
                  <Button disabled={disabled} variant="destructive" onPress={() => void dismissJob()}><Text>从本机移除</Text></Button>
                </View>
              )}
              {visibleError && !activeJob && !retryInSheet && !busy && (
                <Button variant="outline" className="rounded-full" onPress={() => setOpen(true)}><Text>打开制卷工坊</Text></Button>
              )}
            </View>
          ) : (
            <View>
              {showMinimizedPill && activeJob && (
                <View
                  style={[styles.minimizedPill, {
                    backgroundColor: colors.surface,
                    borderColor: colors.glassBorder,
                  }]}
                >
                  <PressableScale
                    accessibilityLabel="后台进行中，点击展开进度"
                    onPress={() => setMinimized(false)}
                    style={styles.minimizedMain}
                  >
                    {!reconnecting && !readyId && job?.status !== 'failed' ? (
                      <ActivityIndicator size="small" color={colors.blueAccent} />
                    ) : (
                      <ScanLine size={15} color={reconnecting ? colors.orange : colors.blueAccent} />
                    )}
                    <Text className="min-w-0 flex-1 text-xs font-medium text-ink" numberOfLines={1}>
                      {reconnecting
                        ? '网络波动，正在重连…'
                        : (job?.liveActivity || `后台进行中 · ${activeJob.fileName}`)}
                    </Text>
                    <Text className="text-xs font-semibold text-blue-text tabular-nums">
                      {Math.round(job?.progressPercent ?? 0)}%
                    </Text>
                  </PressableScale>
                  <PressableScale
                    accessibilityLabel="取消进度跟踪"
                    hitSlop={6}
                    disabled={disabled}
                    onPress={confirmDismissJob}
                    style={styles.minimizedClose}
                  >
                    <X size={14} color={colors.textSecondary} />
                  </PressableScale>
                </View>
              )}
              {children}
            </View>
          )}
        </Animated.View>
      </Animated.View>

      <DragSheet visible={open && focused} title="制卷工坊" height={580} allowExpand onClose={close} onDismiss={finishClose}>
        <ScrollView ref={sheetScroll} style={styles.scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={styles.sheetContent} onContentSizeChange={() => {
            if (!showText || !revealNewDraft.current) return;
            revealNewDraft.current = false;
            revealTextForm();
          }}>
          <WorkshopOrb active={open && focused} />
          <SegmentedControl options={workshopModes} value={workMode} onChange={onWorkModeChange} disabled={disabled || !!activeJob} />
          {!!activeJob && !readyId && (
            <View className="flex-row items-center justify-between gap-2">
              <Text className="min-w-0 flex-1 text-sm text-text-secondary">当前有试卷任务，请先处理该任务</Text>
              <Button variant="ghost" size="xs" disabled={disabled} onPress={confirmDismissJob}>
                <Text className="text-xs text-red-text">取消跟踪</Text>
              </Button>
            </View>
          )}
          {!!readyId && (
            <Button className="rounded-full" onPress={() => {
              close();
              router.push({ pathname: '/paper/[slug]', params: { slug: readyId, start: '1' } });
              reset();
            }}><Text>开始答题</Text></Button>
          )}
          {!activeJob && (
            <Animated.View layout={layout} style={styles.controls}>
              {workMode === 'mock' && (
                <Animated.View layout={layout} style={styles.controls}>
                  <View className="flex-row gap-1.5" accessibilityRole="radiogroup" aria-label="模拟卷来源">
                    {([
                      { key: 'mock-material', label: '学习资料', Icon: BookOpen },
                      { key: 'mock-paper', label: '往年真题', Icon: FileText },
                      { key: 'existing-paper', label: '站内试卷', Icon: Library },
                    ] as const).map(({ key, label, Icon }) => {
                      const selected = mockSource === key;
                      return (
                        <MockChoice
                          key={key}
                          label={label}
                          selected={selected}
                          disabled={disabled}
                          icon={<Icon size={13} color={selected ? colors.blueText : colors.textSecondary} />}
                          onPress={() => {
                            setMockSource(key);
                            if (key === 'mock-material' && scale === 'match') setScale('material');
                            if (key === 'mock-paper' && scale === 'material') setScale('match');
                            if (key === 'existing-paper') setShowText(false);
                          }}
                        />
                      );
                    })}
                  </View>
                  {mockSource !== 'existing-paper' ? (
                    <Animated.View layout={layout}>
                      <DirectoryRow label="出题参数" detail={`${difficultyLabels[difficulty]} · ${customDetail}`}
                        expanded={configOpen} disabled={disabled} onPress={() => {
                          if (configOpen) Keyboard.dismiss();
                          setConfigOpen(!configOpen);
                        }} disclosure={<ConfigIcon size={15} color={colors.textMuted} />} />
                      {configOpen && (
                        <Animated.View entering={entering} exiting={exiting} style={styles.config}>
                          <MockConfigControls
                            difficulty={difficulty}
                            onDifficultyChange={setDifficulty}
                            scale={scale}
                            onScaleChange={setScale}
                            allowMatch={mockSource === 'mock-paper'}
                            allowMaterial
                            customQuestionCount={customQuestionCount}
                            onCustomQuestionCountChange={setCustomQuestionCount}
                            customSpec={customSpec}
                            onCustomSpecChange={setCustomSpec}
                            disabled={disabled}
                          />
                          {focusNoteExpanded || focusNote ? (
                            <MockFocusNoteInput
                              value={focusNote}
                              onChangeText={setFocusNote}
                              editable={!disabled}
                              autoFocus={focusNoteExpanded}
                              onBlur={() => setFocusNoteExpanded(false)}
                            />
                          ) : (
                            <Button
                              variant="ghost"
                              size="xs"
                              className="min-h-7 self-start px-1 py-0.5"
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              accessibilityState={{ expanded: false }}
                              disabled={disabled}
                              onPress={() => setFocusNoteExpanded(true)}
                            >
                              <Text className="text-xs text-text-secondary">+ 补充要求</Text>
                            </Button>
                          )}
                        </Animated.View>
                      )}
                    </Animated.View>
                  ) : (
                    <Button className="min-h-12 rounded-full" disabled={disabled} onPress={() => {
                      openMockAfterDismiss.current = true;
                      close();
                    }}><Text>选择站内试卷并生成</Text></Button>
                  )}
                </Animated.View>
              )}
              {!(workMode === 'mock' && mockSource === 'existing-paper') && (
                <Animated.View layout={layout} style={styles.controls}>
                  <View className="flex-row gap-2">
                    <ImportButton Icon={FileUp} title="导入文件" detail="支持多选"
                      disabled={disabled || selecting} onPress={() => chooseImport('file')} />
                    <ImportButton Icon={ClipboardPaste} title="粘贴文本" expanded={showText}
                      disabled={disabled || selecting} onPress={() => {
                        if (showText) Keyboard.dismiss();
                        revealNewDraft.current = !showText;
                        setShowText(!showText);
                      }} />
                  </View>
                  <View className="flex-row gap-2">
                    <ImportButton Icon={Camera} title="拍照识题" detail="支持连拍" disabled={disabled || selecting} onPress={() => chooseImport('camera')} />
                    <ImportButton Icon={Images} title="相册选图" detail="支持多选" disabled={disabled || selecting} onPress={() => chooseImport('photos')} />
                  </View>
                  {selectedFiles.length > 0 && (
                    <View className="gap-2 rounded-2xl border border-border bg-surface-subtle p-3">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="text-xs font-semibold text-ink">已选 {selectedFiles.length} 个文件</Text>
                        <View className="flex-row items-center gap-2">
                          <PressableScale disabled={disabled} onPress={() => chooseImport(lastPickKind)}
                            style={styles.queueMiniAction}>
                            <Text className="text-xs font-medium text-blue-text">
                              {lastPickKind === 'camera' ? '+ 继续拍照' : '+ 继续添加'}
                            </Text>
                          </PressableScale>
                          <PressableScale disabled={disabled} onPress={() => setSelectedFiles([])}
                            style={styles.queueMiniAction}>
                            <Text className="text-xs text-text-secondary">清空</Text>
                          </PressableScale>
                        </View>
                      </View>
                      <View className="gap-1.5">
                        {selectedFiles.map((file, index) => (
                          <View key={file.uri} className="flex-row items-center gap-2 rounded-xl bg-surface px-2.5 py-1.5">
                            {isImagePickedFile(file) ? (
                              <Image source={{ uri: file.uri }} style={styles.queueThumb} contentFit="cover" />
                            ) : (
                              <View style={[styles.queueThumb, { backgroundColor: colors.blueSoft }]}>
                                <FileText size={15} color={colors.blueText} />
                              </View>
                            )}
                            <Text className="text-xs font-semibold text-blue-text tabular-nums">#{index + 1}</Text>
                            <Text className="min-w-0 flex-1 text-xs text-ink" numberOfLines={1}>{file.name}</Text>
                            <PressableScale
                              accessibilityLabel={`移除 ${file.name}`}
                              hitSlop={6}
                              disabled={disabled}
                              onPress={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== index))}
                              style={styles.queueRemove}
                            >
                              <X size={14} color={colors.textSecondary} />
                            </PressableScale>
                          </View>
                        ))}
                      </View>
                      {!!error && !busy && (
                        <Text accessibilityRole="alert" className="text-xs text-red-text">{error}</Text>
                      )}
                      <Button className="rounded-full" disabled={disabled || selecting} onPress={() => sendSelectedFiles()}>
                        <Text>{workMode === 'mock' ? `生成模拟卷（${selectedFiles.length}）` : `开始转录（${selectedFiles.length}）`}</Text>
                      </Button>
                    </View>
                  )}
                  {!!importMessage && (
                    <Text accessibilityLiveRegion="polite" className="text-sm text-text-secondary">{importMessage}</Text>
                  )}
                </Animated.View>
              )}
              {showText && !(workMode === 'mock' && mockSource === 'existing-paper') && (
                <Animated.View layout={layout} entering={entering} exiting={exiting}>
                  <View className="gap-2">
                    <Input
                      accessibilityLabel={workMode === 'mock' ? '学习资料或真题文本' : '试卷文本'}
                      placeholder={workMode === 'mock'
                        ? (mockSource === 'mock-material' ? '在此粘贴学习资料、笔记或复习要点' : '在此粘贴往年真题文本')
                        : '在此粘贴试卷文本'}
                      value={draft}
                      onChangeText={setDraft}
                      onFocus={() => {
                        textFocused.current = true;
                        if (Keyboard.isVisible()) revealTextForm();
                      }}
                      onBlur={() => { textFocused.current = false; }}
                      editable={!disabled}
                      multiline
                      textAlignVertical="top"
                      className="min-h-28 max-h-40 bg-surface-subtle"
                    />
                    {textSubmitFailed && <Text accessibilityRole="alert" className="text-sm text-red-text">{error}</Text>}
                    <View className="flex-row items-center gap-2">
                      <Button variant="ghost" size="sm" disabled={disabled || !draft} onPress={() => setDraft('')}>
                        <Text className="text-xs text-text-secondary">清空文本</Text>
                      </Button>
                      <Button className="flex-1" disabled={disabled || !draft.trim()} onPress={sendText}>
                        <Text>{textSubmitFailed ? '重试' : workMode === 'mock' ? '生成模拟卷' : '生成交互试卷'}</Text>
                      </Button>
                    </View>
                  </View>
                </Animated.View>
              )}
              {!!visibleError && !retryInSheet && (
                <Text accessibilityRole="alert" className="text-sm text-red-text">{visibleError}</Text>
              )}
            </Animated.View>
          )}
        </ScrollView>
      </DragSheet>
      <MockPaperSheet visible={mockSheetOpen} onClose={() => setMockSheetOpen(false)} />
    </>
  );
}

const orb = require('@/assets/brand3d/b02-orb.jpg');

function WorkshopOrb({ active }: { active: boolean }) {
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  const float = useSharedValue(0);
  useEffect(() => {
    if (!active || reduced) return;
    float.set(0);
    float.set(withRepeat(withTiming(-4, { duration: 2200, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(float);
  }, [active, float, reduced]);
  const orbMotion = useAnimatedStyle(() => ({ transform: [{ translateY: reduced ? 0 : float.get() }] }));
  const haloMotion = useAnimatedStyle(() => ({
    opacity: reduced ? 0.36 : 0.36 - float.get() * 0.05,
    transform: [{ scale: reduced ? 1 : 1 - float.get() * 0.025 }],
  }));

  return (
    <View accessible={false} aria-hidden style={styles.orbPosition}>
      <Animated.View style={[styles.halo, { backgroundColor: colors.blueSurface }, haloMotion]} />
      <Animated.View style={[styles.orbFrame, orbMotion]}>
        <Image source={orb} contentFit="cover" style={styles.orb} />
        {isDark && <View pointerEvents="none" style={styles.orbDarkScrim} />}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  sheetContent: { gap: 14, paddingHorizontal: 24, paddingBottom: 24 },
  controls: { gap: 10 },
  config: { gap: 8, paddingVertical: 10 },
  orbPosition: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center', width: 94, height: 94 },
  orbFrame: { width: 84, height: 84, borderRadius: 42, overflow: 'hidden' },
  orb: { width: 124, height: 124, marginLeft: -20, marginTop: -20 },
  orbDarkScrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10, 14, 24, 0.22)' },
  halo: { position: 'absolute', width: 90, height: 90, borderRadius: 999 },
  minimizedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 12,
    paddingRight: 8,
    minHeight: 38,
    marginBottom: 12,
  },
  minimizedMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  minimizedClose: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  queueMiniAction: {
    minHeight: 28,
    paddingHorizontal: 6,
    justifyContent: 'center',
  },
  queueThumb: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  queueRemove: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
});

function ImportButton({ Icon, title, detail, onPress, expanded, disabled }: {
  Icon: LucideIcon;
  title: string;
  detail?: string;
  onPress: () => void;
  expanded?: boolean;
  disabled: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Button
      variant="ghost"
      disabled={disabled}
      aria-expanded={expanded}
      onPress={onPress}
      className={'min-h-16 min-w-0 flex-1 justify-start gap-2 rounded-2xl px-3 py-2.5 ' + (expanded ? 'bg-blue-soft' : 'bg-surface-subtle')}>
      <Icon color={colors.textSecondary} size={18} />
      <View className="min-w-0 flex-1">
        <Text className="text-sm leading-5 font-medium text-ink">{title}</Text>
        {detail && <Text className="text-xs text-text-secondary">{detail}</Text>}
      </View>
    </Button>
  );
}
