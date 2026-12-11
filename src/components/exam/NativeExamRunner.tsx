import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { ChevronRight, Minus, Plus, Sparkles, X } from 'lucide-react-native';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator, AppState, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions,
} from 'react-native';
import {
  GestureDetector, GestureStateManager, ScrollView as RNGHScrollView, usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, FadeIn, FadeOut, ReduceMotion, scrollTo, useAnimatedRef, useAnimatedScrollHandler,
  useAnimatedStyle, useReducedMotion, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { BASE_URL, gradeSubjectiveAnswer, type Question, type SamplePaper, type SubjectiveGrade } from '@/api/tpaper';
import { AnswerSheetDrawer, type AnswerStatus } from '@/components/exam/AnswerSheetDrawer';
import { isChoiceAnswer, isCorrectChoice, normalizeChoice, selectedChoices } from '@/components/exam/choice-answers';
import { ExamFooterControls } from '@/components/exam/ExamFooterControls';
import { ExamHeaderBar } from '@/components/exam/ExamHeaderBar';
import {
  buildReportQuestionInputs,
  buildSnapshotFromHistoryEntry,
  pickLatestHistoryEntry,
  type HistoryStreakSample,
} from '@/components/exam/ExamReportSheet';
import { ExplanationSheet } from '@/components/exam/ExplanationSheet';
import { splitRichCode } from '@/components/exam/math-html';
import { hasPaperTranslations } from '@/components/exam/paper-enricher';
import { blankLabel, blankValues, localized, questionTypes, QuestionStage } from '@/components/exam/QuestionStage';
import { PressableScale } from '@/components/motion/PressableScale';
import { ProgressLine } from '@/components/motion/ProgressLine';
import { useToast } from '@/components/motion/ToastHost';
import { EASE_OUT, project, rubberband } from '@/components/motion/worklets';
import {
  buildExamReportSnapshot,
  computePredictionDelta,
  detectWeakTypeStreaks,
  resolveWrongQuestionProgress,
  REVIEW_REMINDER_DELAY_MS,
  roundScore,
  type ExamReportSnapshot,
} from '@/lib/exam-report';
import { shouldShowSectionBadge } from '@/lib/paper-view';
import { cancelWrongReviewReminder, scheduleWrongReviewReminder } from '@/lib/review-reminder';
import {
  getResumeQuestionIndex,
  languagePreferenceKey,
  type ExamHistoryEntry,
  type ExamProgress,
  type ExamState,
  type NativeSession,
  type PaperLanguage,
} from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';
import { scaleFontSize } from '@/theme/typography';

export type ExamMode = 'practice' | 'exam';
const resultMedallion = require('@/assets/brand3d/b06-result-medallion.jpg');

type StateUpdateOptions = { defer?: boolean };

type Props = {
  paper: SamplePaper;
  progress: ExamProgress;
  session: NativeSession;
  initialIndex: number;
  initialMode: ExamMode;
  reviewIds?: readonly number[];
  reviewKind?: 'wrong' | 'starred';
  openOverview: boolean;
  allHistories?: readonly HistoryStreakSample[];
  externalJump?: {
    index: number;
    mode?: ExamMode;
    reviewing?: boolean;
    nonce: number;
  };
  onOpenReport?: (entry: ExamHistoryEntry, snapshot: ExamReportSnapshot, answerMap?: Record<number, string>) => void;
  onExit: () => void;
  updateProgress: (update: (previous: ExamProgress) => ExamProgress, options?: StateUpdateOptions) => void;
  updateSession: (update: (previous: NativeSession) => NativeSession, options?: StateUpdateOptions) => void;
  updateExamState: (update: (previous: ExamState) => ExamState, options?: StateUpdateOptions) => void;
  commitExamState: (update: (previous: ExamState) => ExamState) => Promise<void>;
};

type ExamAttempt = NonNullable<NativeSession['exam']>;
type PreparedSubmission = {
  attempt: ExamAttempt;
  submittedAt: number;
  durationSec: number;
  result: NonNullable<ExamAttempt['result']> & { total: number };
  correct: Set<number>;
  questions: SamplePaper['questions'];
};

type Language = PaperLanguage;

const AnimatedScrollView = Animated.createAnimatedComponent(RNGHScrollView);
const scrollOverflowTolerance = 8;

const emptyAnswers: ExamProgress['answers'] = {};
const lightImpact = Haptics.ImpactFeedbackStyle.Light;
const cardTurn = { duration: 120, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
const snapBackTiming = { duration: 140, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
const modalIn = FadeIn.duration(140);
const modalOut = FadeOut.duration(120);

function normalizeBlankAnswer(value: string) {
  return value.replace(/\u3000/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
}

function isCorrectSubjectiveGrade(grade: SubjectiveGrade, points: number, tolerance = 0): boolean {
  return points === 0 ? grade.missingPoints?.length === 0 : grade.score >= points - tolerance;
}

function tryLocalBlankGrade(question: Question, answer: string): SubjectiveGrade | undefined {
  if (question.type !== 'fill-blank' || question.answerUnconfirmed) return undefined;
  if (question.blanks?.length) {
    const values = blankValues(answer, question.blanks.length);
    const allAccepted = question.blanks.every((blank, index) => {
      const accepted = blank.accepted?.map(normalizeBlankAnswer).filter(Boolean);
      if (!accepted?.length) return false;
      const actual = normalizeBlankAnswer(values[index] ?? '');
      return Boolean(actual) && accepted.includes(actual);
    });
    if (!allAccepted) return undefined;
  } else if (typeof question.correctAnswer === 'string' && question.correctAnswer.trim()) {
    const actual = normalizeBlankAnswer(answer);
    if (!actual || actual !== normalizeBlankAnswer(question.correctAnswer)) return undefined;
  } else {
    return undefined;
  }
  return {
    score: question.points,
    feedback: '答案正确（自动核验）',
    strengths: ['结果准确'],
    missingPoints: [],
    confidence: 'high',
  };
}

function requestGrade(question: Question, answer: string, passageContent?: string) {
  const blanks = question.blanks;
  const answers = blanks?.length ? blankValues(answer, blanks.length) : undefined;
  const code = typeof question.code === 'string' ? question.code : question.code?.body;
  const prompt = code && !question.question.includes(code) ? question.question + '\n\n' + code : question.question;
  const material = passageContent?.trim();
  return gradeSubjectiveAnswer({
    question: question.passageId && material ? prompt + '\n\n【阅读材料】\n' + material : prompt,
    answer: blanks && answers
      ? blanks.map((blank, i) => blankLabel(blank, i) + '：' + (answers[i].trim() || '（未作答）')).join('\n')
      : answer,
    referenceAnswer: question.correctAnswer,
    explanation: question.explanation,
    points: question.points,
  });
}

function isPracticeQuestionEvaluated(
  item: Question,
  answers: ExamProgress['answers'],
  grades?: Record<number, SubjectiveGrade>,
  pendingMultiple?: Record<number, string>,
): boolean {
  if (item.answerUnconfirmed) return true;
  if (isChoiceAnswer(item)) {
    if (item.type === 'multiple-choice' && pendingMultiple?.[item.id] !== undefined) return false;
    return Boolean(answers[item.id]?.trim());
  }
  return Boolean(answers[item.id]?.trim() && grades?.[item.id]);
}

function playSwipeHaptic() {
  void Haptics.impactAsync(lightImpact).catch(() => {});
}

export function NativeExamRunner({
  paper, progress, session, initialIndex, initialMode, reviewIds, reviewKind, openOverview,
  allHistories, externalJump, onOpenReport, onExit,
  updateProgress, updateSession, updateExamState, commitExamState,
}: Props) {
  const { colors, fontScale, appFontFamily } = useTheme();
  const { showToast } = useToast();
  const styles = useMemo(() => createStyles(colors, fontScale, appFontFamily), [appFontFamily, colors, fontScale]);
  const { questions } = paper;
  const { top, bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [{ index: positionIndex, lastDirection }, setPosition] = useState({
    index: initialIndex, lastDirection: 0,
  });
  const index = Math.min(positionIndex, questions.length - 1);
  const [reviewing, setReviewing] = useState(Boolean(reviewIds));
  const [mode, setMode] = useState<ExamMode>(initialMode);
  const [drawerOpen, setDrawerOpen] = useState(openOverview);
  const [draftOpen, setDraftOpen] = useState(false);
  const [explanationOpen, setExplanationOpen] = useState(false);
  const [zoomImageOpen, setZoomImageOpen] = useState(false);
  const [passageExpansion, setPassageExpansion] = useState<Record<string, boolean>>({});
  const [language, setLanguage] = useState<Language>('bi');
  const languageChanged = useRef(false);
  const [busy, setBusy] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [predictedScore, setPredictedScore] = useState<number | null>(null);
  const [gradingProgress, setGradingProgress] = useState<{ done: number; total: number } | null>(null);
  const preparedSubmission = useRef<PreparedSubmission | null>(null);
  const gradedCacheRef = useRef(new Map<string, SubjectiveGrade>());
  const lastEdgeHintAt = useRef(0);
  const practiceStartedAtRef = useRef(0);
  const [lastExternalJumpNonce, setLastExternalJumpNonce] = useState<number | undefined>(externalJump?.nonce);
  const activeTimerRef = useRef<{ startedAt: number; accumulatedMs: number; resumedAt: number | null } | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  const scrollRef = useAnimatedRef<ComponentRef<typeof RNGHScrollView>>();
  const [error, setError] = useState('');
  const operation = useRef(false);
  const mounted = useRef(true);
  const translateY = useSharedValue(0);
  const questionOpacity = useSharedValue(1);
  const scrollY = useSharedValue(0);
  const layoutHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [contentSize, setContentSize] = useState({ index: initialIndex, height: 0 });
  const touchStart = useSharedValue({ x: 0, y: 0 });
  const edgesAtTouchStart = useSharedValue({ top: false, bottom: false });
  const dragDirection = useSharedValue(0);
  const startY = useSharedValue(0);
  const committing = useSharedValue(false);

  const examMode = mode === 'exam';
  const exam = session.exam;
  const examStartedAt = exam?.startedAt;
  const examHasResult = Boolean(exam?.result);
  const result = examMode ? exam?.result : undefined;
  const answers = examMode ? exam?.answers ?? emptyAnswers : progress.answers;
  const grades = examMode ? result?.grades : session.practiceGrades;
  const canEdit = !busy && !result && (!examMode || !!exam);
  const reviewIndices = useMemo(() => {
    if (!reviewing || !reviewIds) return null;
    const ids = new Set(reviewIds);
    return questions.flatMap((question, i) => ids.has(question.id) ? [i] : []);
  }, [questions, reviewIds, reviewing]);
  const position = reviewIndices?.indexOf(index) ?? index;
  const previous = position > 0 ? reviewIndices?.[position - 1] ?? index - 1 : undefined;
  const next = position < (reviewIndices?.length ?? questions.length) - 1
    ? reviewIndices?.[position + 1] ?? index + 1
    : undefined;
  const question = questions[index];
  const passage = question.passageId ? paper.passages?.[question.passageId] : undefined;
  const passageContent = typeof passage === 'string' ? passage : passage?.content;
  const defaultPassageExpanded = question.presentation?.layout === 'reading-split'
    || (!!passageContent && splitRichCode(passageContent).some((part) => part.type === 'block'));
  const codeTrace = question.presentation?.layout === 'code-trace';
  const questionTypeLabel = questionTypes[question.type];
  const section = question.section?.replace(/^\s*[一二三四五六七八九十百\d]+[、.．]\s*/, '').trim() ?? '';
  const showSection = shouldShowSectionBadge(question.section, question.type, questionTypeLabel);
  const metadataLine = [
    questionTypeLabel,
    showSection && section ? section : null,
    `${question.points} 分`,
  ].filter(Boolean).join(' · ');
  const questionImageUri = question.image
    ? (/^(https?:|data:)/.test(question.image) ? question.image : `${BASE_URL}/${question.image.replace(/^\/+/, '')}`)
    : undefined;
  const answer = answers[question.id] ?? '';
  const practiceMultiple = !examMode && question.type === 'multiple-choice';
  const pendingChoice = practiceMultiple ? progress.pendingMultipleChoices?.[question.id] : undefined;
  const selection = pendingChoice ?? answer;
  const chosen = useMemo(
    () => (isChoiceAnswer(question) ? selectedChoices(question, selection).map(normalizeChoice) : []),
    [question, selection],
  );
  const expectedChoices = useMemo(
    () => [question.correctAnswer].flat().map(normalizeChoice),
    [question.correctAnswer],
  );
  const grade = question.answerUnconfirmed ? undefined : grades?.[question.id];
  const starred = progress.starred.includes(question.id);
  const guessed = Boolean(progress.guessedIds?.includes(question.id));
  const isChoice = isChoiceAnswer(question);
  const showResult = Boolean(result || (!examMode && pendingChoice === undefined && answer));
  const canViewExplanation = !examMode || Boolean(result);
  const score = grade?.score ?? (isChoice && !question.answerUnconfirmed && showResult
    ? isCorrectChoice(question, answer) ? question.points : 0
    : undefined);
  const isBilingual = useMemo(() => Boolean(paper.isBilingual || hasPaperTranslations(paper)), [paper]);
  const lang = isBilingual ? language : 'bi';
  const chineseStem = question.qZh?.trim() || question.questionZh?.trim();
  const englishStem = question.qEn?.trim() || (question.questionZh ? question.question.trim() : undefined);
  const bilingualStem = isBilingual && lang === 'bi' && Boolean(englishStem && chineseStem && englishStem !== chineseStem);
  const stem = localized(lang, question.question, englishStem, chineseStem);
  const translation = bilingualStem ? chineseStem : undefined;
  const primaryStem = translation && stem.endsWith(translation) ? stem.slice(0, -translation.length).trimEnd() : stem;
  const code = typeof question.code === 'string' ? { body: question.code } : question.code;
  const blanks = question.blanks;
  const values = blanks?.length ? blankValues(answer, blanks.length) : undefined;
  const answered = useMemo(() => questions.filter(({ id }) => answers[id]?.trim()).length, [answers, questions]);
  const unansweredIndex = answered < questions.length ? questions.findIndex(({ id }) => !answers[id]?.trim()) : -1;
  const gradableQuestions = useMemo(() => questions.filter((item) => !item.answerUnconfirmed), [questions]);
  const gradableTotalPoints = useMemo(() => {
    const sum = roundScore(gradableQuestions.reduce((acc, item) => acc + item.points, 0));
    return sum > 0 ? sum : paper.totalPoints;
  }, [gradableQuestions, paper.totalPoints]);
  const predictionStep = gradableTotalPoints <= 20 ? 1 : gradableTotalPoints <= 40 ? 2 : 5;
  const predictionPresets = useMemo(() => {
    const seen = new Set<number>();
    const list: { pctLabel: string; value: number }[] = [];
    for (const pct of [0.6, 0.75, 0.85, 0.95]) {
      const value = Math.max(0, Math.min(gradableTotalPoints, Math.round(gradableTotalPoints * pct)));
      if (seen.has(value)) continue;
      seen.add(value);
      list.push({ pctLabel: `${Math.round(pct * 100)}%`, value });
    }
    return list;
  }, [gradableTotalPoints]);
  const allPracticeEvaluated = useMemo(
    () => gradableQuestions.length > 0 && gradableQuestions.every((item) =>
      isPracticeQuestionEvaluated(item, progress.answers, session.practiceGrades, progress.pendingMultipleChoices),
    ),
    [gradableQuestions, progress.answers, progress.pendingMultipleChoices, session.practiceGrades],
  );
  const latestModeHistory = useMemo(() => {
    const matching = progress.history.filter((item) => (examMode ? item.mode !== 'practice' : item.mode === 'practice'));
    return pickLatestHistoryEntry(matching.length > 0 ? matching : progress.history);
  }, [examMode, progress.history]);
  const latestResultDelta = useMemo(() => {
    if (!examMode || !result || !latestModeHistory) return null;
    if (Math.abs(latestModeHistory.score - result.score) >= 0.05) return null;
    return computePredictionDelta(latestModeHistory.predictedScore, result.score);
  }, [examMode, latestModeHistory, result]);

  useEffect(() => {
    mounted.current = true;
    if (!practiceStartedAtRef.current) practiceStartedAtRef.current = Date.now();
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!examStartedAt || examHasResult) {
      activeTimerRef.current = null;
      return;
    }
    if (activeTimerRef.current?.startedAt !== examStartedAt) {
      activeTimerRef.current = {
        startedAt: examStartedAt,
        accumulatedMs: Math.max(0, Date.now() - examStartedAt),
        resumedAt: AppState.currentState === 'active' ? Date.now() : null,
      };
    }
    const syncActiveState = (nextState: string) => {
      const timer = activeTimerRef.current;
      if (!timer || timer.startedAt !== examStartedAt) return;
      const now = Date.now();
      if (nextState === 'active') {
        if (timer.resumedAt === null) timer.resumedAt = now;
      } else if (timer.resumedAt !== null) {
        timer.accumulatedMs += Math.max(0, now - timer.resumedAt);
        timer.resumedAt = null;
      }
    };
    const subscription = AppState.addEventListener('change', syncActiveState);
    return () => {
      const timer = activeTimerRef.current;
      if (timer && timer.startedAt === examStartedAt && timer.resumedAt !== null) {
        timer.accumulatedMs += Math.max(0, Date.now() - timer.resumedAt);
        timer.resumedAt = null;
      }
      subscription.remove();
    };
  }, [examHasResult, examStartedAt]);

  const getElapsedSec = useCallback(() => {
    const timer = activeTimerRef.current;
    if (!timer || timer.startedAt !== examStartedAt) {
      return examStartedAt ? Math.max(0, Math.floor((Date.now() - examStartedAt) / 1000)) : 0;
    }
    const runningMs = timer.resumedAt !== null ? Math.max(0, Date.now() - timer.resumedAt) : 0;
    return Math.max(0, Math.floor((timer.accumulatedMs + runningMs) / 1000));
  }, [examStartedAt]);

  const questionId = question.id;
  useEffect(() => {
    if (examMode) {
      updateSession((current) => {
        if (current.exam?.result || current.exam?.lastQuestionId === questionId) return current;
        const attempt = current.exam ?? { answers: {}, startedAt: Date.now() };
        return { ...current, exam: { ...attempt, lastQuestionId: questionId } };
      });
    } else if (!reviewing) {
      updateProgress((current) => current.lastPracticeQuestionId === questionId
        ? current : { ...current, lastPracticeQuestionId: questionId });
    }
  }, [examMode, questionId, reviewing, updateProgress, updateSession]);

  useEffect(() => {
    if (!isBilingual) return;
    let active = true;
    void AsyncStorage.getItem(languagePreferenceKey).then((saved) => {
      if (active && !languageChanged.current && (saved === 'bi' || saved === 'en' || saved === 'zh')) setLanguage(saved);
    }).catch(() => {});
    return () => { active = false; };
  }, [isBilingual]);

  const revealFocusedInput = useCallback(() => {
    if (Platform.OS === 'web') return;
    const input = TextInput.State.currentlyFocusedInput();
    const scroll = scrollRef.current;
    const keyboard = Keyboard.metrics();
    if (!input || !scroll || !keyboard) return;
    scroll.getNativeScrollRef()?.measureInWindow((_x, viewportTop, _width, viewportSize) => {
      input.measureInWindow((_left, topEdge, _inputWidth, inputHeight) => {
        if (TextInput.State.currentlyFocusedInput() !== input || scrollRef.current !== scroll) return;
        const bottomEdge = Math.min(viewportTop + viewportSize, keyboard.screenY) - 8;
        const visibleBottom = Math.min(topEdge + inputHeight, topEdge + Math.max(0, bottomEdge - viewportTop));
        const offset = visibleBottom > bottomEdge ? visibleBottom - bottomEdge : Math.min(0, topEdge - viewportTop);
        if (offset) scheduleOnUI(() => {
          'worklet';
          scrollTo(scrollRef, 0, Math.max(0, scrollY.get() + offset), !reduceMotion);
        });
      });
    });
  }, [reduceMotion, scrollRef, scrollY]);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => {
      setKeyboardVisible(true);
      requestAnimationFrame(revealFocusedInput);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [revealFocusedInput]);

  useLayoutEffect(() => {
    scrollY.set(0);
    contentHeight.set(0);
    cancelAnimation(translateY);
    cancelAnimation(questionOpacity);
    if (lastDirection && !reduceMotion) {
      translateY.set(lastDirection * 10);
      questionOpacity.set(0.8);
      translateY.set(withTiming(0, cardTurn));
      questionOpacity.set(withTiming(1, cardTurn));
    } else {
      translateY.set(0);
      questionOpacity.set(1);
    }
    committing.set(false);
  }, [index, lastDirection, translateY, questionOpacity, scrollY, contentHeight, committing, reduceMotion]);

  const closeExplanation = useCallback(() => setExplanationOpen(false), []);
  const handleTogglePassage = useCallback(() => {
    const pid = question.passageId;
    if (!pid) return;
    setPassageExpansion((current) => ({ ...current, [pid]: !(current[pid] ?? defaultPassageExpanded) }));
  }, [defaultPassageExpanded, question.passageId]);

  const jump = useCallback((target: number) => {
    if (target === index) return;
    Keyboard.dismiss();
    setDraftOpen(false);
    setExplanationOpen(false);
    setZoomImageOpen(false);
    setError('');
    setPosition((current) => current.index === positionIndex
      ? { index: target, lastDirection: target > index ? 1 : -1 }
      : current);
  }, [index, positionIndex]);

  if (externalJump && externalJump.nonce !== lastExternalJumpNonce) {
    setLastExternalJumpNonce(externalJump.nonce);
    setDraftOpen(false);
    setExplanationOpen(false);
    setZoomImageOpen(false);
    setError('');
    if (externalJump.mode) setMode(externalJump.mode);
    if (externalJump.reviewing !== undefined) setReviewing(externalJump.reviewing);
    const clamped = Math.max(0, Math.min(questions.length - 1, externalJump.index));
    setPosition({ index: clamped, lastDirection: 0 });
  }

  useEffect(() => {
    if (externalJump) Keyboard.dismiss();
  }, [externalJump]);

  const onStepQuestion = useCallback((direction: number) => {
    const target = direction === 1 ? next : previous;
    if (target !== undefined) jump(target);
  }, [jump, next, previous]);

  const onSwipe = useCallback((direction: number) => {
    playSwipeHaptic();
    onStepQuestion(direction);
  }, [onStepQuestion]);

  const scrollEnabled = viewportHeight > 0 && contentSize.index === index
    && contentSize.height > viewportHeight + scrollOverflowTolerance;

  const showEdgeHint = useCallback((direction: number) => {
    const now = Date.now();
    if (now - lastEdgeHintAt.current < 4000) return;
    lastEdgeHintAt.current = now;
    showToast(direction > 0 ? '再上滑进入下一题' : '再下滑返回上一题', 'info', {
      placement: 'bottom',
      bottomOffset: 68,
    });
  }, [showToast]);

  const onScroll = useAnimatedScrollHandler((event) => {
    'worklet';
    const prior = scrollY.get();
    const offset = event.contentOffset.y;
    scrollY.set(offset);
    const limit = contentHeight.get() - layoutHeight.get() - scrollOverflowTolerance;
    if (keyboardVisible || limit <= 4) return;
    if (next !== undefined && prior < limit && offset >= limit) scheduleOnRN(showEdgeHint, 1);
    if (previous !== undefined && prior > 4 && offset <= 4) scheduleOnRN(showEdgeHint, -1);
  });

  const pan = usePanGesture({
    enabled: !busy && !submitOpen && !drawerOpen && !explanationOpen && !zoomImageOpen && !keyboardVisible,
    manualActivation: true,
    maxPointers: 1,
    onTouchesDown: ({ allTouches, handlerTag, numberOfTouches }) => {
      'worklet';
      if (committing.get() || numberOfTouches !== 1) {
        GestureStateManager.fail(handlerTag);
        return;
      }
      const { absoluteX, absoluteY } = allTouches[0];
      touchStart.set({ x: absoluteX, y: absoluteY });
      dragDirection.set(0);
      const viewport = layoutHeight.get();
      const content = contentHeight.get();
      const offset = scrollY.get();
      const fits = content <= viewport + scrollOverflowTolerance;
      edgesAtTouchStart.set({
        top: fits || offset <= 4,
        bottom: fits || offset + viewport >= content - scrollOverflowTolerance,
      });
    },
    onTouchesMove: ({ allTouches, handlerTag }) => {
      'worklet';
      if (dragDirection.get() || !allTouches.length) return;
      const { absoluteX, absoluteY } = allTouches[0];
      const start = touchStart.get();
      const dx = Math.abs(absoluteX - start.x);
      const dy = absoluteY - start.y;
      if (dx >= 12 && dx >= Math.abs(dy)) {
        GestureStateManager.fail(handlerTag);
        return;
      }
      if (Math.abs(dy) < 12) return;
      const edges = edgesAtTouchStart.get();
      if (dy > 0 ? !edges.top : !edges.bottom) {
        GestureStateManager.fail(handlerTag);
        return;
      }
      dragDirection.set(dy > 0 ? 1 : -1);
      GestureStateManager.activate(handlerTag);
    },
    onActivate: () => {
      'worklet';
      cancelAnimation(translateY);
      cancelAnimation(questionOpacity);
      startY.set(translateY.get());
    },
    onUpdate: ({ translationY }) => {
      'worklet';
      const direction = dragDirection.get();
      if (reduceMotion || !direction) return;
      const dy = direction * Math.max(0, direction * translationY);
      const atBoundary = direction > 0 ? previous === undefined : next === undefined;
      const offset = startY.get() + (atBoundary ? rubberband(dy, height) : dy);
      translateY.set(offset);
      questionOpacity.set(1 - Math.min(0.18, Math.abs(offset) / height * 0.4));
    },
    onDeactivate: ({ translationY, velocityY, canceled }) => {
      'worklet';
      const direction = dragDirection.get();
      if (!direction) return;
      const velocity = canceled ? 0 : velocityY;
      const threshold = Math.min(height * 0.14, 96);
      const projected = translationY + Math.max(-threshold, Math.min(threshold, project(velocity)));
      const target = direction > 0 ? previous : next;
      if (!canceled && target !== undefined && direction * translationY >= 16 && direction * projected >= threshold) {
        committing.set(true);
        scheduleOnRN(onSwipe, -direction);
      } else if (!reduceMotion) {
        translateY.set(withTiming(0, snapBackTiming));
        questionOpacity.set(withTiming(1, cardTurn));
      }
    },
  });

  const canvasStyle = useAnimatedStyle(() => {
    'worklet';
    const offset = translateY.get();
    return {
      opacity: questionOpacity.get(),
      transform: [{ translateY: offset }, { scale: 1 - Math.min(0.02, Math.abs(offset) / height * 0.06) }],
    };
  });

  const finalizePracticeReport = useCallback((
    currentProgress: ExamProgress,
    nextAnswers: ExamProgress['answers'],
    nextGrades: Record<number, SubjectiveGrade> | undefined,
    now: number,
  ): { entry: ExamHistoryEntry; snapshot: ExamReportSnapshot } => {
    const startedAt = practiceStartedAtRef.current || now;
    const durationSec = Math.max(1, Math.round((now - startedAt) / 1000));
    const dateIso = new Date(now).toISOString();
    const inputs = buildReportQuestionInputs(questions, nextAnswers, nextGrades, currentProgress.guessedIds);
    const baseSnapshot = buildExamReportSnapshot({
      questions: inputs,
      durationSec,
    });
    const guessedSnapshot = [...new Set((currentProgress.guessedIds ?? []).filter((id) =>
      gradableQuestions.some((q) => q.id === id),
    ))].sort((a, b) => a - b);
    const wrongSnapshot = baseSnapshot.wrongQuestions.map((item) => item.id).sort((a, b) => a - b);
    const entry: ExamHistoryEntry = {
      score: baseSnapshot.score,
      total: baseSnapshot.total,
      durationSec,
      date: dateIso,
      mode: 'practice',
      ...(guessedSnapshot.length > 0 ? { guessedIds: guessedSnapshot } : {}),
      ...(wrongSnapshot.length > 0 ? { wrongIds: wrongSnapshot } : {}),
      ...(Object.keys(baseSnapshot.typeStats).length > 0 ? { typeStats: baseSnapshot.typeStats } : {}),
    };
    const combinedHistories: HistoryStreakSample[] = [
      ...(allHistories ?? currentProgress.history),
      { date: dateIso, typeStats: baseSnapshot.typeStats },
    ];
    const snapshot: ExamReportSnapshot = {
      ...baseSnapshot,
      weakTypeStreaks: detectWeakTypeStreaks(combinedHistories),
    };
    return { entry, snapshot };
  }, [allHistories, gradableQuestions, questions]);

  const setAnswer = useCallback((update: string | ((previous: string) => string), options?: StateUpdateOptions) => {
    if (operation.current) return;
    const resolve = (previousAnswers: ExamProgress['answers']) =>
      typeof update === 'string' ? update : update(previousAnswers[question.id] ?? '');
    if (examMode) {
      updateSession((current) => current.exam && !current.exam.result ? ({
        ...current,
        exam: { ...current.exam, answers: { ...current.exam.answers, [question.id]: resolve(current.exam.answers) } },
      }) : current, options);
    } else {
      let clearedOutcome: 'one' | 'all' | null = null;
      let completedReport: {
        entry: ExamHistoryEntry;
        snapshot: ExamReportSnapshot;
        answers: Record<number, string>;
        wrongCount: number;
      } | null = null;
      updateExamState(({ progress: currentProgress, session: currentSession }) => {
        const value = resolve(currentProgress.answers);
        const now = Date.now();
        const wasAllEvaluated = !reviewing && gradableQuestions.length > 0 && gradableQuestions.every((item) =>
          isPracticeQuestionEvaluated(item, currentProgress.answers, currentSession.practiceGrades, currentProgress.pendingMultipleChoices),
        );
        let nextWrongIds = currentProgress.wrongIds;
        let nextResolvedWrongIds = currentProgress.resolvedWrongIds;
        let nextReviewDueAt = currentProgress.reviewDueAt;
        if (question.answerUnconfirmed) {
          nextWrongIds = currentProgress.wrongIds.filter((id) => id !== question.id);
          if (nextWrongIds.length === 0) nextReviewDueAt = undefined;
        } else if (isChoice && value) {
          const wasWrong = currentProgress.wrongIds.includes(question.id);
          const correctChoice = isCorrectChoice(question, value);
          const resolved = resolveWrongQuestionProgress(
            currentProgress.wrongIds,
            currentProgress.resolvedWrongIds,
            question.id,
            correctChoice,
          );
          nextWrongIds = resolved.wrongIds;
          nextResolvedWrongIds = resolved.resolvedWrongIds;
          if (wasWrong && correctChoice) {
            clearedOutcome = nextWrongIds.length === 0 ? 'all' : 'one';
          }
          if (nextWrongIds.length === 0) {
            nextReviewDueAt = undefined;
          } else if (!correctChoice) {
            nextReviewDueAt = currentProgress.reviewDueAt ?? (now + REVIEW_REMINDER_DELAY_MS);
          }
        }
        const nextAnswers = { ...currentProgress.answers, [question.id]: value };
        let nextPending = currentProgress.pendingMultipleChoices;
        if (practiceMultiple) {
          nextPending = { ...currentProgress.pendingMultipleChoices };
          delete nextPending[question.id];
        }
        let nextPracticeGrades = currentSession.practiceGrades;
        if (nextPracticeGrades?.[question.id]) {
          nextPracticeGrades = { ...nextPracticeGrades };
          delete nextPracticeGrades[question.id];
        }
        let nextHistory = currentProgress.history;
        const nowAllEvaluated = !reviewing && isChoice && Boolean(value) && gradableQuestions.length > 0
          && gradableQuestions.every((item) =>
            isPracticeQuestionEvaluated(item, nextAnswers, nextPracticeGrades, nextPending),
          );
        if (!wasAllEvaluated && nowAllEvaluated) {
          const report = finalizePracticeReport(currentProgress, nextAnswers, nextPracticeGrades, now);
          nextHistory = [report.entry, ...currentProgress.history];
          nextReviewDueAt = nextWrongIds.length > 0 ? now + REVIEW_REMINDER_DELAY_MS : undefined;
          completedReport = { ...report, answers: nextAnswers, wrongCount: nextWrongIds.length };
        }
        const nextProgress: ExamProgress = {
          ...currentProgress,
          answers: nextAnswers,
          wrongIds: nextWrongIds,
          resolvedWrongIds: nextResolvedWrongIds,
          reviewDueAt: nextReviewDueAt,
          history: nextHistory,
          ...(practiceMultiple ? { pendingMultipleChoices: nextPending } : {}),
        };
        if (nextPracticeGrades === currentSession.practiceGrades) {
          return { progress: nextProgress, session: currentSession };
        }
        return { progress: nextProgress, session: { ...currentSession, practiceGrades: nextPracticeGrades } };
      }, options);
      if (clearedOutcome === 'all') {
        showToast('本卷错题已清零', 'success');
        void cancelWrongReviewReminder(paper.id);
      } else if (clearedOutcome === 'one') {
        showToast('已封堵 1 道错题', 'success');
      }
      if (completedReport) {
        const finished: {
          entry: ExamHistoryEntry;
          snapshot: ExamReportSnapshot;
          answers: Record<number, string>;
          wrongCount: number;
        } = completedReport;
        if (finished.wrongCount > 0) {
          void scheduleWrongReviewReminder(paper.id, paper.title, finished.wrongCount);
        } else {
          void cancelWrongReviewReminder(paper.id);
        }
        onOpenReport?.(finished.entry, finished.snapshot, finished.answers);
      }
    }
    setError('');
  }, [
    examMode, finalizePracticeReport, gradableQuestions, isChoice, onOpenReport,
    paper.id, paper.title, practiceMultiple, question, reviewing, showToast, updateExamState, updateSession,
  ]);

  function selectOption(key: string) {
    if (operation.current) return;
    const multiple = question.type === 'multiple-choice';
    if (multiple) {
      const toggle = (previousAnswer: string) => {
        const selected = selectedChoices(question, previousAnswer);
        const normalizedKey = normalizeChoice(key);
        return (selected.some((option) => normalizeChoice(option) === normalizedKey)
          ? selected.filter((option) => normalizeChoice(option) !== normalizedKey)
          : [...selected, key]).join(',');
      };
      if (practiceMultiple) {
        updateProgress((current) => ({
          ...current,
          pendingMultipleChoices: {
            ...current.pendingMultipleChoices,
            [question.id]: toggle(current.pendingMultipleChoices?.[question.id] ?? current.answers[question.id] ?? ''),
          },
        }));
      } else {
        setAnswer(toggle);
      }
      return;
    }
    setAnswer(key);
    if (!examMode && !question.answerUnconfirmed) return expectedChoices.includes(normalizeChoice(key)) ? 'correct' : 'wrong';
  }

  const selectOptionRef = useRef(selectOption);
  useLayoutEffect(() => {
    selectOptionRef.current = selectOption;
  });
  const handleSelectOption = useCallback((optionKey: string) => selectOptionRef.current(optionKey), []);

  const confirmMultipleChoice = useCallback(() => {
    if (!pendingChoice) return;
    setAnswer(pendingChoice);
    if (question.answerUnconfirmed) return;
    const tone = isCorrectChoice(question, pendingChoice)
      ? Haptics.NotificationFeedbackType.Success
      : Haptics.NotificationFeedbackType.Error;
    void Haptics.notificationAsync(tone).catch(() => {});
  }, [pendingChoice, question, setAnswer]);

  const toggleFavorite = useCallback(() => {
    updateProgress((current) => ({
      ...current,
      starred: current.starred.includes(question.id)
        ? current.starred.filter((id) => id !== question.id)
        : [...current.starred, question.id],
    }));
  }, [question.id, updateProgress]);

  const toggleGuessed = useCallback(() => {
    if (!canEdit) return;
    updateProgress((current) => {
      const existing = current.guessedIds ?? [];
      const next = existing.includes(question.id)
        ? existing.filter((id) => id !== question.id)
        : [...existing, question.id].sort((a, b) => a - b);
      return {
        ...current,
        guessedIds: next.length > 0 ? next : undefined,
      };
    });
  }, [canEdit, question.id, updateProgress]);

  const switchMode = useCallback((nextMode: ExamMode) => {
    Keyboard.dismiss();
    setError('');
    if (nextMode === 'exam') setReviewing(false);
    setDraftOpen(false);
    setExplanationOpen(false);
    setMode(nextMode);
    jump(nextMode === 'exam'
      ? getResumeQuestionIndex(questions, exam?.lastQuestionId, exam?.answers ?? emptyAnswers)
      : getResumeQuestionIndex(questions, progress.lastPracticeQuestionId, progress.answers));
  }, [exam?.answers, exam?.lastQuestionId, jump, progress.answers, progress.lastPracticeQuestionId, questions]);

  const handleRestartExam = useCallback(() => {
    setPredictedScore(null);
    updateSession((current) => ({
      ...current,
      exam: { answers: {}, startedAt: Date.now(), lastQuestionId: questions[0].id },
    }));
    jump(0);
  }, [jump, questions, updateSession]);

  function closeSubmit() {
    if (operation.current) return;
    preparedSubmission.current = null;
    setSubmitOpen(false);
  }

  const commitPracticeGrade = useCallback((graded: SubjectiveGrade, submittedAnswer: string) => {
    let clearedOutcome: 'one' | 'all' | null = null;
    let completedReport: {
      entry: ExamHistoryEntry;
      snapshot: ExamReportSnapshot;
      answers: Record<number, string>;
      wrongCount: number;
    } | null = null;
    updateExamState((current) => {
      if (current.progress.answers[question.id] !== submittedAnswer) return current;
      const { progress: currentProgress, session: currentSession } = current;
      const now = Date.now();
      const wasAllEvaluated = !reviewing && gradableQuestions.length > 0 && gradableQuestions.every((item) =>
        isPracticeQuestionEvaluated(item, currentProgress.answers, currentSession.practiceGrades, currentProgress.pendingMultipleChoices),
      );
      const isCorrect = isCorrectSubjectiveGrade(graded, question.points, 0.01);
      const wasWrong = currentProgress.wrongIds.includes(question.id);
      const resolved = resolveWrongQuestionProgress(
        currentProgress.wrongIds,
        currentProgress.resolvedWrongIds,
        question.id,
        isCorrect,
      );
      if (wasWrong && isCorrect) {
        clearedOutcome = resolved.wrongIds.length === 0 ? 'all' : 'one';
      }
      let nextReviewDueAt = resolved.wrongIds.length === 0
        ? undefined
        : isCorrect
          ? currentProgress.reviewDueAt
          : (currentProgress.reviewDueAt ?? (now + REVIEW_REMINDER_DELAY_MS));
      const nextPracticeGrades = { ...currentSession.practiceGrades, [question.id]: graded };
      let nextHistory = currentProgress.history;
      const nowAllEvaluated = !reviewing && gradableQuestions.length > 0 && gradableQuestions.every((item) =>
        isPracticeQuestionEvaluated(item, currentProgress.answers, nextPracticeGrades, currentProgress.pendingMultipleChoices),
      );
      if (!wasAllEvaluated && nowAllEvaluated) {
        const report = finalizePracticeReport(currentProgress, currentProgress.answers, nextPracticeGrades, now);
        nextHistory = [report.entry, ...currentProgress.history];
        nextReviewDueAt = resolved.wrongIds.length > 0 ? now + REVIEW_REMINDER_DELAY_MS : undefined;
        completedReport = { ...report, answers: currentProgress.answers, wrongCount: resolved.wrongIds.length };
      }
      return {
        progress: {
          ...currentProgress,
          wrongIds: resolved.wrongIds,
          resolvedWrongIds: resolved.resolvedWrongIds,
          reviewDueAt: nextReviewDueAt,
          history: nextHistory,
        },
        session: { ...currentSession, practiceGrades: nextPracticeGrades },
      };
    });
    if (clearedOutcome === 'all') {
      showToast('本卷错题已清零', 'success');
      void cancelWrongReviewReminder(paper.id);
    } else if (clearedOutcome === 'one') {
      showToast('已封堵 1 道错题', 'success');
    }
    if (completedReport) {
      const finished: {
        entry: ExamHistoryEntry;
        snapshot: ExamReportSnapshot;
        answers: Record<number, string>;
        wrongCount: number;
      } = completedReport;
      if (finished.wrongCount > 0) {
        void scheduleWrongReviewReminder(paper.id, paper.title, finished.wrongCount);
      } else {
        void cancelWrongReviewReminder(paper.id);
      }
      onOpenReport?.(finished.entry, finished.snapshot, finished.answers);
    }
  }, [finalizePracticeReport, gradableQuestions, onOpenReport, paper.id, paper.title, question.id, question.points, reviewing, showToast, updateExamState]);

  const gradeAnswer = useCallback(async () => {
    if (operation.current || question.answerUnconfirmed || !answer.trim()) return;
    setError('');
    Keyboard.dismiss();
    const localGrade = tryLocalBlankGrade(question, answer);
    if (localGrade) {
      commitPracticeGrade(localGrade, answer);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      return;
    }
    operation.current = true;
    setBusy(true);
    try {
      const graded = await requestGrade(question, answer, passageContent);
      if (!mounted.current) return;
      commitPracticeGrade(graded, answer);
      const tone = isCorrectSubjectiveGrade(graded, question.points)
        ? Haptics.NotificationFeedbackType.Success
        : Haptics.NotificationFeedbackType.Warning;
      void Haptics.notificationAsync(tone).catch(() => {});
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : '批改失败，请重试');
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [answer, commitPracticeGrade, passageContent, question]);

  async function submitExam() {
    if (operation.current || !exam || exam.result) return;
    operation.current = true;
    setBusy(true);
    setSubmitError('');
    setGradingProgress(null);
    Keyboard.dismiss();
    try {
      let prepared = preparedSubmission.current;
      if (!prepared || prepared.attempt.startedAt !== exam.startedAt || prepared.attempt.answers !== exam.answers) {
        const submittedAt = Date.now();
        const durationSec = getElapsedSec();
        const nextGrades: Record<number, SubjectiveGrade> = {};
        const correct = new Set<number>();
        let totalScore = 0;
        let total = paper.totalPoints;
        const pendingSubjective: { item: Question; response: string; cacheKey: string }[] = [];
        for (const item of questions) {
          if (item.answerUnconfirmed) {
            total -= item.points;
            continue;
          }
          const response = exam.answers[item.id]?.trim();
          if (!response) continue;
          if (isChoiceAnswer(item)) {
            if (isCorrectChoice(item, response)) {
              totalScore += item.points;
              correct.add(item.id);
            }
          } else {
            const localGrade = tryLocalBlankGrade(item, response);
            const cacheKey = `${exam.startedAt}:${item.id}:${response}`;
            const cachedGrade = localGrade ?? gradedCacheRef.current.get(cacheKey);
            if (cachedGrade) {
              nextGrades[item.id] = cachedGrade;
              totalScore += cachedGrade.score;
              if (isCorrectSubjectiveGrade(cachedGrade, item.points)) correct.add(item.id);
            } else {
              pendingSubjective.push({ item, response, cacheKey });
            }
          }
        }
        if (pendingSubjective.length > 0) {
          setGradingProgress({ done: 0, total: pendingSubjective.length });
          let cursor = 0;
          let completed = 0;
          const worker = async () => {
            while (cursor < pendingSubjective.length) {
              const task = pendingSubjective[cursor++];
              const itemPassage = task.item.passageId ? paper.passages?.[task.item.passageId] : undefined;
              const itemGrade = await requestGrade(
                task.item,
                task.response,
                typeof itemPassage === 'string' ? itemPassage : itemPassage?.content,
              );
              if (!mounted.current) return;
              gradedCacheRef.current.set(task.cacheKey, itemGrade);
              nextGrades[task.item.id] = itemGrade;
              totalScore += itemGrade.score;
              if (isCorrectSubjectiveGrade(itemGrade, task.item.points)) correct.add(task.item.id);
              completed += 1;
              setGradingProgress({ done: completed, total: pendingSubjective.length });
            }
          };
          const results = await Promise.allSettled(Array.from({ length: Math.min(3, pendingSubjective.length) }, worker));
          const failure = results.find((result) => result.status === 'rejected');
          if (failure) throw failure.reason;
          if (!mounted.current) return;
        }
        prepared = {
          attempt: exam,
          submittedAt,
          durationSec,
          result: { score: Math.round(totalScore * 100) / 100, total, grades: nextGrades },
          correct,
          questions,
        };
        preparedSubmission.current = prepared;
      }
      const { result: finalResult, correct, submittedAt, durationSec, questions: scoredQuestions } = prepared;
      const lockedPredicted = predictedScore !== null ? roundScore(Math.max(0, predictedScore)) : undefined;
      const submittedIso = new Date(submittedAt).toISOString();
      let committedEntry: ExamHistoryEntry | null = null;
      let committedSnapshot: ExamReportSnapshot | null = null;
      let nextWrongCount = 0;
      await commitExamState((current) => {
        const { progress: currentProgress, session: currentSession } = current;
        if (!currentSession.exam || currentSession.exam.startedAt !== exam.startedAt
          || currentSession.exam.answers !== exam.answers || currentSession.exam.result) {
          throw new Error('作答已更新，请重新确认交卷');
        }
        let nextWrongIds = currentProgress.wrongIds;
        let nextResolvedWrongIds = currentProgress.resolvedWrongIds;
        for (const item of scoredQuestions) {
          if (item.answerUnconfirmed) {
            nextWrongIds = nextWrongIds.filter((id) => id !== item.id);
            continue;
          }
          const updated = resolveWrongQuestionProgress(
            nextWrongIds,
            nextResolvedWrongIds,
            item.id,
            correct.has(item.id),
          );
          nextWrongIds = updated.wrongIds;
          nextResolvedWrongIds = updated.resolvedWrongIds;
        }
        const reportInputs = buildReportQuestionInputs(
          scoredQuestions,
          exam.answers,
          finalResult.grades,
          currentProgress.guessedIds,
        );
        const baseSnapshot = buildExamReportSnapshot({
          questions: reportInputs,
          durationSec,
          predictedScore: lockedPredicted,
        });
        const guessedSnapshot = [...new Set((currentProgress.guessedIds ?? []).filter((id) =>
          scoredQuestions.some((q) => !q.answerUnconfirmed && q.id === id),
        ))].sort((a, b) => a - b);
        const wrongSnapshot = baseSnapshot.wrongQuestions.map((item) => item.id).sort((a, b) => a - b);
        const entry: ExamHistoryEntry = {
          score: finalResult.score,
          total: finalResult.total,
          durationSec,
          date: submittedIso,
          mode: 'exam',
          ...(lockedPredicted !== undefined ? { predictedScore: lockedPredicted } : {}),
          ...(guessedSnapshot.length > 0 ? { guessedIds: guessedSnapshot } : {}),
          ...(wrongSnapshot.length > 0 ? { wrongIds: wrongSnapshot } : {}),
          ...(Object.keys(baseSnapshot.typeStats).length > 0 ? { typeStats: baseSnapshot.typeStats } : {}),
        };
        const combinedHistories: HistoryStreakSample[] = [
          ...(allHistories ?? currentProgress.history),
          { date: submittedIso, typeStats: baseSnapshot.typeStats },
        ];
        committedEntry = entry;
        committedSnapshot = {
          ...baseSnapshot,
          weakTypeStreaks: detectWeakTypeStreaks(combinedHistories),
        };
        nextWrongCount = nextWrongIds.length;
        const reviewDueAt = nextWrongIds.length > 0 ? submittedAt + REVIEW_REMINDER_DELAY_MS : undefined;
        return {
          progress: {
            ...currentProgress,
            wrongIds: nextWrongIds,
            resolvedWrongIds: nextResolvedWrongIds,
            reviewDueAt,
            history: [entry, ...currentProgress.history],
          },
          session: { ...currentSession, exam: { ...currentSession.exam, result: finalResult } },
        };
      });
      preparedSubmission.current = null;
      if (nextWrongCount > 0) {
        void scheduleWrongReviewReminder(paper.id, paper.title, nextWrongCount);
      } else {
        void cancelWrongReviewReminder(paper.id);
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (mounted.current) {
        setSubmitOpen(false);
        setPredictedScore(null);
        if (committedEntry && committedSnapshot) {
          onOpenReport?.(committedEntry, committedSnapshot, exam.answers);
        }
      }
    } catch (failure) {
      if (mounted.current) setSubmitError(failure instanceof Error ? failure.message : '交卷失败，请重试');
    } finally {
      operation.current = false;
      if (mounted.current) {
        setBusy(false);
        setGradingProgress(null);
      }
    }
  }

  const starredSet = useMemo(() => new Set(progress.starred), [progress.starred]);
  const wrongIdSet = useMemo(() => new Set(progress.wrongIds), [progress.wrongIds]);
  // Keep drawerTiles populated even while drawerOpen transitions to false so DragSheet exit animation stays populated.
  const drawerTiles = useMemo(() => questions.map((item) => {
    const response = answers[item.id]?.trim();
    const pending = !examMode && item.type === 'multiple-choice' ? progress.pendingMultipleChoices?.[item.id] : undefined;
    let status: AnswerStatus;
    if (pending !== undefined) status = pending.trim() ? 'answered' : 'unanswered';
    else if (item.answerUnconfirmed || (examMode && !result)) status = response ? 'answered' : 'unanswered';
    else if (!response) status = result ? 'wrong' : 'unanswered';
    else if (isChoiceAnswer(item)) status = isCorrectChoice(item, response) ? 'correct' : 'wrong';
    else {
      const scored = grades?.[item.id];
      if (scored) status = isCorrectSubjectiveGrade(scored, item.points) ? 'correct' : 'wrong';
      else status = !examMode && wrongIdSet.has(item.id) ? 'wrong' : 'answered';
    }
    return { id: item.id, starred: starredSet.has(item.id), status };
  }), [answers, examMode, grades, progress.pendingMultipleChoices, questions, result, starredSet, wrongIdSet]);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const handleDrawerSelect = useCallback((target: number) => {
    if (reviewIndices && !reviewIndices.includes(target)) setReviewing(false);
    jump(target);
  }, [jump, reviewIndices]);

  const handleSelectLanguage = useCallback((value: Language) => {
    languageChanged.current = true;
    setLanguage(value);
    void AsyncStorage.setItem(languagePreferenceKey, value).catch(() => {});
  }, []);

  const handleOpenExplanation = useCallback(() => {
    Keyboard.dismiss();
    setExplanationOpen(true);
  }, []);

  const handleToggleDraft = useCallback(() => {
    setDraftOpen((open) => !open);
  }, []);

  const handleChangeDraft = useCallback((value: string) => {
    updateProgress((current) => ({
      ...current,
      drafts: { ...current.drafts, [question.id]: value },
    }), { defer: true });
  }, [question.id, updateProgress]);

  const onInputFocus = useCallback(() => {
    requestAnimationFrame(revealFocusedInput);
  }, [revealFocusedInput]);

  const handleOpenSubmit = useCallback(() => {
    Keyboard.dismiss();
    setSubmitError('');
    setPredictedScore(null);
    setSubmitOpen(true);
  }, []);

  const handleOpenCurrentReport = useCallback(() => {
    if (!onOpenReport) return;
    void Haptics.selectionAsync().catch(() => {});
    const histories = allHistories ?? progress.history;
    if (examMode && result) {
      const matched = latestModeHistory && Math.abs(latestModeHistory.score - result.score) < 0.05
        ? latestModeHistory
        : {
          score: result.score,
          total: result.total ?? gradableTotalPoints,
          durationSec: 0,
          date: new Date().toISOString(),
          mode: 'exam' as const,
        };
      const snapshot = buildSnapshotFromHistoryEntry(paper, matched, histories, {
        answers: exam?.answers ?? emptyAnswers,
        grades: result.grades,
        guessedIds: progress.guessedIds,
      });
      onOpenReport(matched, snapshot, exam?.answers ?? emptyAnswers);
      return;
    }
    const inputs = buildReportQuestionInputs(questions, progress.answers, session.practiceGrades, progress.guessedIds);
    const now = Date.now();
    const liveSnapshot = buildExamReportSnapshot({
      questions: inputs,
      durationSec: Math.max(1, Math.round((now - (practiceStartedAtRef.current || now)) / 1000)),
      histories,
    });
    const entry = latestModeHistory && latestModeHistory.mode === 'practice'
      && Math.abs(latestModeHistory.score - liveSnapshot.score) < 0.05
      ? latestModeHistory
      : {
        score: liveSnapshot.score,
        total: liveSnapshot.total,
        durationSec: liveSnapshot.durationSec,
        date: new Date().toISOString(),
        mode: 'practice' as const,
        ...(Object.keys(liveSnapshot.typeStats).length > 0 ? { typeStats: liveSnapshot.typeStats } : {}),
      };
    onOpenReport(entry, liveSnapshot, progress.answers);
  }, [
    allHistories, exam?.answers, examMode, gradableTotalPoints, latestModeHistory, onOpenReport,
    paper, progress.answers, progress.guessedIds, progress.history, questions, result, session.practiceGrades,
  ]);

  const adjustPrediction = useCallback((delta: number) => {
    void Haptics.selectionAsync().catch(() => {});
    setPredictedScore((prev) => {
      const base = prev ?? Math.round(gradableTotalPoints * 0.75);
      return roundScore(Math.max(0, Math.min(gradableTotalPoints, base + delta)));
    });
  }, [gradableTotalPoints]);

  const handleFooterPrimary = useCallback(() => {
    if (next !== undefined) onStepQuestion(1);
    else if (examMode && !result) handleOpenSubmit();
    else onExit();
  }, [examMode, handleOpenSubmit, next, onExit, onStepQuestion, result]);

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'android' ? 'padding' : undefined}>
      <ProgressLine value={answered} total={questions.length} />
      <ExamHeaderBar
        index={index}
        total={questions.length}
        examMode={examMode}
        reviewing={reviewing}
        reviewKind={reviewKind}
        busy={busy}
        starred={starred}
        exam={exam}
        result={result}
        durationMinutes={paper.durationMinutes}
        totalPoints={paper.totalPoints}
        getElapsedSec={getElapsedSec}
        onSwitchMode={switchMode}
        onToggleFavorite={toggleFavorite}
        onRestartExam={handleRestartExam}
      />

      {onOpenReport && ((examMode && Boolean(result)) || (!examMode && allPracticeEvaluated && !reviewing)) && (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="查看诊断报告"
          onPress={handleOpenCurrentReport}
          style={styles.reportBar}>
          <Sparkles size={14} color={colors.blueText} />
          <Text style={styles.reportBarLabel}>查看诊断报告</Text>
          {latestResultDelta && (
            <Text style={[
              styles.reportBarDelta,
              latestResultDelta.status === 'exact'
                ? { color: colors.greenText }
                : latestResultDelta.status === 'over'
                  ? { color: colors.redText }
                  : { color: colors.blueText },
            ]}>
              {latestResultDelta.label}
            </Text>
          )}
          <ChevronRight size={15} color={colors.blueText} />
        </PressableScale>
      )}

      <GestureDetector gesture={pan} touchAction="pan-y">
        <View
          collapsable={false}
          style={styles.viewport}
          onLayout={(event) => {
            const measuredHeight = event.nativeEvent.layout.height;
            layoutHeight.set(measuredHeight);
            setViewportHeight(measuredHeight);
            if (Keyboard.isVisible()) requestAnimationFrame(revealFocusedInput);
          }}>
          <Animated.View style={[styles.canvas, canvasStyle]} collapsable={false}>
            <AnimatedScrollView
              key={question.id}
              ref={scrollRef}
              simultaneousWith={pan}
              scrollEnabled={scrollEnabled || keyboardVisible}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
              overScrollMode="never"
              bounces={false}
              scrollEventThrottle={16}
              onScroll={onScroll}
              onContentSizeChange={(_width, measuredHeight) => {
                contentHeight.set(measuredHeight);
                setContentSize((size) => size.index === index && size.height === measuredHeight
                  ? size : { index, height: measuredHeight });
              }}
              contentContainerStyle={styles.body}>
              <QuestionStage
                question={question}
                width={width}
                passage={passage}
                passageExpanded={question.passageId ? passageExpansion[question.passageId] ?? defaultPassageExpanded : undefined}
                defaultPassageExpanded={defaultPassageExpanded}
                onTogglePassage={question.passageId ? handleTogglePassage : undefined}
                metadataLine={metadataLine}
                isBilingual={isBilingual}
                lang={lang}
                onSelectLanguage={handleSelectLanguage}
                primaryStem={primaryStem}
                translation={translation}
                questionImageUri={questionImageUri}
                onOpenZoomImage={() => setZoomImageOpen(true)}
                code={code}
                isChoice={isChoice}
                chosen={chosen}
                expectedChoices={expectedChoices}
                showResult={showResult}
                canEdit={canEdit}
                onSelectOption={handleSelectOption}
                practiceMultiple={practiceMultiple}
                pendingChoice={pendingChoice}
                onConfirmMultipleChoice={confirmMultipleChoice}
                blanks={blanks}
                values={values}
                answer={answer}
                codeTrace={codeTrace}
                busy={busy}
                examMode={examMode}
                onChangeAnswer={setAnswer}
                onInputFocus={onInputFocus}
                onGradeAnswer={() => void gradeAnswer()}
                error={error}
                canViewExplanation={canViewExplanation}
                score={score}
                onOpenExplanation={handleOpenExplanation}
                draftOpen={draftOpen}
                draftValue={progress.drafts[question.id] ?? ''}
                onToggleDraft={handleToggleDraft}
                onChangeDraft={handleChangeDraft}
                guessed={guessed}
                onToggleGuessed={toggleGuessed}
              />
            </AnimatedScrollView>
          </Animated.View>
        </View>
      </GestureDetector>

      {!keyboardVisible && (
        <ExamFooterControls
          bottomInset={bottom}
          busy={busy}
          hasPrevious={previous !== undefined}
          hasNext={next !== undefined}
          canSubmitExam={examMode && !result}
          onPrevious={() => onStepQuestion(-1)}
          onOpenDrawer={() => {
            Keyboard.dismiss();
            setDrawerOpen(true);
          }}
          onPrimaryAction={handleFooterPrimary}
        />
      )}

      <Modal visible={submitOpen} transparent animationType="none" onRequestClose={closeSubmit}>
        <Animated.View
          style={styles.submitBackdrop}
          entering={reduceMotion ? undefined : modalIn}
          exiting={reduceMotion ? undefined : modalOut}>
          <View accessibilityViewIsModal style={styles.submitPanel}>
            <View style={styles.submitMedallionFrame}>
              <Image source={resultMedallion} style={styles.medallionImage} contentFit="cover" accessible={false} />
            </View>
            <Text accessibilityRole="header" style={styles.heading}>确认交卷</Text>
            <Text style={styles.submitCount}>已答 {answered} / {questions.length} 题</Text>
            {!busy && gradableTotalPoints > 0 && (
              <View style={styles.predictBox}>
                <View style={styles.predictHeader}>
                  <Text style={styles.predictTitle}>预估分</Text>
                  <Text style={styles.predictValue}>
                    {predictedScore === null ? '跳过' : `${predictedScore} / ${gradableTotalPoints}`}
                  </Text>
                </View>
                <View style={styles.predictPills}>
                  <PressableScale
                    accessibilityRole="radio"
                    accessibilityState={{ checked: predictedScore === null }}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setPredictedScore(null);
                    }}
                    style={[styles.predictPill, predictedScore === null && styles.predictPillActive]}>
                    <Text style={[styles.predictPillText, predictedScore === null && styles.predictPillTextActive]}>
                      跳过
                    </Text>
                  </PressableScale>
                  {predictionPresets.map(({ pctLabel, value }) => {
                    const active = predictedScore === value;
                    return (
                      <PressableScale
                        key={pctLabel}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setPredictedScore(value);
                        }}
                        style={[styles.predictPill, active && styles.predictPillActive]}>
                        <Text style={[styles.predictPillText, active && styles.predictPillTextActive]}>
                          {pctLabel}
                        </Text>
                      </PressableScale>
                    );
                  })}
                </View>
                {predictedScore !== null && (
                  <View style={styles.predictStepper}>
                    <PressableScale
                      accessibilityLabel={`减少 ${predictionStep} 分`}
                      onPress={() => adjustPrediction(-predictionStep)}
                      style={styles.stepButton}>
                      <Minus size={14} color={colors.ink} />
                      <Text style={styles.stepText}>{predictionStep}</Text>
                    </PressableScale>
                    <Text style={styles.stepCurrent}>{`${predictedScore} 分`}</Text>
                    <PressableScale
                      accessibilityLabel={`增加 ${predictionStep} 分`}
                      onPress={() => adjustPrediction(predictionStep)}
                      style={styles.stepButton}>
                      <Plus size={14} color={colors.ink} />
                      <Text style={styles.stepText}>{predictionStep}</Text>
                    </PressableScale>
                  </View>
                )}
              </View>
            )}
            {!!submitError && <Text accessibilityRole="alert" style={styles.wrongText}>{submitError}</Text>}
            {busy ? (
              <View accessible accessibilityState={{ busy: true }} accessibilityLabel="评分中" style={styles.submitBusy}>
                <ActivityIndicator color={colors.blueAccent} />
                <Text style={styles.submitCount}>
                  {gradingProgress ? `评分中 (${gradingProgress.done}/${gradingProgress.total})…` : '评分中…'}
                </Text>
              </View>
            ) : (
              <>
                <PressableScale
                  style={[styles.action, styles.primary]}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    void submitExam();
                  }}>
                  <Text style={styles.primaryText}>{submitError ? '重试交卷' : '确认交卷'}</Text>
                </PressableScale>
                {unansweredIndex >= 0 && (
                  <PressableScale
                    style={styles.action}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      closeSubmit();
                      jump(unansweredIndex);
                    }}>
                    <Text style={styles.smallButton}>查看未答题</Text>
                  </PressableScale>
                )}
                <PressableScale
                  style={styles.action}
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {});
                    closeSubmit();
                  }}>
                  <Text style={styles.smallButton}>返回作答</Text>
                </PressableScale>
              </>
            )}
          </View>
        </Animated.View>
      </Modal>

      <ExplanationSheet
        visible={explanationOpen && canViewExplanation}
        onClose={closeExplanation}
        question={question}
        passage={passage}
        language={lang}
        grade={grade}
        score={score}
        paperId={paper.id}
        paperTitle={paper.title}
      />

      <AnswerSheetDrawer
        visible={drawerOpen}
        currentIndex={index}
        tiles={drawerTiles}
        onClose={closeDrawer}
        onSelect={handleDrawerSelect}
        onSubmitExam={examMode && !result ? handleOpenSubmit : undefined}
        submitLabel={examMode && !result ? `交卷（已答 ${answered}/${questions.length}）` : undefined}
      />

      <Modal visible={zoomImageOpen && !!questionImageUri} transparent animationType="fade" onRequestClose={() => setZoomImageOpen(false)}>
        <View style={styles.lightboxBackdrop}>
          <ScrollView
            style={styles.lightboxScroll}
            contentContainerStyle={styles.lightboxContent}
            maximumZoomScale={3}
            minimumZoomScale={1}
            centerContent
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}>
            {!!questionImageUri && (
              <Image
                source={questionImageUri}
                contentFit="contain"
                style={[styles.lightboxImage, { width, height: height * 0.8 }]}
                accessibilityLabel="试题配图放大视图"
              />
            )}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭大图"
            onPress={() => setZoomImageOpen(false)}
            style={[styles.lightboxClose, { top: Math.max(top, 16) + 8 }]}>
            <X size={20} color="#FFFFFF" />
          </Pressable>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors, fontScale = 1, appFontFamily?: string) => {
  const fontRule = appFontFamily ? { fontFamily: appFontFamily } : undefined;
  return StyleSheet.create({
    root: { flex: 1, overflow: 'hidden', backgroundColor: colors.canvas },
    viewport: { flex: 1, overflow: 'hidden' },
    canvas: { flex: 1 },
    body: { paddingHorizontal: 22, paddingTop: 14, paddingBottom: 24, gap: 14 },
    heading: {
      color: colors.ink,
      fontSize: scaleFontSize(18, fontScale),
      fontWeight: '700',
      lineHeight: scaleFontSize(25, fontScale),
      letterSpacing: -0.3,
      textAlign: 'center',
      ...fontRule,
    },
    wrongText: {
      color: colors.redText,
      fontSize: scaleFontSize(13, fontScale),
      textAlign: 'center',
      ...fontRule,
    },
    submitBackdrop: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 20,
      backgroundColor: colors.overlay,
    },
    submitPanel: {
      width: '100%',
      maxWidth: 420,
      padding: 22,
      gap: 12,
      borderRadius: 24,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    submitMedallionFrame: {
      width: 60,
      height: 60,
      borderRadius: 30,
      alignSelf: 'center',
      overflow: 'hidden',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSubtle,
    },
    medallionImage: { width: '100%', height: '100%' },
    submitCount: {
      color: colors.textSecondary,
      fontSize: 15,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    reportBar: {
      marginHorizontal: 20,
      marginTop: 8,
      minHeight: 38,
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.blueSoft,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.blueBorder,
    },
    reportBarLabel: {
      flex: 1,
      color: colors.blueText,
      fontSize: scaleFontSize(12.5, fontScale),
      fontWeight: '600',
      ...fontRule,
    },
    reportBarDelta: {
      fontSize: scaleFontSize(11.5, fontScale),
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
      ...fontRule,
    },
    predictBox: {
      borderRadius: 16,
      borderCurve: 'continuous',
      padding: 12,
      gap: 10,
      backgroundColor: colors.surfaceSubtle,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    predictHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    predictTitle: {
      color: colors.textSecondary,
      fontSize: scaleFontSize(12.5, fontScale),
      fontWeight: '600',
      ...fontRule,
    },
    predictValue: {
      color: colors.ink,
      fontSize: scaleFontSize(13, fontScale),
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
      ...fontRule,
    },
    predictPills: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    predictPill: {
      flexGrow: 1,
      minWidth: 50,
      minHeight: 32,
      paddingHorizontal: 8,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    predictPillActive: {
      backgroundColor: colors.blueSoft,
      borderColor: colors.blueBorder,
    },
    predictPillText: {
      color: colors.textSecondary,
      fontSize: scaleFontSize(12, fontScale),
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
      ...fontRule,
    },
    predictPillTextActive: {
      color: colors.blueText,
      fontWeight: '700',
    },
    predictStepper: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    stepButton: {
      minHeight: 34,
      paddingHorizontal: 14,
      borderRadius: 999,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    stepText: {
      color: colors.ink,
      fontSize: 12.5,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    stepCurrent: {
      color: colors.ink,
      fontSize: 14,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    submitBusy: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    action: {
      minHeight: 46,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 14,
      borderRadius: 999,
      backgroundColor: colors.surfaceSubtle,
      overflow: 'hidden',
    },
    primary: { backgroundColor: colors.primary },
    smallButton: {
      flexShrink: 1,
      fontSize: scaleFontSize(13.5, fontScale),
      fontWeight: '600',
      color: colors.ink,
      ...fontRule,
    },
    primaryText: {
      flexShrink: 1,
      fontSize: scaleFontSize(13.5, fontScale),
      fontWeight: '600',
      color: colors.onPrimary,
      ...fontRule,
    },
    lightboxBackdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.94)' },
    lightboxScroll: { flex: 1 },
    lightboxContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
    lightboxImage: { backgroundColor: 'transparent' },
    lightboxClose: {
      position: 'absolute',
      right: 20,
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: 'rgba(255, 255, 255, 0.16)',
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
};
