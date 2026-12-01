import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Share2 } from 'lucide-react-native';
import { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BASE_URL, fetchPaperDetail, type PaperSummary, type SamplePaper } from '@/api/tpaper';
import { ExamPortal } from '@/components/exam/ExamPortal';
import { isCorrectChoice, NativeExamRunner, type ExamMode, type NativeSession } from '@/components/exam/NativeExamRunner';
import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { getResumeQuestionIndex, loadExamProgress, recordRecentPaper, saveExamProgress, saveLastStudiedPaper, type ExamProgress } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

type RunnerEntry = { index: number; mode?: ExamMode; reviewIds?: number[]; overview?: boolean };
const sampleIds = new Set(['calculus-midterm', 'njupt-physics-exam', 'os-exam-b', 'physics-mechanics']);
const pendingWrites = new Map<string, Promise<void>>();
const enrichmentTimeoutMs = 120_000;

export default function PaperRoute() {
  const { slug, mode, start, resume } = useLocalSearchParams<{ slug: string; mode?: string; start?: string; resume?: string }>();
  const directMode = start === '1' || resume === '1' ? (mode === 'exam' ? 'exam' : 'practice') : undefined;
  return <PaperScreen key={`${slug}:${directMode ?? ''}`} slug={slug} directMode={directMode} />;
}

