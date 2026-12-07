import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, Ellipsis, Share2 } from 'lucide-react-native';
import { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Alert, Keyboard, Platform, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BASE_URL, fetchPaperDetail, type PaperSummary, type SamplePaper } from '@/api/tpaper';
import { AppIcon } from '@/components/apple/AppIcon';
import { GlassSurface } from '@/components/apple/GlassSurface';
import { getAnsweredChoiceScore } from '@/components/exam/choice-answers';
import { ExamPortal } from '@/components/exam/ExamPortal';
import {
  buildSnapshotFromHistoryEntry,
  ExamReportSheet,
  historyEntryKey,
  pickLatestHistoryEntry,
  type HistoryStreakSample,
} from '@/components/exam/ExamReportSheet';
import { NativeExamRunner, type ExamMode } from '@/components/exam/NativeExamRunner';
import { MockPaperSheet } from '@/components/MockPaperSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { useAuth } from '@/context/AuthProvider';
import { detectWeakTypeStreaks, type ExamReportSnapshot } from '@/lib/exam-report';
import type { CanonicalExamAiDiagnosis } from '@/lib/progress-codec';
import { pullPaperProgressFromCloud, schedulePushPaperProgress } from '@/lib/progress-sync';
import { recordLocalCheckinToday } from '@/storage/checkin-helper';
import {
  ExamStorageLimitError,
  getCachedPaperSync,
  getResumeQuestionIndex,
  listStoredExamRecords,
  loadExamState,
  recordRecentPaper,
  saveExamState,
  saveLastStudiedPaper,
  type ExamHistoryEntry,
  type ExamProgress,
  type ExamState,
  type NativeSession,
} from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

type RunnerEntry = { index: number; mode?: ExamMode; reviewIds?: number[]; reviewKind?: 'wrong' | 'starred'; overview?: boolean };
const sampleIds = new Set(['calculus-midterm', 'njupt-physics-exam', 'os-exam-b', 'physics-mechanics']);
const pendingWrites = new Map<string, Promise<void>>();
const enrichmentTimeoutMs = 120_000;

export default function PaperRoute() {
  const { slug, mode, start, resume, review, starred, report, reportIndex } = useLocalSearchParams<{
    slug: string; mode?: string; start?: string; resume?: string; review?: string; starred?: string;
    report?: string; reportIndex?: string;
  }>();
  const directMode = start === '1' || resume === '1' ? (mode === 'exam' ? 'exam' : 'practice') : undefined;
  const directReview = review === '1';
  const directStarred = starred === '1';
  return (
    <PaperScreen
      key={`${slug}:${directReview ? 'review' : directStarred ? 'starred' : directMode ?? ''}:${report ?? ''}:${reportIndex ?? ''}`}
      slug={slug}
      directMode={directMode}
      directReview={directReview}
      directStarred={directStarred}
      reportParam={report}
      reportIndexParam={reportIndex}
    />
  );
}

