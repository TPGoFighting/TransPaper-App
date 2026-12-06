import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { Check, ChevronDown, ChevronRight, ChevronUp, ClipboardList, Star, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, AppState, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import {
  GestureDetector, GestureStateManager, ScrollView as RNGHScrollView, usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, cubicBezier, FadeIn, FadeOut, ReduceMotion, scrollTo, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion,
  useSharedValue, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { BASE_URL, gradeSubjectiveAnswer, type Question, type QuestionOption, type SamplePaper, type SubjectiveGrade } from '@/api/tpaper';
import { AnswerSheetDrawer, type AnswerStatus } from '@/components/exam/AnswerSheetDrawer';
import { isChoiceAnswer, isCorrectChoice, normalizeChoice, selectedChoices } from '@/components/exam/choice-answers';
import { shouldUseTwoColumnOptions } from '@/components/exam/explanation-layout';
import { MathFormula, MathRichText } from '@/components/exam/MathContent';
import { ExplanationSheet } from '@/components/exam/ExplanationSheet';
import { splitRichCode } from '@/components/exam/math-html';
import { hasPaperTranslations } from '@/components/exam/paper-enricher';
import { shouldShowSectionBadge } from '@/lib/paper-view';
import { PassageCard } from '@/components/exam/PassageCard';
import { CodeCard, VisualBlock } from '@/components/exam/VisualBlock';
import { PressableScale } from '@/components/motion/PressableScale';
import { ProgressLine } from '@/components/motion/ProgressLine';
import { useToast } from '@/components/motion/ToastHost';
import { EASE_OUT, project, rubberband } from '@/components/motion/worklets';
import { getResumeQuestionIndex, languagePreferenceKey, type ExamProgress, type ExamState, type NativeSession, type PaperLanguage } from '@/storage/exam-store';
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

const questionTypes = {
  'single-choice': '单选题',
  'multiple-choice': '多选题',
  'fill-blank': '填空题',
  'long-answer': '主观题',
};


const languages = [['bi', '双语'], ['en', 'EN'], ['zh', '中']] as const;
type Language = PaperLanguage;

function localized(lang: Language, fallback: string, en?: string, zh?: string) {
  const english = en?.trim();
  const chinese = zh?.trim();
  if (lang === 'en') return english || fallback || chinese || '';
  if (lang === 'zh') return chinese || fallback || english || '';
  const sharedCode = /\n\n```[\s\S]*$/.exec(english ?? '')?.[0];
  if (english && sharedCode && chinese?.endsWith(sharedCode) && english !== chinese) {
    return [english.slice(0, -sharedCode.length), chinese].join('\n\n');
  }
  return [...new Set([english, chinese].filter(Boolean))].join('\n\n') || fallback;
}

function blankValues(answer: string, count: number): string[] {
  let values = [answer];
  if (answer.startsWith('@blanks:')) {
    try {
      const saved: unknown = JSON.parse(answer.slice('@blanks:'.length));
      if (Array.isArray(saved) && saved.every((value) => typeof value === 'string')) values = saved;
    } catch {
      // Preserve pre-existing plain-text responses.
    }
  }
  return Array.from({ length: count }, (_, index) => values[index] ?? '');
}

function blankLabel(blank: NonNullable<Question['blanks']>[number], index: number) {
  return blank.label?.trim() || '第 ' + (index + 1) + ' 空';
}

const AnimatedScrollView = Animated.createAnimatedComponent(RNGHScrollView);
const scrollOverflowTolerance = 8;

const emptyAnswers: ExamProgress['answers'] = {};
const lightImpact = Haptics.ImpactFeedbackStyle.Light;
const cardTurn = { duration: 150, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
const pageSpring = { duration: 300, dampingRatio: 0.8, reduceMotion: ReduceMotion.System };
const modalIn = FadeIn.duration(180);
const modalOut = FadeOut.duration(140);
const badgeSpring = { duration: 260, dampingRatio: 0.65 };
const stampTiming = { duration: 120, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
const chevronTransition = {
  transitionProperty: 'transform',
  transitionDuration: '180ms',
  transitionTimingFunction: cubicBezier(0.77, 0, 0.175, 1),
} as const;
const scan = {
  animationName: { from: { transform: [{ translateX: '-100%' }] }, to: { transform: [{ translateX: '400%' }] } },
  animationDuration: '950ms', animationIterationCount: 'infinite', animationTimingFunction: 'linear',
} as const;
const twoDigits = (n: number) => String(n).padStart(2, '0');
type RunnerStyles = ReturnType<typeof createStyles>;

const ExamTimer = memo(function ExamTimer({
  durationMinutes, getElapsedSec, style, warningStyle,
}: {
  durationMinutes: number;
  getElapsedSec: () => number;
  style: RunnerStyles['timer'];
  warningStyle: RunnerStyles['timerWarning'];
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const limitSec = Math.max(0, Math.round(durationMinutes * 60));
  const elapsedSec = getElapsedSec();
  const remainingSec = limitSec - elapsedSec;
  const overdue = remainingSec < 0;
  const displaySec = Math.abs(remainingSec);
  const minutes = Math.floor(displaySec / 60);
  const seconds = displaySec % 60;
  const warning = overdue || remainingSec < 300;
  const text = overdue
    ? `超时 +${twoDigits(minutes)}:${twoDigits(seconds)}`
    : `剩余 ${twoDigits(minutes)}:${twoDigits(seconds)}`;
  const a11yLabel = overdue
    ? `已超时 ${minutes} 分 ${seconds} 秒`
    : `剩余 ${minutes} 分 ${seconds} 秒`;
  return (
    <Text numberOfLines={1} style={[style, warning && warningStyle]} accessibilityLabel={a11yLabel}>
      {text}
    </Text>
  );
});

function AccordionChevron({ expanded, reduced }: { expanded: boolean; reduced: boolean }) {
  const { colors } = useTheme();
  return (
    <Animated.View style={[!reduced && chevronTransition, { transform: [{ rotate: expanded ? '180deg' : '0deg' }] }]}>
      <ChevronDown size={17} color={colors.textSecondary} />
    </Animated.View>
  );
}

type ChoiceOptionRowProps = {
  option: QuestionOption; text: string; secondary?: string; bilingual?: boolean; compact?: boolean;
  selected: boolean; expected: boolean; showResult: boolean; editable: boolean;
  styles: RunnerStyles;
  onSelect: (optionKey: string) => 'correct' | 'wrong' | undefined;
};

const ChoiceOptionRow = memo(function ChoiceOptionRow({ option, text, secondary, bilingual, compact, selected, expected, showResult, editable, styles, onSelect }: ChoiceOptionRowProps) {
  const { colors } = useTheme();
  const correct = showResult && expected;
  const wrong = showResult && selected && !expected;
  const accent = correct ? colors.green : wrong ? colors.red : undefined;
  const border = accent ?? colors.blueAccent;
  const tint = correct ? colors.greenSoft : wrong ? colors.redSoft : colors.blueSoft;
  const badgeFill = correct ? colors.greenText : wrong ? colors.redText : colors.blueAccent;
  const highlighted = !!accent || selected;
  const reduced = useReducedMotion();
  const justAnsweredRef = useRef<'correct' | 'wrong' | undefined>(undefined);
  const highlight = useSharedValue(Number(highlighted));
  const badgeScale = useSharedValue(1);
  const shake = useSharedValue(0);

  useLayoutEffect(() => {
    const opacity = Number(highlighted);
    highlight.set(reduced ? opacity : withTiming(opacity, stampTiming));
    if (!reduced && highlighted) {
      badgeScale.set(0.88);
      badgeScale.set(withSpring(1, badgeSpring));
    }
  }, [badgeScale, border, highlight, highlighted, reduced]);

  useLayoutEffect(() => {
    const verdict = justAnsweredRef.current;
    justAnsweredRef.current = undefined;
    if (!verdict) return;
    const tone = verdict === 'correct' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error;
    void Haptics.notificationAsync(tone).catch(() => {});
    if (verdict === 'wrong' && !reduced) {
      const tick = { ...stampTiming, duration: 36 };
      shake.set(withSequence(withTiming(-4, tick), withTiming(4, tick), withTiming(-2, tick), withTiming(0, tick)));
    }
  });

  const handlePress = useCallback(() => {
    const verdict = onSelect(option.key);
    justAnsweredRef.current = verdict;
    if (!verdict) void Haptics.selectionAsync().catch(() => {});
  }, [onSelect, option.key]);

  const optionHighlight = useAnimatedStyle(() => ({ opacity: highlight.get() }));
  const badgeMotion = useAnimatedStyle(() => ({ transform: [{ scale: badgeScale.get() }] }));
  const shakeStyle = useAnimatedStyle(() => { "worklet"; return { transform: [{ translateX: shake.get() }] }; });
  const optionTextStyle = useMemo(
    () => (bilingual ? [styles.optionText, styles.optionPrimary] : styles.optionText),
    [bilingual, styles.optionPrimary, styles.optionText],
  );
  const VerdictIcon = correct ? Check : X;

  return (
    <Animated.View style={[compact && styles.optionGridItem, shakeStyle]}>
      <PressableScale
        disabled={!editable}
        accessibilityState={{ selected }}
        accessibilityLabel={`${option.key}，${text}${secondary ? `，${secondary}` : ''}${correct ? '，正确答案' : wrong ? '，错误选项' : ''}`}
        onPress={handlePress}
        style={[styles.option, compact && styles.optionCompact]}>
        <Animated.View pointerEvents="none" style={[styles.optionHighlight, { borderColor: border, backgroundColor: tint }, optionHighlight]} />
        <View style={[styles.optionLine, compact && styles.optionLineCompact]}>
          <Animated.View style={[styles.optionKeyBadge, highlighted && { backgroundColor: badgeFill }, badgeMotion]}>
            <Text style={[styles.optionKey, highlighted && { color: colors.onPrimary }]}>{option.key}</Text>
          </Animated.View>
          <View style={styles.optionCopy}>
            <MathRichText codeVariant="option" style={optionTextStyle} text={text} />
            {!!secondary && <MathRichText codeVariant="option" style={styles.optionSecondary} text={secondary} />}
          </View>
          {accent && <VerdictIcon size={14} color={accent} strokeWidth={2.5} />}
        </View>
      </PressableScale>
    </Animated.View>
  );
});

function normalizeBlankAnswer(value: string) {
  return value.replace(/\u3000/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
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

function playSwipeHaptic() {
  void Haptics.impactAsync(lightImpact).catch(() => {});
}

export function NativeExamRunner({
  paper, progress, session, initialIndex, initialMode, reviewIds, reviewKind, openOverview, onExit, updateProgress, updateSession,
  updateExamState, commitExamState,
}: Props) {
  const { colors, fontScale, appFontFamily } = useTheme();
  const { showToast } = useToast();
  const styles = useMemo(() => createStyles(colors, fontScale, appFontFamily), [appFontFamily, colors, fontScale]);
  const { questions } = paper;
  const { top, bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [{ index: positionIndex, lastDirection, entryVelocity }, setPosition] = useState({
    index: initialIndex, lastDirection: 0, entryVelocity: 0,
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
  const [gradingProgress, setGradingProgress] = useState<{ done: number; total: number } | null>(null);
  const preparedSubmission = useRef<PreparedSubmission | null>(null);
  const gradedCacheRef = useRef(new Map<string, SubjectiveGrade>());
  const lastEdgeHintAt = useRef(0);
  const activeTimerRef = useRef<{ startedAt: number; accumulatedMs: number; resumedAt: number | null } | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  const scrollRef = useAnimatedRef<ComponentRef<typeof RNGHScrollView>>();
  const [error, setError] = useState('');
  const operation = useRef(false);
  const mounted = useRef(true);
  const translateY = useSharedValue(0);
  const questionOpacity = useSharedValue(1);
  const starScale = useSharedValue(1);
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
  const isWrongReview = reviewing && reviewKind !== 'starred';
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

  useEffect(() => {
    mounted.current = true;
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
      input.measureInWindow((_left, top, _inputWidth, inputHeight) => {
        if (TextInput.State.currentlyFocusedInput() !== input || scrollRef.current !== scroll) return;
        const bottomEdge = Math.min(viewportTop + viewportSize, keyboard.screenY) - 8;
        const visibleBottom = Math.min(top + inputHeight, top + Math.max(0, bottomEdge - viewportTop));
        const offset = visibleBottom > bottomEdge ? visibleBottom - bottomEdge : Math.min(0, top - viewportTop);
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
    if (lastDirection && !reduceMotion) {
      translateY.set(lastDirection * 8);
      questionOpacity.set(0.82);
      translateY.set(entryVelocity
        ? withSpring(0, { ...pageSpring, duration: 150, velocity: Math.max(-120, Math.min(120, entryVelocity)), overshootClamping: true })
        : withTiming(0, cardTurn));
      questionOpacity.set(withTiming(1, cardTurn));
    } else {
      translateY.set(0);
      questionOpacity.set(1);
    }
    committing.set(false);
  }, [index, lastDirection, entryVelocity, translateY, questionOpacity, scrollY, contentHeight, committing, reduceMotion]);

  const closeExplanation = useCallback(() => setExplanationOpen(false), []);
  const handleTogglePassage = useCallback(() => {
    const pid = question.passageId;
    if (!pid) return;
    setPassageExpansion((current) => ({ ...current, [pid]: !(current[pid] ?? defaultPassageExpanded) }));
  }, [defaultPassageExpanded, question.passageId]);
  const jump = useCallback((target: number, velocity = 0) => {
    if (target === index) return;
    Keyboard.dismiss();
    setDraftOpen(false);
    setExplanationOpen(false);
    setZoomImageOpen(false);
    setError('');
    setPosition((current) => current.index === positionIndex
      ? { index: target, lastDirection: target > index ? 1 : -1, entryVelocity: velocity }
      : current);
  }, [index, positionIndex]);

  const onStepQuestion = useCallback((direction: number, velocity = 0) => {
    const target = direction === 1 ? next : previous;
    if (target !== undefined) jump(target, velocity);
  }, [jump, next, previous]);

  const onSwipe = useCallback((direction: number, velocity: number) => {
    playSwipeHaptic();
    onStepQuestion(direction, velocity);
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
    "worklet";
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
      "worklet";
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
      "worklet";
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
      // A drag started inside the scroll range belongs to the ScrollView until release.
      const edges = edgesAtTouchStart.get();
      if (dy > 0 ? !edges.top : !edges.bottom) {
        GestureStateManager.fail(handlerTag);
        return;
      }
      dragDirection.set(dy > 0 ? 1 : -1);
      GestureStateManager.activate(handlerTag);
    },
    onActivate: () => {
      "worklet";
      cancelAnimation(translateY);
      cancelAnimation(questionOpacity);
      startY.set(translateY.get());
    },
    onUpdate: ({ translationY }) => {
      "worklet";
      const direction = dragDirection.get();
      if (reduceMotion || !direction) return;
      const dy = direction * Math.max(0, direction * translationY);
      const atBoundary = direction > 0 ? previous === undefined : next === undefined;
      const offset = startY.get() + (atBoundary ? rubberband(dy, height) : dy);
      translateY.set(offset);
      questionOpacity.set(1 - Math.min(0.18, Math.abs(offset) / height * 0.4));
    },
    onDeactivate: ({ translationY, velocityY, canceled }) => {
      "worklet";
      const direction = dragDirection.get();
      if (!direction) return;
      const velocity = canceled ? 0 : velocityY;
      const threshold = Math.min(height * 0.14, 96);
      const projected = translationY + Math.max(-threshold, Math.min(threshold, project(velocity)));
      const target = direction > 0 ? previous : next;
      if (!canceled && target !== undefined && direction * translationY >= 16 && direction * projected >= threshold) {
        committing.set(true);
        scheduleOnRN(onSwipe, -direction, velocity);
      } else if (!reduceMotion) {
        translateY.set(withSpring(0, { ...pageSpring, velocity }));
        questionOpacity.set(withTiming(1, cardTurn));
      }
    },
  });

  const canvasStyle = useAnimatedStyle(() => {
    "worklet";
    const offset = translateY.get();
    return {
      opacity: questionOpacity.get(),
      transform: [{ translateY: offset }, { scale: 1 - Math.min(0.025, Math.abs(offset) / height * 0.08) }],
    };
  });
  const starStyle = useAnimatedStyle(() => {
    "worklet";
    return { transform: [{ scale: starScale.get() }] };
  });

  function setAnswer(update: string | ((previous: string) => string), options?: StateUpdateOptions) {
    if (operation.current) return;
    const resolve = (previous: ExamProgress['answers']) =>
      typeof update === 'string' ? update : update(previous[question.id] ?? '');
    if (examMode) {
      updateSession((current) => current.exam && !current.exam.result ? ({
        ...current, exam: { ...current.exam, answers: { ...current.exam.answers, [question.id]: resolve(current.exam.answers) } },
      }) : current, options);
    } else {
      updateExamState(({ progress, session }) => {
        const value = resolve(progress.answers);
        const wrong = new Set(progress.wrongIds);
        if (question.answerUnconfirmed) {
          wrong.delete(question.id);
        } else if (isChoice && value) {
          if (isCorrectChoice(question, value)) {
            if (isWrongReview || !wrong.has(question.id)) wrong.delete(question.id);
          } else {
            wrong.add(question.id);
          }
        }
        const next = { ...progress, answers: { ...progress.answers, [question.id]: value }, wrongIds: [...wrong] };
        if (practiceMultiple) {
          const pending = { ...progress.pendingMultipleChoices };
          delete pending[question.id];
          next.pendingMultipleChoices = pending;
        }
        if (!session.practiceGrades?.[question.id]) return { progress: next, session };
        const practiceGrades = { ...session.practiceGrades };
        delete practiceGrades[question.id];
        return { progress: next, session: { ...session, practiceGrades } };
      }, options);
    }
    setError('');
  }

  function selectOption(key: string) {
    if (operation.current) return;
    const multiple = question.type === 'multiple-choice';
    if (multiple) {
      const toggle = (previous: string) => {
        const selected = selectedChoices(question, previous);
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

  function confirmMultipleChoice() {
    if (!pendingChoice) return;
    setAnswer(pendingChoice);
    if (question.answerUnconfirmed) return;
    const tone = isCorrectChoice(question, pendingChoice) ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error;
    void Haptics.notificationAsync(tone).catch(() => {});
  }

  function toggleFavorite() {
    updateProgress((current) => ({
      ...current,
      starred: current.starred.includes(question.id)
        ? current.starred.filter((id) => id !== question.id)
        : [...current.starred, question.id],
    }));
    if (!reduceMotion) {
      starScale.set(1.15);
      starScale.set(withSpring(1, { duration: 260, dampingRatio: 0.8, reduceMotion: ReduceMotion.System }));
    }
  }

  function switchMode(nextMode: ExamMode) {
    Keyboard.dismiss();
    setError('');
    if (nextMode === 'exam') setReviewing(false);
    setDraftOpen(false);
    setExplanationOpen(false);
    setMode(nextMode);
    jump(nextMode === 'exam'
      ? getResumeQuestionIndex(questions, exam?.lastQuestionId, exam?.answers ?? emptyAnswers)
      : getResumeQuestionIndex(questions, progress.lastPracticeQuestionId, progress.answers));
  }

  function closeSubmit() {
    if (operation.current) return;
    preparedSubmission.current = null;
    setSubmitOpen(false);
  }

  async function gradeAnswer() {
    if (operation.current || question.answerUnconfirmed || !answer.trim()) return;
    setError('');
    Keyboard.dismiss();
    const localGrade = tryLocalBlankGrade(question, answer);
    if (localGrade) {
      updateExamState((current) => {
        if (current.progress.answers[question.id] !== answer) return current;
        const { progress, session } = current;
        const wrong = new Set(progress.wrongIds);
        if (localGrade.score >= question.points) wrong.delete(question.id);
        else wrong.add(question.id);
        return {
          progress: { ...progress, wrongIds: [...wrong] },
          session: { ...session, practiceGrades: { ...session.practiceGrades, [question.id]: localGrade } },
        };
      });
      return;
    }
    operation.current = true;
    setBusy(true);
    try {
      const graded = await requestGrade(question, answer, passageContent);
      if (!mounted.current) return;
      updateExamState((current) => {
        if (current.progress.answers[question.id] !== answer) return current;
        const { progress, session } = current;
        const wrong = new Set(progress.wrongIds);
        if (graded.score >= question.points) wrong.delete(question.id);
        else wrong.add(question.id);
        return {
          progress: { ...progress, wrongIds: [...wrong] },
          session: { ...session, practiceGrades: { ...session.practiceGrades, [question.id]: graded } },
        };
      });
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : '批改失败，请重试');
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  }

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
        const grades: Record<number, SubjectiveGrade> = {};
        const correct = new Set<number>();
        let score = 0;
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
              score += item.points;
              correct.add(item.id);
            }
          } else {
            const localGrade = tryLocalBlankGrade(item, response);
            const cacheKey = `${exam.startedAt}:${item.id}:${response}`;
            const cachedGrade = localGrade ?? gradedCacheRef.current.get(cacheKey);
            if (cachedGrade) {
              grades[item.id] = cachedGrade;
              score += cachedGrade.score;
              if (cachedGrade.score >= item.points) correct.add(item.id);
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
              const itemGrade = await requestGrade(task.item, task.response,
                typeof itemPassage === 'string' ? itemPassage : itemPassage?.content);
              if (!mounted.current) return;
              gradedCacheRef.current.set(task.cacheKey, itemGrade);
              grades[task.item.id] = itemGrade;
              score += itemGrade.score;
              if (itemGrade.score >= task.item.points) correct.add(task.item.id);
              completed += 1;
              setGradingProgress({ done: completed, total: pendingSubjective.length });
            }
          };
          await Promise.all(Array.from({ length: Math.min(3, pendingSubjective.length) }, worker));
          if (!mounted.current) return;
        }
        prepared = {
          attempt: exam, submittedAt, durationSec,
          result: { score: Math.round(score * 100) / 100, total, grades }, correct, questions,
        };
        preparedSubmission.current = prepared;
      }
      const { result, correct, submittedAt, durationSec, questions: scoredQuestions } = prepared;
      await commitExamState((current) => {
        const { progress, session } = current;
        if (!session.exam || session.exam.startedAt !== exam.startedAt || session.exam.answers !== exam.answers || session.exam.result) {
          throw new Error('作答已更新，请重新确认交卷');
        }
        const wrong = new Set(progress.wrongIds);
        scoredQuestions.forEach((item) => {
          if (item.answerUnconfirmed || correct.has(item.id)) wrong.delete(item.id);
          else wrong.add(item.id);
        });
        return {
          progress: {
            ...progress,
            wrongIds: [...wrong],
            history: [{
              score: result.score, total: result.total,
              durationSec,
              date: new Date(submittedAt).toISOString(),
            }, ...progress.history],
          },
          session: { ...session, exam: { ...session.exam, result } },
        };
      });
      preparedSubmission.current = null;
      if (mounted.current) setSubmitOpen(false);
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
  const drawerTiles = useMemo(() => {
    if (!drawerOpen) return [];
    return questions.map((item) => {
      const response = answers[item.id]?.trim();
      const pending = !examMode && item.type === 'multiple-choice' ? progress.pendingMultipleChoices?.[item.id] : undefined;
      let status: AnswerStatus;
      if (pending !== undefined) status = pending.trim() ? 'answered' : 'unanswered';
      else if (item.answerUnconfirmed || (examMode && !result)) status = response ? 'answered' : 'unanswered';
      else if (!response) status = result ? 'wrong' : 'unanswered';
      else if (isChoiceAnswer(item)) status = isCorrectChoice(item, response) ? 'correct' : 'wrong';
      else {
        const scored = grades?.[item.id];
        if (scored) status = scored.score >= item.points ? 'correct' : 'wrong';
        else status = !examMode && wrongIdSet.has(item.id) ? 'wrong' : 'answered';
      }
      return { id: item.id, starred: starredSet.has(item.id), status };
    });
  }, [answers, drawerOpen, examMode, grades, progress.pendingMultipleChoices, questions, result, starredSet, wrongIdSet]);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const handleDrawerSelect = useCallback((target: number) => {
    if (reviewIndices && !reviewIndices.includes(target)) setReviewing(false);
    jump(target);
  }, [jump, reviewIndices]);

  function onInputFocus() {
    requestAnimationFrame(revealFocusedInput);
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'android' ? 'padding' : undefined}>
      <ProgressLine value={answered} total={questions.length} />
      <View style={styles.top}>
        <Text style={styles.positionBadge} numberOfLines={1} accessibilityLabel={`第 ${index + 1} 题，共 ${questions.length} 题`}>
          {twoDigits(index + 1)}/{twoDigits(questions.length)}
        </Text>
        <View style={styles.modeGroup}>
          <PressableScale onPress={() => switchMode('practice')} disabled={busy || !examMode} accessibilityState={{ selected: !examMode }} style={styles.modeToggle}>
            <Text numberOfLines={1} style={[styles.modeLabel, !examMode && styles.activeMode]}>
              {reviewing ? (reviewKind === 'starred' ? '收藏回顾' : '错题回顾') : '刷题'}
            </Text>
          </PressableScale>
          <PressableScale onPress={() => switchMode('exam')} disabled={busy || examMode} accessibilityState={{ selected: examMode }} style={styles.modeToggle}>
            <Text numberOfLines={1} style={[styles.modeLabel, examMode && styles.activeMode]}>模拟考</Text>
          </PressableScale>
        </View>
        {examMode && !result && exam && (
          <ExamTimer
            key={exam.startedAt}
            durationMinutes={paper.durationMinutes}
            getElapsedSec={getElapsedSec}
            style={styles.timer}
            warningStyle={styles.timerWarning}
          />
        )}
        <PressableScale
          accessibilityLabel={starred ? '取消收藏此题' : '收藏此题'}
          accessibilityState={{ selected: starred }}
          onPress={toggleFavorite}
          disabled={busy}
          style={[styles.icon, styles.starButton, starred && styles.starred]}>
          <Animated.View style={starStyle}>
            <Star size={18} color={starred ? colors.yellow : colors.textSecondary} fill={starred ? colors.yellow : 'none'} />
          </Animated.View>
        </PressableScale>
      </View>
      {result && (
        <View style={styles.result}>
          <View style={styles.resultTitleGroup}>
            <View style={styles.resultMedallionFrame}>
              <Image source={resultMedallion} style={styles.medallionImage} contentFit="cover" accessible={false} />
            </View>
            <Text accessibilityRole="header" style={styles.heading}>成绩 {result.score} / {result.total ?? paper.totalPoints} 分</Text>
          </View>
          <PressableScale style={styles.mode} onPress={() => {
            updateSession((current) => ({
              ...current, exam: { answers: {}, startedAt: Date.now(), lastQuestionId: questions[0].id },
            }));
            jump(0);
          }}>
            <Text style={styles.smallButton}>重新模拟</Text>
          </PressableScale>
        </View>
      )}
      <GestureDetector gesture={pan} touchAction="pan-y">
        <View collapsable={false} style={styles.viewport} onLayout={(event) => {
          const measuredHeight = event.nativeEvent.layout.height;
          layoutHeight.set(measuredHeight);
          setViewportHeight(measuredHeight);
          if (Keyboard.isVisible()) requestAnimationFrame(revealFocusedInput);
        }}>
          <Animated.View style={[styles.canvas, canvasStyle]} collapsable={false}>
            <AnimatedScrollView key={question.id} ref={scrollRef} simultaneousWith={pan} scrollEnabled={scrollEnabled || keyboardVisible}
              nestedScrollEnabled keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
              overScrollMode="never" bounces={false} scrollEventThrottle={16} onScroll={onScroll}
              onContentSizeChange={(_width, measuredHeight) => {
                contentHeight.set(measuredHeight);
                setContentSize((size) => size.index === index && size.height === measuredHeight
                  ? size : { index, height: measuredHeight });
              }}
              contentContainerStyle={styles.body}>
              <View style={styles.badges}>
                <Text style={styles.badge}>{questionTypeLabel}</Text>
                {!!showSection && <Text style={styles.badge}>{section}</Text>}
                <Text style={styles.badge}>{question.points} 分</Text>
                {isBilingual && (
                  <View style={styles.languageGroup} accessibilityRole="radiogroup" accessibilityLabel="题目语言">
                    {languages.map(([value, label]) => (
                      <PressableScale key={value} accessibilityRole="radio" accessibilityState={{ checked: lang === value }}
                        onPress={() => {
                          languageChanged.current = true;
                          setLanguage(value);
                          void AsyncStorage.setItem(languagePreferenceKey, value).catch(() => {});
                        }}
                        style={[styles.languageSegment, lang === value && styles.languageSelected]}>
                        <Text numberOfLines={1} style={[styles.languageLabel, lang === value && styles.languageSelectedLabel]}>{label}</Text>
                      </PressableScale>
                    ))}
                  </View>
                )}
              </View>
              {passage !== undefined && (
                <PassageCard
                  passage={passage}
                  mode="stem"
                  language={lang}
                  defaultExpanded={defaultPassageExpanded}
                  expanded={question.passageId ? passageExpansion[question.passageId] ?? defaultPassageExpanded : undefined}
                  onToggleExpand={question.passageId ? handleTogglePassage : undefined}
                />
              )}
              <View style={styles.questionCard}>
                <MathRichText interactive accessibilityRole="header" style={styles.stemPrimary} text={primaryStem} />
                {translation && (
                  <View style={styles.stemTranslation}>
                    <MathRichText interactive style={styles.stemSecondary} text={translation} />
                  </View>
                )}
              </View>
              {!!question.formula && <MathFormula latex={question.formula} />}
              {!!questionImageUri && (
                <Pressable accessibilityRole="button" accessibilityLabel="点击放大查看配图" onPress={() => setZoomImageOpen(true)}>
                  <Image
                    source={questionImageUri}
                    contentFit="contain"
                    style={styles.questionImage}
                    accessibilityLabel="试题配图"
                  />
                </Pressable>
              )}
              {question.stemVisualHtml?.map((html, i) => <VisualBlock key={i} html={html} />)}
              {!!code?.body && <CodeCard code={code.body} lang={code.lang} />}
              {isChoice ? (() => {
                const useTwoColumnOptions = width >= 350 && shouldUseTwoColumnOptions(question, isBilingual, lang);
                return (
                  <View style={styles.answers}>
                    <View style={useTwoColumnOptions ? styles.answersGrid : styles.answers}>
                      {(question.options ?? []).map((option) => {
                        const key = normalizeChoice(option.key);
                        const chinese = option.textZh?.trim();
                        const english = option.textEn?.trim() || (chinese && chinese !== option.text.trim() ? option.text : undefined);
                        const bilingualOption = isBilingual && lang === 'bi' && Boolean(english && chinese && english !== chinese);
                        return (
                          <ChoiceOptionRow
                            key={option.key}
                            option={option}
                            text={bilingualOption && english ? english : localized(lang, option.text, english, chinese)}
                            secondary={bilingualOption && english !== chinese ? chinese : undefined}
                            bilingual={bilingualOption}
                            compact={useTwoColumnOptions}
                            selected={chosen.includes(key)}
                            expected={expectedChoices.includes(key)}
                            showResult={showResult && !question.answerUnconfirmed}
                            editable={canEdit}
                            styles={styles}
                            onSelect={handleSelectOption}
                          />
                        );
                      })}
                    </View>
                    {practiceMultiple && pendingChoice !== undefined && (
                      <PressableScale onPress={confirmMultipleChoice} disabled={!canEdit || !pendingChoice}
                        style={[styles.action, styles.primary, (!canEdit || !pendingChoice) && styles.disabled]}>
                        <Text style={styles.primaryText}>确认答案</Text>
                      </PressableScale>
                    )}
                  </View>
                );
              })() : (
                <View style={styles.answers}>
                  <View style={styles.answerBox}>
                    {blanks?.length && values ? (
                      <View style={styles.blankFields}>
                        {blanks.map((blank, i) => {
                          const label = blankLabel(blank, i);
                          return (
                            <View key={i} style={styles.blankField}>
                              <Text style={styles.smallButton}>{label}</Text>
                              <TextInput accessibilityLabel={label} editable={canEdit} value={values[i]}
                                style={[styles.input, styles.blankInput]}
                                onFocus={onInputFocus}
                                onChangeText={(value) => setAnswer((previous) => {
                                  const next = blankValues(previous, blanks.length);
                                  next[i] = value;
                                  return next.some((item) => item.trim()) ? '@blanks:' + JSON.stringify(next) : '';
                                }, { defer: true })}
                              />
                            </View>
                          );
                        })}
                      </View>
                    ) : <TextInput
                      accessibilityLabel="作答"
                      placeholder={codeTrace ? '输入核心 XAML / C# 代码或实现要点'
                        : question.type === 'fill-blank' ? '填写答案' : '输入解题过程与答案'}
                      placeholderTextColor={colors.textSecondary}
                      autoCapitalize={codeTrace ? 'none' : undefined}
                      autoCorrect={codeTrace ? false : undefined}
                      spellCheck={codeTrace ? false : undefined}
                      multiline
                      editable={canEdit}
                      style={[styles.input, question.presentation?.layout === 'derivation' && styles.inputDerivation,
                        codeTrace && styles.inputCode]}
                      value={answer}
                      onFocus={onInputFocus}
                      onChangeText={(value) => setAnswer(value, { defer: true })}
                    />}
                    {busy && <Animated.View pointerEvents="none" style={[styles.scanLine, !reduceMotion && scan]} />}
                  </View>
                  {!examMode && !question.answerUnconfirmed && (
                    <PressableScale onPress={() => void gradeAnswer()} disabled={!canEdit || !answer.trim()}
                      style={[styles.action, styles.primary, (!canEdit || !answer.trim()) && styles.disabled]}>
                      <Text style={styles.primaryText}>{busy ? '批改中…' : '提交 / AI 批改'}</Text>
                    </PressableScale>
                  )}
                </View>
              )}
              {!!error && <Text accessibilityLiveRegion="polite" style={styles.wrongText}>{error}</Text>}
              {canViewExplanation && (
                <PressableScale accessibilityRole="button" disabled={busy}
                  onPress={() => { Keyboard.dismiss(); setExplanationOpen(true); }}
                  style={[styles.accordion, styles.panel, styles.explanationAction, busy && styles.disabled]}>
                  <View style={styles.accordionLine}>
                    <Text style={[styles.smallButton, styles.accordionLabel, styles.explanationLabel]}>查看答案解析</Text>
                    {score !== undefined && (
                      <Text style={[styles.scoreStamp, score >= question.points ? styles.correctStamp : styles.wrongStamp]}>
                        {score} / {question.points} 分
                      </Text>
                    )}
                    <ChevronRight size={17} color={colors.textSecondary} />
                  </View>
                </PressableScale>
              )}
              <View style={styles.panel}>
                <PressableScale accessibilityState={{ expanded: draftOpen }} onPress={() => setDraftOpen(!draftOpen)} style={styles.accordion}>
                  <View style={styles.accordionLine}>
                    <Text style={[styles.smallButton, styles.accordionLabel]}>草稿</Text>
                    <AccordionChevron expanded={draftOpen} reduced={reduceMotion} />
                  </View>
                </PressableScale>
                {draftOpen && <TextInput accessibilityLabel="逐题草稿" multiline placeholder="记录思路"
                  placeholderTextColor={colors.textSecondary}
                  style={[styles.input, styles.draft]} value={progress.drafts[question.id] ?? ''}
                  onFocus={onInputFocus}
                  onChangeText={(value) => updateProgress((current) => ({
                    ...current, drafts: { ...current.drafts, [question.id]: value },
                  }), { defer: true })}
                />}
              </View>
            </AnimatedScrollView>
          </Animated.View>
        </View>
      </GestureDetector>
      {!keyboardVisible && (
        <View style={[styles.footer, { paddingBottom: Math.max(bottom, 8) }]}>
          <PressableScale disabled={busy || previous === undefined} onPress={() => onStepQuestion(-1)} style={[styles.action, styles.footerAction, styles.footerSide, (busy || previous === undefined) && styles.disabled]}>
            <View style={styles.navLabel}><ChevronUp size={16} color={colors.ink} /><Text style={styles.smallButton}>上一题</Text></View>
          </PressableScale>
          <PressableScale disabled={busy} onPress={() => { Keyboard.dismiss(); setDrawerOpen(true); }} style={[styles.action, styles.footerAction]}>
            <View style={styles.navLabel}><ClipboardList size={16} color={colors.ink} /><Text style={styles.smallButton}>答题卡</Text></View>
          </PressableScale>
          <PressableScale disabled={busy} onPress={() => {
            if (next !== undefined) onStepQuestion(1);
            else if (examMode && !result) {
              Keyboard.dismiss();
              setSubmitError('');
              setSubmitOpen(true);
            } else onExit();
          }} style={[styles.action, styles.footerAction, styles.footerSide, styles.primary, busy && styles.disabled]}>
            <View style={styles.navLabel}>
              <Text style={styles.primaryText}>{next !== undefined ? '下一题' : examMode && !result ? '交卷' : '返回大盘'}</Text>
              {next !== undefined && <ChevronDown size={16} color={colors.onPrimary} />}
            </View>
          </PressableScale>
        </View>
      )}
      <Modal visible={submitOpen} transparent animationType="none" onRequestClose={closeSubmit}>
        <Animated.View style={styles.submitBackdrop} entering={reduceMotion ? undefined : modalIn}
          exiting={reduceMotion ? undefined : modalOut}>
          <View accessibilityViewIsModal style={styles.submitPanel}>
            <View style={styles.submitMedallionFrame}>
              <Image source={resultMedallion} style={styles.medallionImage} contentFit="cover" accessible={false} />
            </View>
            <Text accessibilityRole="header" style={styles.heading}>确认交卷</Text>
            <Text style={styles.submitCount}>已答 {answered} / {questions.length} 题</Text>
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
                <PressableScale style={[styles.action, styles.primary]} onPress={() => void submitExam()}>
                  <Text style={styles.primaryText}>{submitError ? '重试交卷' : '确认交卷'}</Text>
                </PressableScale>
                {unansweredIndex >= 0 && (
                  <PressableScale style={styles.action} onPress={() => {
                    closeSubmit();
                    jump(unansweredIndex);
                  }}>
                    <Text style={styles.smallButton}>查看未答题</Text>
                  </PressableScale>
                )}
                <PressableScale style={styles.action} onPress={closeSubmit}>
                  <Text style={styles.smallButton}>返回作答</Text>
                </PressableScale>
              </>
            )}
          </View>
        </Animated.View>
      </Modal>
      {explanationOpen && canViewExplanation && (
        <ExplanationSheet visible={explanationOpen} onClose={closeExplanation}
          question={question} passage={passage} language={lang} grade={grade} score={score}
          paperId={paper.id} paperTitle={paper.title} />
      )}
      {drawerOpen && (
        <AnswerSheetDrawer
          visible={drawerOpen}
          currentIndex={index}
          tiles={drawerTiles}
          onClose={closeDrawer}
          onSelect={handleDrawerSelect}
          onSubmitExam={examMode && !result ? () => {
            Keyboard.dismiss();
            setSubmitError('');
            setSubmitOpen(true);
          } : undefined}
          submitLabel={examMode && !result ? `交卷（已答 ${answered}/${questions.length}）` : undefined}
        />
      )}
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
  root: { flex: 1, overflow: 'hidden' },
  top: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingVertical: 6,
    backgroundColor: colors.canvas, minHeight: 46, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  icon: { width: 34, height: 34, minWidth: 34, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, overflow: 'hidden' },
  starred: { backgroundColor: colors.yellowSoft },
  positionBadge: {
    flexShrink: 1, paddingHorizontal: 9, paddingVertical: 5, backgroundColor: colors.blueSoft,
    color: colors.blueText, borderRadius: 999, fontSize: scaleFontSize(11.5, fontScale), fontWeight: '700', fontVariant: ['tabular-nums'],
    ...fontRule,
  },
  modeGroup: {
    flexDirection: 'row', flexShrink: 1, backgroundColor: colors.surfaceSubtle, borderRadius: 999,
    padding: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  modeToggle: { flexShrink: 1, minWidth: 50, minHeight: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 999, overflow: 'hidden' },
  modeLabel: { color: colors.textSecondary, fontSize: scaleFontSize(12, fontScale), fontWeight: '600', paddingVertical: 4, paddingHorizontal: 10, borderRadius: 999, overflow: 'hidden', ...fontRule },
  timer: { flexShrink: 1, color: colors.ink, fontSize: scaleFontSize(11.5, fontScale), fontWeight: '700', fontVariant: ['tabular-nums'], ...fontRule },
  timerWarning: { color: colors.red },
  starButton: { marginLeft: 'auto' },
  mode: { paddingHorizontal: 12, paddingVertical: 4, justifyContent: 'center', borderRadius: 999, backgroundColor: colors.surfaceSubtle },
  activeMode: { color: colors.ink, backgroundColor: colors.surface },
  viewport: { flex: 1, overflow: 'hidden' },
  canvas: { flex: 1 },
  body: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 20, gap: 12 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.blueSoft, color: colors.blueText, fontSize: scaleFontSize(11, fontScale), fontWeight: '600', overflow: 'hidden', ...fontRule },
  languageGroup: { marginLeft: 'auto', flexDirection: 'row', padding: 2, borderRadius: 18, backgroundColor: colors.surfaceSubtle, borderWidth: 1, borderColor: colors.border },
  languageSegment: { minWidth: 32, minHeight: 28, paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center', borderRadius: 14 },
  languageSelected: { backgroundColor: colors.blueSoft },
  languageLabel: { color: colors.textSecondary, fontSize: scaleFontSize(11.5, fontScale), fontWeight: '700', ...fontRule },
  languageSelectedLabel: { color: colors.blueAccent },
  heading: { color: colors.ink, fontSize: scaleFontSize(18, fontScale), fontWeight: '700', lineHeight: scaleFontSize(25, fontScale), letterSpacing: -0.3, ...fontRule },
  questionCard: { paddingTop: 6, paddingBottom: 14, backgroundColor: colors.canvas },
  stemPrimary: { color: colors.ink, fontSize: scaleFontSize(15.5, fontScale), fontWeight: '600', lineHeight: scaleFontSize(23, fontScale), letterSpacing: -0.15, ...fontRule },
  stemTranslation: { marginTop: 6 },
  stemSecondary: { color: colors.textSecondary, fontSize: scaleFontSize(13.5, fontScale), fontWeight: '400', lineHeight: scaleFontSize(20, fontScale), ...fontRule },
  questionImage: { width: '100%', height: 220, backgroundColor: colors.surface },
  answers: { gap: 10 },
  answersGrid: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', gap: 10 },
  optionGridItem: { flexBasis: '48%', flexGrow: 1, minWidth: 140 },
  option: { minHeight: 50, borderRadius: 18, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 13, backgroundColor: colors.surfaceSubtle, justifyContent: 'center', overflow: 'hidden' },
  optionCompact: { minHeight: 52, flexGrow: 1, paddingHorizontal: 12, paddingVertical: 11 },
  optionLine: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  optionLineCompact: { gap: 8 },
  optionHighlight: { ...StyleSheet.absoluteFill, borderRadius: 18, borderCurve: 'continuous', borderWidth: 1.5 },
  optionKeyBadge: {
    width: 26, height: 26, borderRadius: 13,
    backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
  },
  optionKey: { color: colors.ink, fontWeight: '700', fontSize: scaleFontSize(12.5, fontScale), ...fontRule },
  optionCopy: { flex: 1, minWidth: 0 },
  optionText: { color: colors.ink, fontSize: scaleFontSize(13.5, fontScale), lineHeight: scaleFontSize(20, fontScale), ...fontRule },
  optionPrimary: { fontWeight: '500' },
  optionSecondary: { color: colors.textSecondary, fontSize: scaleFontSize(12.5, fontScale), fontWeight: '400', lineHeight: scaleFontSize(18, fontScale), ...fontRule },
  wrongText: { color: colors.red, fontSize: scaleFontSize(13, fontScale), ...fontRule },
  input: { minHeight: 96, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12, fontSize: scaleFontSize(14.5, fontScale), color: colors.ink, backgroundColor: colors.surface, textAlignVertical: 'top', ...fontRule },
  inputDerivation: { minHeight: 132 },
  inputCode: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  answerBox: { borderRadius: 18, overflow: 'hidden' },
  blankFields: { gap: 8 },
  blankField: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  blankInput: { flex: 1, minHeight: 48, textAlignVertical: 'center' },
  scanLine: { position: 'absolute', top: 0, left: 0, width: '25%', height: 2, backgroundColor: colors.blueAccent },
  draft: { margin: 10, backgroundColor: colors.surfaceSubtle },
  panel: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder, backgroundColor: colors.surface, overflow: 'hidden' },
  explanationAction: { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder },
  explanationLabel: { color: colors.blueText },
  accordion: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 18 },
  accordionLabel: { fontSize: 14.5 },
  accordionLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  scoreStamp: {
    marginLeft: 'auto', borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3,
    fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'], overflow: 'hidden',
  },
  correctStamp: { borderColor: colors.greenBorder, color: colors.greenText, backgroundColor: colors.greenSoft },
  wrongStamp: { borderColor: colors.redBorder, color: colors.redText, backgroundColor: colors.redSoft },
  result: { marginHorizontal: 20, marginTop: 10, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, backgroundColor: colors.blueSoft, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  resultTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  resultMedallionFrame: { width: 38, height: 38, borderRadius: 19, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder, backgroundColor: '#F6F7FC' },
  submitMedallionFrame: { width: 64, height: 64, borderRadius: 32, alignSelf: 'center', overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder, backgroundColor: '#F6F7FC' },
  medallionImage: { width: '100%', height: '100%' },
  footer: { flexDirection: 'row', paddingHorizontal: 20, paddingTop: 10, gap: 10, backgroundColor: colors.canvas, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  submitBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: colors.overlay },
  submitPanel: { width: '100%', maxWidth: 420, padding: 20, gap: 12, borderRadius: 22, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder },
  submitCount: { color: colors.textSecondary, fontSize: 15, fontVariant: ['tabular-nums'] },
  submitBusy: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  footerSide: { flex: 1 },
  footerAction: { minHeight: 44 },
  action: { minHeight: 46, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.surfaceSubtle, overflow: 'hidden' },
  navLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  primary: { backgroundColor: colors.primary },
  smallButton: { flexShrink: 1, fontSize: scaleFontSize(13, fontScale), fontWeight: '600', color: colors.ink, ...fontRule },
  primaryText: { flexShrink: 1, fontSize: scaleFontSize(13, fontScale), fontWeight: '600', color: colors.onPrimary, ...fontRule },
  disabled: { opacity: 0.45 },
  lightboxBackdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.94)' },
  lightboxScroll: { flex: 1 },
  lightboxContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  lightboxImage: { backgroundColor: 'transparent' },
  lightboxClose: {
    position: 'absolute', right: 20, width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.16)', alignItems: 'center', justifyContent: 'center',
  },
}); };