function PaperScreen({ slug, directMode }: { slug?: string; directMode?: ExamMode }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { showToast } = useToast();
  const [runner, setRunner] = useState<RunnerEntry>();
  const [paper, setPaper] = useState<SamplePaper>();
  const [progress, setProgress] = useState<ExamProgress>();
  const [session, setSession] = useState<NativeSession>({});
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [sharing, setSharing] = useState(false);
  const shareInFlight = useRef(false);
  const latestProgress = useRef<ExamProgress | undefined>(undefined);
  const latestSession = useRef<NativeSession>({});
  const sessionKey = `@tpaper/native-session/${slug}`;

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
      return Promise.all([loadExamProgress(slug), AsyncStorage.getItem(sessionKey)]);
    };
    void Promise.all([fetchPaperDetail(slug), restore()]).then(([{ paper: loaded }, [saved, rawSession]]) => {
      if (!active) return;
      let savedSession: NativeSession = {};
      if (rawSession) {
        try { savedSession = JSON.parse(rawSession) ?? {}; } catch { /* Restore an empty session. */ }
      }
      latestProgress.current = saved;
      latestSession.current = savedSession;
      setProgress(saved);
      setSession(savedSession);
      setPaper(loaded);
      if (directMode) {
        const index = directMode === 'exam'
          ? getResumeQuestionIndex(loaded.questions, savedSession.exam?.lastQuestionId, savedSession.exam?.answers ?? {})
          : getResumeQuestionIndex(loaded.questions, saved.lastPracticeQuestionId, saved.answers);
        openRunner(loaded, { index, mode: directMode });
      }
      void recordRecentPaper(summarizePaper(loaded)).catch(() => showToast('无法保存最近打开记录', 'error'));
    }, (failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : '加载试卷失败，请重试');
    });
    return () => { active = false; };
  }, [attempt, directMode, openRunner, sessionKey, showToast, slug]);

  const enriching = paper?.enriching;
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

  const exitRunner = useCallback(() => {
    if (runner) {
      Keyboard.dismiss();
      setRunner(undefined);
      return true;
    }
    return false;
  }, [runner]);

  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', exitRunner);
    return () => subscription.remove();
  }, [exitRunner]));

  const persist = useCallback((write: () => Promise<void>) => {
    if (!slug) return;
    const pending = (pendingWrites.get(slug) ?? Promise.resolve())
      .then(write)
      .catch(() => showToast('答题进度保存失败', 'error'));
    pendingWrites.set(slug, pending);
    void pending.then(() => { if (pendingWrites.get(slug) === pending) pendingWrites.delete(slug); });
  }, [showToast, slug]);

  const updateProgress = useCallback((update: (previous: ExamProgress) => ExamProgress) => {
    if (!slug || !latestProgress.current) return;
    const next = update(latestProgress.current);
    if (next === latestProgress.current) return;
    latestProgress.current = next;
    setProgress(next);
    persist(() => saveExamProgress(slug, next));
  }, [persist, slug]);

  const updateSession = useCallback((update: (previous: NativeSession) => NativeSession) => {
    const next = update(latestSession.current);
    if (next === latestSession.current) return;
    latestSession.current = next;
    setSession(next);
    persist(() => AsyncStorage.setItem(sessionKey, JSON.stringify(next)));
  }, [persist, sessionKey]);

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

  const wrongIds = new Set(progress?.wrongIds);
  paper?.questions.forEach((question) => {
    if (question.answerUnconfirmed) wrongIds.delete(question.id);
  });
  const reviewIndex = paper?.questions.findIndex((question) => wrongIds.has(question.id)) ?? -1;
  const practiceIndex = paper && progress
    ? getResumeQuestionIndex(paper.questions, progress.lastPracticeQuestionId, progress.answers)
    : 0;
  const activeExam = session.exam && !session.exam.result ? session.exam : undefined;

  return (
    <View style={styles.screen}>
      {!runner && (!directMode || paper) && <WhiteGridBackground />}
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
        <View style={styles.toolbar}>
          <PressableScale accessibilityLabel="返回" style={styles.icon} onPress={() => {
            if (exitRunner()) return;
            if (router.canGoBack()) router.back();
            else router.replace('/');
          }}>
            <ArrowLeft size={21} color={colors.ink} />
          </PressableScale>
          <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{runner || (!paper && directMode) ? '作答' : '试卷详情'}</Text>
          <PressableScale accessibilityLabel="分享试卷链接" style={styles.icon} onPress={() => void shareLink()} disabled={!paper || sharing}>
            <Share2 size={20} color={!paper || sharing ? colors.textMuted : colors.ink} />
          </PressableScale>
        </View>
        {!slug || error ? (
          <View style={styles.center}>
            <Text accessibilityRole="alert" style={styles.copy}>{error || '缺少试卷编号'}</Text>
            {slug && <PressableScale style={styles.icon} onPress={() => {
              setError('');
              setAttempt((value) => value + 1);
            }}><Text style={styles.retry}>重试</Text></PressableScale>}
          </View>
        ) : !paper || !progress ? (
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
              openOverview={Boolean(runner.overview)}
              onExit={exitRunner}
              updateProgress={updateProgress}
              updateSession={updateSession}
            />
          ) : (
            <ExamPortal
              paper={paper}
              answered={paper.questions.filter((question) => progress.answers[question.id]?.trim()).length}
              choiceScore={paper.questions.reduce((sum, question) =>
                question.type === 'single-choice' && isCorrectChoice(question, progress.answers[question.id] ?? '')
                  ? sum + question.points : sum, 0)}
              choiceMax={paper.questions.reduce((sum, question) =>
                question.type === 'single-choice' && !question.answerUnconfirmed ? sum + question.points : sum, 0)}
              wrongCount={paper.questions.filter((question) => wrongIds.has(question.id)).length}
              history={progress.history}
              resumeNumber={progress.lastPracticeQuestionId !== undefined || Object.values(progress.answers).some((answer) => answer.trim())
                ? practiceIndex + 1 : undefined}
              onStart={() => openRunner(paper, { index: practiceIndex })}
              onResumeExam={activeExam && paper.questions.length ? () => openRunner(paper, {
                index: getResumeQuestionIndex(paper.questions, activeExam.lastQuestionId, activeExam.answers), mode: 'exam',
              }) : undefined}
              onReview={() => { if (reviewIndex >= 0) openRunner(paper, { index: reviewIndex, reviewIds: [...wrongIds] }); }}
              onOverview={() => openRunner(paper, { index: practiceIndex, overview: true })}
              onSection={(index) => openRunner(paper, { index })}
            />
          )
        )}
      </SafeAreaView>
    </View>
  );
}

function summarizePaper({ id, title, subject, grade, durationMinutes, totalPoints, questions, school, accessTier }: SamplePaper): PaperSummary {
  return { id, title, subject, grade, durationMinutes, totalPoints, school, accessTier, questionCount: questions.length, isSample: sampleIds.has(id) };
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  fill: { flex: 1 },
  toolbar: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 4, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.canvas },
  title: { flex: 1, minWidth: 0, textAlign: 'center', color: colors.ink, fontSize: 16, fontWeight: '700' },
  icon: { minWidth: 46, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10, padding: 16 },
  skeleton: { flex: 1, padding: 16, gap: 10 },
  skeletonBadge: { width: 72, height: 24, borderRadius: 6, backgroundColor: colors.blueSoft },
  skeletonTitle: { width: '88%', height: 22, borderRadius: 6, backgroundColor: colors.blueSurface },
  skeletonLine: { width: '62%', height: 14, marginBottom: 8, borderRadius: 5, backgroundColor: colors.surfaceSubtle },
  skeletonOption: { height: 49, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSubtle },
  copy: { color: colors.textSecondary, textAlign: 'center' },
  retry: { color: colors.blueAccent, fontWeight: '700' },
});