function PaperScreen({
  slug, directMode, directReview, directStarred, reportParam, reportIndexParam,
}: {
  slug?: string; directMode?: ExamMode; directReview: boolean; directStarred: boolean;
  reportParam?: string; reportIndexParam?: string;
}) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { showToast } = useToast();
  const { authedFetch, session: authSession } = useAuth();
  const authUserId = authSession?.user.id;
  const [runner, setRunner] = useState<RunnerEntry>();
  const [paper, setPaper] = useState<SamplePaper | undefined>(() => (slug ? getCachedPaperSync(slug) ?? undefined : undefined));
  const [examState, setExamState] = useState<ExamState>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [portalMenuOpen, setPortalMenuOpen] = useState(false);
  const [mockState, setMockState] = useState<{ open: boolean; scope: 'all' | 'wrong'; wrongIds?: number[] }>({
    open: false,
    scope: 'all',
  });
  const [otherHistories, setOtherHistories] = useState<HistoryStreakSample[]>([]);
  const [reportModal, setReportModal] = useState<{
    open: boolean;
    entry: ExamHistoryEntry;
    snapshot: ExamReportSnapshot;
    answerMap?: Record<number, string>;
  } | null>(null);
  const [externalJump, setExternalJump] = useState<{
    index: number;
    mode?: ExamMode;
    reviewing?: boolean;
    nonce: number;
  } | undefined>(undefined);
  const pendingReportAction = useRef<(() => void) | null>(null);
  const jumpNonce = useRef(0);
  const [sharing, setSharing] = useState(false);
  const shareInFlight = useRef(false);
  const latestState = useRef<ExamState | undefined>(undefined);
  const locallyModified = useRef(false);
  const committingExam = useRef(false);
  const deferredSave = useRef<{ timer: ReturnType<typeof setTimeout>; paperId: string; state: ExamState } | null>(null);

  const openRunner = useCallback((loaded: SamplePaper, entry: RunnerEntry) => {
    if (!slug || !loaded.questions.length) return;
    setRunner(entry);
    void saveLastStudiedPaper({ ...summarizePaper(loaded), id: slug })
      .catch(() => showToast('无法保存最近学习记录', 'error'));
  }, [showToast, slug]);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    const restore = async () => {
      await pendingWrites.get(slug);
      return loadExamState(slug);
    };
    void Promise.all([fetchPaperDetail(slug), restore()]).then(([{ paper: loaded }, saved]) => {
      if (!active) return;
      latestState.current = saved;
      setExamState(saved);
      setPaper(loaded);
      if (directReview) {
        const wrong = new Set(saved.progress.wrongIds);
        const reviewIds = loaded.questions.filter((question) => !question.answerUnconfirmed && wrong.has(question.id)).map(({ id }) => id);
        if (reviewIds.length > 0) {
          openRunner(loaded, { index: loaded.questions.findIndex(({ id }) => id === reviewIds[0]), reviewIds, reviewKind: 'wrong' });
        }
      } else if (directStarred) {
        const starredSet = new Set(saved.progress.starred);
        const reviewIds = loaded.questions.filter((question) => starredSet.has(question.id)).map(({ id }) => id);
        if (reviewIds.length > 0) {
          openRunner(loaded, { index: loaded.questions.findIndex(({ id }) => id === reviewIds[0]), reviewIds, reviewKind: 'starred' });
        }
      } else if (directMode) {
        const { progress, session } = saved;
        const index = directMode === 'exam'
          ? getResumeQuestionIndex(loaded.questions, session.exam?.lastQuestionId, session.exam?.answers ?? {})
          : getResumeQuestionIndex(loaded.questions, progress.lastPracticeQuestionId, progress.answers);
        openRunner(loaded, { index, mode: directMode });
      }
      if (reportParam === 'latest' || (reportIndexParam !== undefined && reportIndexParam !== '')) {
        let target: ExamHistoryEntry | null = null;
        if (reportParam === 'latest') {
          target = pickLatestHistoryEntry(saved.progress.history);
        } else if (reportIndexParam !== undefined) {
          const parsed = Number.parseInt(reportIndexParam, 10);
          target = Number.isInteger(parsed) && parsed >= 0 && parsed < saved.progress.history.length
            ? saved.progress.history[parsed]
            : pickLatestHistoryEntry(saved.progress.history);
        }
        if (target) {
          const useExamLive = target.mode !== 'practice' && Boolean(saved.session.exam?.result);
          const live = useExamLive && saved.session.exam?.result
            ? { answers: saved.session.exam.answers, grades: saved.session.exam.result.grades, guessedIds: saved.progress.guessedIds }
            : { answers: saved.progress.answers, grades: saved.session.practiceGrades, guessedIds: saved.progress.guessedIds };
          const snapshot = buildSnapshotFromHistoryEntry(loaded, target, saved.progress.history, live);
          setReportModal({ open: true, entry: target, snapshot, answerMap: live.answers });
        } else {
          showToast('暂无可查看的诊断报告', 'info');
        }
      }
      void recordRecentPaper(summarizePaper(loaded)).catch(() => showToast('无法保存最近打开记录', 'error'));
      if (authUserId) {
        void pullPaperProgressFromCloud(authedFetch, authUserId, slug).then((synced) => {
          if (!active || !synced || locallyModified.current || committingExam.current) return;
          latestState.current = synced;
          setExamState(synced);
        }).catch(() => {});
      }
    }, (failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : '加载试卷失败，请重试');
    });
    return () => { active = false; };
  }, [attempt, authUserId, authedFetch, directMode, directReview, directStarred, openRunner, reportIndexParam, reportParam, showToast, slug]);

  const enriching = paper?.enriching;
  useEffect(() => {
    if (!slug) return;
    let active = true;
    void listStoredExamRecords().then((records) => {
      if (!active) return;
      const samples: HistoryStreakSample[] = [];
      for (const item of records) {
        if (item.paperId === slug) continue;
        for (const entry of item.record.history) {
          if (entry.typeStats) samples.push({ date: entry.date, typeStats: entry.typeStats });
        }
      }
      setOtherHistories(samples);
    }).catch(() => {});
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    if (!slug || !enriching) return;
    let active = true;
    let inFlight = false;
    const deadline = Date.now() + enrichmentTimeoutMs;

    const interval = setInterval(async () => {
      if (!active || inFlight || Date.now() >= deadline) return;
      inFlight = true;
      try {
        const { paper: loaded } = await fetchPaperDetail(slug, { forceRefresh: true });
        if (!active || Date.now() >= deadline) return;
        setPaper(loaded);
        if (!loaded.enriching) stop();
      } catch {
        // Keep the current paper and retry on the next tick.
      } finally {
        inFlight = false;
      }
    }, 4_000);
    const timeout = setTimeout(stop, enrichmentTimeoutMs);

    function stop() {
      active = false;
      clearInterval(interval);
      clearTimeout(timeout);
    }

    return stop;
  }, [enriching, slug]);

  const queueSave = useCallback((paperId: string, state: ExamState, options?: { immediate?: boolean }) => {
    const write = (pendingWrites.get(paperId) ?? Promise.resolve())
      .then(() => saveExamState(paperId, state, { ownerUserId: authUserId }))
      .then(() => {
        if (authUserId) {
          schedulePushPaperProgress(authedFetch, authUserId, paperId, state, { immediate: options?.immediate });
        }
      });
    const pending = write.catch(() => undefined);
    pendingWrites.set(paperId, pending);
    void pending.then(() => { if (pendingWrites.get(paperId) === pending) pendingWrites.delete(paperId); });
    return write;
  }, [authUserId, authedFetch]);

  const clearDeferredSave = useCallback(() => {
    const pending = deferredSave.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    deferredSave.current = null;
  }, []);

  const flushDeferredSave = useCallback((immediate = false) => {
    const pending = deferredSave.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    deferredSave.current = null;
    void queueSave(pending.paperId, pending.state, { immediate }).catch((failure: unknown) =>
      showToast(failure instanceof ExamStorageLimitError ? failure.message : '答题进度保存失败', 'error'));
  }, [queueSave, showToast]);

  useEffect(() => () => flushDeferredSave(true), [flushDeferredSave]);

  const exitRunner = useCallback(() => {
    if (committingExam.current) return true;
    flushDeferredSave(true);
    if (authUserId && slug && latestState.current) {
      schedulePushPaperProgress(authedFetch, authUserId, slug, latestState.current, { immediate: true });
    }
    if (runner) {
      Keyboard.dismiss();
      setRunner(undefined);
      return true;
    }
    return false;
  }, [authUserId, authedFetch, flushDeferredSave, runner, slug]);

  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', exitRunner);
    return () => subscription.remove();
  }, [exitRunner]));

  const updateExamState = useCallback((update: (previous: ExamState) => ExamState, options?: { defer?: boolean }) => {
    const current = latestState.current;
    if (!slug || !current || committingExam.current) return;
    const next = update(current);
    if (next === current) return;
    locallyModified.current = true;
    latestState.current = next;
    setExamState(next);
    clearDeferredSave();
    const answeredSomething = next.progress.answers !== current.progress.answers
      || next.session.exam?.answers !== current.session.exam?.answers;
    if (options?.defer) {
      const timer = setTimeout(() => {
        if (deferredSave.current?.timer === timer) deferredSave.current = null;
        void queueSave(slug, next).catch((failure: unknown) =>
          showToast(failure instanceof ExamStorageLimitError ? failure.message : '答题进度保存失败', 'error'));
        if (answeredSomething) void recordLocalCheckinToday(authUserId).catch(() => {});
      }, 350);
      deferredSave.current = { timer, paperId: slug, state: next };
      return;
    }
    void queueSave(slug, next).catch((failure: unknown) =>
      showToast(failure instanceof ExamStorageLimitError ? failure.message : '答题进度保存失败', 'error'));
    if (answeredSomething) void recordLocalCheckinToday(authUserId).catch(() => {});
  }, [authUserId, clearDeferredSave, queueSave, showToast, slug]);

  const updateProgress = useCallback((update: (previous: ExamProgress) => ExamProgress, options?: { defer?: boolean }) => {
    updateExamState((current) => {
      const progress = update(current.progress);
      return progress === current.progress ? current : { ...current, progress };
    }, options);
  }, [updateExamState]);

  const updateSession = useCallback((update: (previous: NativeSession) => NativeSession, options?: { defer?: boolean }) => {
    updateExamState((current) => {
      const session = update(current.session);
      return session === current.session ? current : { ...current, session };
    }, options);
  }, [updateExamState]);

  const commitExamState = useCallback(async (update: (previous: ExamState) => ExamState) => {
    const current = latestState.current;
    if (!slug || !current || committingExam.current) throw new Error('成绩暂时无法保存，请重试');
    committingExam.current = true;
    locallyModified.current = true;
    clearDeferredSave();
    try {
      const next = update(current);
      await queueSave(slug, next, { immediate: true }).catch((failure: unknown) => {
        if (failure instanceof ExamStorageLimitError) throw failure;
        throw new Error('成绩保存失败，请重试');
      });
      latestState.current = next;
      setExamState(next);
      void recordLocalCheckinToday(authUserId).catch(() => {});
    } finally {
      committingExam.current = false;
    }
  }, [authUserId, clearDeferredSave, queueSave, slug]);

  async function shareLink() {
    if (!paper || !slug || shareInFlight.current) return;
    const url = `${BASE_URL}/p/${encodeURIComponent(slug)}`;
    shareInFlight.current = true;
    setSharing(true);
    try {
      if (Platform.OS === 'web') {
        if (navigator.share) {
          try {
            await navigator.share({ title: paper.title, url });
            showToast('已分享试卷链接', 'success');
            return;
          } catch (failure) {
            if (failure instanceof Error && failure.name === 'AbortError') return;
          }
        }
        await navigator.clipboard.writeText(url);
        showToast('试卷链接已复制', 'success');
      } else {
        // Android uses the message as the share payload. iOS supports a separate URL.
        await Share.share({ message: Platform.OS === 'ios' ? paper.title : `${paper.title}\n${url}`, url });
      }
    } catch {
      showToast('分享试卷链接失败，请重试', 'error');
    } finally {
      shareInFlight.current = false;
      setSharing(false);
    }
  }

  const progress = examState?.progress;
  const session = examState?.session;
  const wrongIds = useMemo(() => {
    const next = new Set(progress?.wrongIds);
    paper?.questions.forEach((question) => {
      if (question.answerUnconfirmed) next.delete(question.id);
    });
    return next;
  }, [paper, progress?.wrongIds]);
  const wrongIdList = useMemo(() => [...wrongIds], [wrongIds]);
  const reviewIndex = useMemo(
    () => paper?.questions.findIndex((question) => wrongIds.has(question.id)) ?? -1,
    [paper, wrongIds],
  );
  const starredIds = useMemo(() => new Set(progress?.starred), [progress?.starred]);
  const starredIdList = useMemo(
    () => (paper ? paper.questions.filter((question) => starredIds.has(question.id)).map(({ id }) => id) : []),
    [paper, starredIds],
  );
  const starredIndex = useMemo(
    () => (paper ? paper.questions.findIndex((question) => starredIds.has(question.id)) : -1),
    [paper, starredIds],
  );
  const practiceIndex = paper && progress
    ? getResumeQuestionIndex(paper.questions, progress.lastPracticeQuestionId, progress.answers)
    : 0;
  const exam = session?.exam;
  const choice = useMemo(() => paper && progress
    ? getAnsweredChoiceScore(paper.questions, progress.answers)
    : { score: 0, max: 0 }, [paper, progress]);
  const answeredCount = useMemo(
    () => (paper && progress ? paper.questions.filter((question) => progress.answers[question.id]?.trim()).length : 0),
    [paper, progress],
  );
  const wrongCount = useMemo(
    () => (paper ? paper.questions.filter((question) => wrongIds.has(question.id)).length : 0),
    [paper, wrongIds],
  );
  const resolvedWrongCount = progress?.resolvedWrongIds?.length ?? 0;
  const starredCount = starredIdList.length;
  const allHistories = useMemo<HistoryStreakSample[]>(() => {
    const current = (progress?.history ?? []).map((entry) => ({ date: entry.date, typeStats: entry.typeStats }));
    return [...otherHistories, ...current];
  }, [otherHistories, progress?.history]);

  const handleOpenReport = useCallback((
    entry: ExamHistoryEntry,
    snapshot: ExamReportSnapshot,
    answerMap?: Record<number, string>,
  ) => {
    setReportModal({ open: true, entry, snapshot, answerMap });
  }, []);

  const closeReport = useCallback(() => {
    setReportModal((prev) => (prev ? { ...prev, open: false } : null));
  }, []);

  const finishReportDismiss = useCallback(() => {
    const action = pendingReportAction.current;
    pendingReportAction.current = null;
    setReportModal((prev) => (prev?.open ? prev : null));
    action?.();
  }, []);

  const runAfterReportClose = useCallback((action: () => void) => {
    pendingReportAction.current = action;
    closeReport();
  }, [closeReport]);

  const handleJumpFromReport = useCallback((questionId: number) => {
    if (!paper) return;
    const targetIndex = paper.questions.findIndex((q) => q.id === questionId);
    if (targetIndex < 0) return;
    const entryMode = reportModal?.entry.mode ?? 'practice';
    runAfterReportClose(() => {
      if (runner) {
        jumpNonce.current += 1;
        setExternalJump({ index: targetIndex, reviewing: false, nonce: jumpNonce.current });
      } else {
        openRunner(paper, { index: targetIndex, mode: entryMode });
      }
    });
  }, [openRunner, paper, reportModal?.entry.mode, runAfterReportClose, runner]);

  const handleReviewWrongFromReport = useCallback((targetWrongIds: number[]) => {
    if (!paper || targetWrongIds.length === 0) return;
    const idSet = new Set(targetWrongIds);
    const validIds = paper.questions.filter((q) => !q.answerUnconfirmed && idSet.has(q.id)).map((q) => q.id);
    if (validIds.length === 0) return;
    const firstIndex = paper.questions.findIndex((q) => q.id === validIds[0]);
    runAfterReportClose(() => {
      if (runner) {
        setRunner({ index: firstIndex, mode: 'practice', reviewIds: validIds, reviewKind: 'wrong' });
        jumpNonce.current += 1;
        setExternalJump({ index: firstIndex, mode: 'practice', reviewing: true, nonce: jumpNonce.current });
      } else {
        openRunner(paper, { index: firstIndex, mode: 'practice', reviewIds: validIds, reviewKind: 'wrong' });
      }
    });
  }, [openRunner, paper, runAfterReportClose, runner]);

  const handleGenerateWrongMock = useCallback((targetWrongIds: number[]) => {
    const ids = targetWrongIds.length > 0 ? targetWrongIds : wrongIdList;
    runAfterReportClose(() => {
      setMockState({ open: true, scope: ids.length > 0 ? 'wrong' : 'all', wrongIds: ids });
    });
  }, [runAfterReportClose, wrongIdList]);

  const handleRestartExamFromReport = useCallback(() => {
    if (!paper || paper.questions.length === 0) return;
    runAfterReportClose(() => {
      updateSession((current) => ({
        ...current,
        exam: { answers: {}, startedAt: Date.now(), lastQuestionId: paper.questions[0].id },
      }));
      if (runner) {
        setRunner({ index: 0, mode: 'exam' });
        jumpNonce.current += 1;
        setExternalJump({ index: 0, mode: 'exam', reviewing: false, nonce: jumpNonce.current });
      } else {
        openRunner(paper, { index: 0, mode: 'exam' });
      }
    });
  }, [openRunner, paper, runAfterReportClose, runner, updateSession]);

  const handleDiagnosisReady = useCallback((entry: ExamHistoryEntry, diagnosis: CanonicalExamAiDiagnosis) => {
    const key = historyEntryKey(entry);
    updateProgress((current) => {
      let changed = false;
      const nextHistory = current.history.map((item) => {
        if (historyEntryKey(item) !== key) return item;
        changed = true;
        return { ...item, aiDiagnosis: diagnosis };
      });
      if (!changed) return current;
      return { ...current, history: nextHistory };
    });
    setReportModal((prev) => {
      if (!prev || historyEntryKey(prev.entry) !== key) return prev;
      return { ...prev, entry: { ...prev.entry, aiDiagnosis: diagnosis } };
    });
    if (authUserId && slug && latestState.current) {
      schedulePushPaperProgress(authedFetch, authUserId, slug, latestState.current, { immediate: true });
    }
  }, [authUserId, authedFetch, slug, updateProgress]);

  const activeReportEntry = useMemo(() => {
    if (!reportModal) return null;
    const key = historyEntryKey(reportModal.entry);
    return progress?.history.find((item) => historyEntryKey(item) === key) ?? reportModal.entry;
  }, [progress?.history, reportModal]);

  const activeReportSnapshot = useMemo(() => {
    if (!reportModal) return null;
    const mergedHistories = reportModal.entry.typeStats
      && !allHistories.some((item) => item.date === reportModal.entry.date)
      ? [...allHistories, { date: reportModal.entry.date, typeStats: reportModal.entry.typeStats }]
      : allHistories;
    return {
      ...reportModal.snapshot,
      weakTypeStreaks: detectWeakTypeStreaks(mergedHistories),
    };
  }, [allHistories, reportModal]);

  const handleResetProgress = useCallback(() => {
    const applyReset = () => {
      updateExamState((current) => ({
        progress: {
          ...current.progress,
          answers: {},
          pendingMultipleChoices: undefined,
          lastPracticeQuestionId: undefined,
        },
        session: {
          ...current.session,
          practiceGrades: undefined,
        },
      }));
      showToast('已重置刷题进度', 'success');
    };
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm('确定要重置本卷刷题进度吗？将清空当前作答与批改记录，保留错题本、收藏和历史模拟考成绩。')) {
        applyReset();
      }
      return;
    }
    Alert.alert(
      '重置刷题进度',
      '将清空本卷刷题作答与批改记录，保留错题本、收藏与历史模拟考成绩。',
      [
        { text: '取消', style: 'cancel' },
        { text: '确认重置', style: 'destructive', onPress: applyReset },
      ],
    );
  }, [showToast, updateExamState]);

  const showRunnerToolbar = !!runner || (!paper && !!directMode);
  const portalReady = !!paper && !!progress && !!session;

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
        <View style={[styles.toolbar, showRunnerToolbar && styles.runnerToolbar]}>
          <PressableScale accessibilityLabel="返回" style={styles.iconTouch} onPress={() => {
            if (exitRunner()) return;
            if (router.canGoBack()) router.back();
            else router.replace('/');
          }}>
            <GlassSurface
              glassStyle="regular"
              interactive
              fallbackColor={colors.surface}
              fallbackBorderColor={isDark ? colors.glassBorder : 'rgba(60, 60, 67, 0.10)'}
              style={styles.icon}>
              <AppIcon sf="chevron.left" fallback={ChevronLeft} size={20} weight="semibold" color={colors.ink} />
            </GlassSurface>
          </PressableScale>
          {showRunnerToolbar && <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>作答</Text>}
          {showRunnerToolbar ? (
            <PressableScale accessibilityLabel="分享试卷链接" style={styles.iconTouch}
              onPress={() => void shareLink()} disabled={!paper || sharing}>
              <GlassSurface
                glassStyle="regular"
                interactive
                fallbackColor={colors.surface}
                fallbackBorderColor={isDark ? colors.glassBorder : 'rgba(60, 60, 67, 0.10)'}
                style={styles.icon}>
                <AppIcon sf="square.and.arrow.up" fallback={Share2} size={17} color={paper && !sharing ? colors.ink : colors.textMuted} />
              </GlassSurface>
            </PressableScale>
          ) : portalReady && (
            <PressableScale accessibilityLabel="试卷更多操作" accessibilityState={{ expanded: portalMenuOpen }}
              style={styles.iconTouch} onPress={() => setPortalMenuOpen(true)}>
              <GlassSurface
                glassStyle="regular"
                interactive
                fallbackColor={colors.surface}
                fallbackBorderColor={isDark ? colors.glassBorder : 'rgba(60, 60, 67, 0.10)'}
                style={styles.icon}>
                <AppIcon sf="ellipsis" fallback={Ellipsis} size={19} color={colors.ink} />
              </GlassSurface>
            </PressableScale>
          )}
        </View>
        {!slug || error ? (
          <View style={styles.center}>
            <Text accessibilityRole="alert" style={styles.copy}>{error || '缺少试卷编号'}</Text>
            {slug && <PressableScale style={styles.icon} onPress={() => {
              setError('');
              setAttempt((value) => value + 1);
            }}><Text style={styles.retry}>重试</Text></PressableScale>}
          </View>
        ) : !paper || !progress || !session ? (
          <View accessible accessibilityLabel="加载试卷中" accessibilityState={{ busy: true }} style={styles.skeleton}>
            <View style={styles.skeletonBadge} />
            <View style={styles.skeletonTitle} />
            <View style={styles.skeletonLine} />
            {[0, 1, 2, 3].map((row) => <View key={row} style={styles.skeletonOption} />)}
          </View>
        ) : (
          runner && paper.questions.length > 0 ? (
            <NativeExamRunner
              paper={paper}
              progress={progress}
              session={session}
              initialIndex={runner.index}
              initialMode={runner.mode ?? 'practice'}
              reviewIds={runner.reviewIds}
              reviewKind={runner.reviewKind}
              openOverview={Boolean(runner.overview)}
              allHistories={allHistories}
              externalJump={externalJump}
              onOpenReport={handleOpenReport}
              onExit={exitRunner}
              updateProgress={updateProgress}
              updateSession={updateSession}
              updateExamState={updateExamState}
              commitExamState={commitExamState}
            />
          ) : (
            <ExamPortal
              paper={paper}
              answered={answeredCount}
              choiceScore={choice.score}
              choiceMax={choice.max}
              wrongCount={wrongCount}
              starredCount={starredCount}
              history={progress.history}
              resumeNumber={progress.lastPracticeQuestionId !== undefined || Object.values(progress.answers).some((answer) => answer.trim())
                ? practiceIndex + 1 : undefined}
              onStart={() => openRunner(paper, { index: practiceIndex })}
              examLabel={exam?.result ? '查看模拟考结果' : exam ? '继续模拟考' : '开始模拟考'}
              onExam={() => openRunner(paper, {
                index: getResumeQuestionIndex(paper.questions, exam?.lastQuestionId, exam?.answers ?? {}), mode: 'exam',
              })}
              onReview={() => { if (reviewIndex >= 0) openRunner(paper, { index: reviewIndex, reviewIds: wrongIdList, reviewKind: 'wrong' }); }}
              onStarredReview={() => { if (starredIndex >= 0) openRunner(paper, { index: starredIndex, reviewIds: starredIdList, reviewKind: 'starred' }); }}
              onResetProgress={handleResetProgress}
              onOverview={() => openRunner(paper, { index: practiceIndex, overview: true })}
              onSection={(index) => openRunner(paper, { index })}
              onMock={() => setMockState({ open: true, scope: 'all' })}
              onShare={() => void shareLink()}
              sharing={sharing}
              menuOpen={portalMenuOpen}
              onMenuOpenChange={setPortalMenuOpen}
            />
          )
        )}
      </SafeAreaView>
      {paper && (
        <ExamReportSheet
          visible={Boolean(reportModal?.open)}
          onClose={closeReport}
          onDismiss={finishReportDismiss}
          paper={paper}
          entry={activeReportEntry}
          snapshot={activeReportSnapshot}
          wrongCount={wrongCount}
          resolvedWrongCount={resolvedWrongCount}
          wrongAnswerMap={reportModal?.answerMap}
          onJumpToQuestion={handleJumpFromReport}
          onReviewWrong={handleReviewWrongFromReport}
          onGenerateWrongMock={handleGenerateWrongMock}
          onRestartExam={handleRestartExamFromReport}
          onDiagnosisReady={handleDiagnosisReady}
        />
      )}
      {paper && (
        <MockPaperSheet
          visible={mockState.open}
          onClose={() => setMockState((prev) => ({ ...prev, open: false }))}
          paper={paper}
          wrongIds={mockState.wrongIds ?? wrongIdList}
          initialScope={mockState.scope}
          navigateToWorkbench
        />
      )}
    </View>
  );
}

function summarizePaper({ id, title, subject, grade, durationMinutes, totalPoints, questions, school, accessTier, generationKind, sourcePaperId, difficulty }: SamplePaper): PaperSummary {
  return {
    id, title, subject, grade, durationMinutes, totalPoints, school, accessTier,
    questionCount: questions.length, isSample: sampleIds.has(id),
    ...(generationKind && { generationKind }),
    ...(sourcePaperId && { sourcePaperId }),
    ...(difficulty && { difficulty }),
  };
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  fill: { flex: 1 },
  toolbar: { width: '100%', maxWidth: 640, alignSelf: 'center', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 56, gap: 4, paddingHorizontal: 24 },
  runnerToolbar: { paddingHorizontal: 20 },
  title: { flex: 1, minWidth: 0, textAlign: 'center', color: colors.ink, fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  iconTouch: { width: 44, height: 44, minWidth: 44, minHeight: 44, borderRadius: 22 },
  icon: {
    width: 44, height: 44, borderRadius: 22, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10, padding: 16 },
  skeleton: { flex: 1, padding: 16, gap: 10 },
  skeletonBadge: { width: 72, height: 24, borderRadius: 6, backgroundColor: colors.blueSoft },
  skeletonTitle: { width: '88%', height: 22, borderRadius: 6, backgroundColor: colors.blueSurface },
  skeletonLine: { width: '62%', height: 14, marginBottom: 8, borderRadius: 5, backgroundColor: colors.surfaceSubtle },
  skeletonOption: { height: 49, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSubtle },
  copy: { color: colors.textSecondary, textAlign: 'center' },
  retry: { color: colors.blueAccent, fontWeight: '700' },
});
