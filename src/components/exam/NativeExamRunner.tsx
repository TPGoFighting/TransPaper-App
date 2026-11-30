import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { Check, ChevronDown, ChevronRight, ChevronUp, ClipboardList, Star, X } from 'lucide-react-native';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import {
  GestureDetector, GestureStateManager, ScrollView as RNGHScrollView, usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, cubicBezier, Easing, ReduceMotion, useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion,
  useSharedValue, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { BASE_URL, gradeSubjectiveAnswer, type Question, type QuestionOption, type SamplePaper, type SubjectiveGrade } from '@/api/tpaper';
import { AnswerSheetDrawer, type AnswerStatus } from '@/components/exam/AnswerSheetDrawer';
import { MathFormula, MathRichText } from '@/components/exam/MathContent';
import { ExplanationSheet } from '@/components/exam/ExplanationSheet';
import { hasPaperTranslations } from '@/components/exam/paper-enricher';
import { PassageCard } from '@/components/exam/PassageCard';
import { CodeCard, VisualBlock } from '@/components/exam/VisualBlock';
import { PressableScale } from '@/components/motion/PressableScale';
import { EASE_OUT, project, rubberband } from '@/components/motion/worklets';
import { languagePreferenceKey, type ExamProgress, type PaperLanguage } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

export type NativeSession = {
  practiceGrades?: Record<number, SubjectiveGrade>;
  exam?: {
    answers: ExamProgress['answers'];
    startedAt: number;
    result?: { score: number; total?: number; grades: Record<number, SubjectiveGrade> };
  };
};

type Props = {
  paper: SamplePaper;
  progress: ExamProgress;
  session: NativeSession;
  initialIndex: number;
  reviewIds?: readonly number[];
  openOverview: boolean;
  onExit: () => void;
  updateProgress: (update: (previous: ExamProgress) => ExamProgress) => void;
  updateSession: (update: (previous: NativeSession) => NativeSession) => void;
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
const cardTurn = { duration: 180, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
const pageSpring = { duration: 300, dampingRatio: 0.8, reduceMotion: ReduceMotion.System };
const stampTiming = { duration: 120, easing: EASE_OUT, reduceMotion: ReduceMotion.System };
const chevronTransition = {
  transitionProperty: 'transform',
  transitionDuration: '180ms',
  transitionTimingFunction: cubicBezier(0.77, 0, 0.175, 1),
} as const;
const scan = {
  animationName: {
    from: { transform: [{ translateX: '-100%' }] },
    to: { transform: [{ translateX: '400%' }] },
  },
  animationDuration: '950ms',
  animationIterationCount: 'infinite',
  animationTimingFunction: 'linear',
} as const;

function twoDigits(number: number) {
  return String(number).padStart(2, '0');
}

function ExamTimer({ startedAt }: { startedAt: number }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <Text numberOfLines={1} style={styles.timer} accessibilityLabel={`已用时 ${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`}>
      {twoDigits(Math.floor(seconds / 60))}:{twoDigits(seconds % 60)}
    </Text>
  );
}

function AccordionChevron({ expanded, reduced }: { expanded: boolean; reduced: boolean }) {
  const { colors } = useTheme();
  return (
    <Animated.View style={[
      !reduced && chevronTransition,
      { transform: [{ rotate: expanded ? '180deg' : '0deg' }] },
    ]}>
      <ChevronDown size={17} color={colors.textSecondary} />
    </Animated.View>
  );
}

type ChoiceOptionRowProps = {
  option: QuestionOption;
  text: string;
  secondary?: string;
  bilingual?: boolean;
  selected: boolean;
  expected: boolean;
  showResult: boolean;
  editable: boolean;
  onSelect: () => 'correct' | 'wrong' | undefined;
};

function ChoiceOptionRow({ option, text, secondary, bilingual, selected, expected, showResult, editable, onSelect }: ChoiceOptionRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const correct = showResult && expected;
  const wrong = showResult && selected && !expected;
  const accent = correct ? colors.green : wrong ? colors.red : undefined;
  const reduced = useReducedMotion();
  const justAnsweredRef = useRef<'correct' | 'wrong' | undefined>(undefined);
  const stampScale = useSharedValue(accent ? 1 : 0.15);
  const shake = useSharedValue(0);

  useLayoutEffect(() => {
    const scale = accent ? 1 : 0.15;
    stampScale.set(reduced || !accent ? scale : withTiming(scale, stampTiming));
  }, [accent, reduced, stampScale]);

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

  const stampStyle = useAnimatedStyle(() => {
    "worklet";
    return { transform: [{ scaleY: stampScale.get() }] };
  });
  const shakeStyle = useAnimatedStyle(() => {
    "worklet";
    return { transform: [{ translateX: shake.get() }] };
  });
  const VerdictIcon = correct ? Check : X;

  return (
    <Animated.View style={shakeStyle}>
      <PressableScale
        disabled={!editable}
        accessibilityState={{ selected }}
        accessibilityLabel={`${option.key}，${text}${secondary ? `，${secondary}` : ''}${correct ? '，正确答案' : wrong ? '，错误选项' : ''}`}
        onPress={() => { justAnsweredRef.current = onSelect(); }}
        style={[styles.option, selected && styles.selected, correct && styles.correct, wrong && styles.wrong]}>
        <Animated.View pointerEvents="none" style={[styles.verdictBar, stampStyle, { backgroundColor: accent ?? 'transparent' }]} />
        <View style={styles.optionLine}>
          <View style={[styles.optionKeyBadge, correct && styles.correctBadge, wrong && styles.wrongBadge]}>
            {accent ? <VerdictIcon size={16} color={accent} strokeWidth={2.5} /> : <Text style={styles.optionKey}>{option.key}</Text>}
          </View>
          <View style={styles.optionCopy}>
            <MathRichText style={[styles.optionText, bilingual && styles.optionPrimary]} text={text} />
            {!!secondary && <MathRichText style={styles.optionSecondary} text={secondary} />}
          </View>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

function normalizeChoice(value: string) {
  return value.trim().toUpperCase();
}

function isChoiceAnswer(question: Question) {
  return question.type === 'single-choice' || question.type === 'multiple-choice';
}

function selectedChoices(question: Question, answer: string) {
  return question.type === 'multiple-choice' ? answer.split(',').filter(Boolean) : [answer];
}

export function isCorrectChoice(question: Question, answer: string) {
  if (question.answerUnconfirmed || !answer.trim()) return false;
  const expected = [question.correctAnswer].flat().map(normalizeChoice);
  const selected = selectedChoices(question, answer).map(normalizeChoice);
  return selected.length === expected.length && expected.every((key) => selected.includes(key));
}

function requestGrade(question: Question, answer: string) {
  const blanks = question.blanks;
  const answers = blanks?.length ? blankValues(answer, blanks.length) : undefined;
  const code = typeof question.code === 'string' ? question.code : question.code?.body;
  const prompt = code && !question.question.includes(code) ? question.question + '\n\n' + code : question.question;
  return gradeSubjectiveAnswer({
    question: prompt,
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
  paper, progress, session, initialIndex, reviewIds, openOverview, onExit, updateProgress, updateSession,
}: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { questions } = paper;
  const { bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [{ index, lastDirection, entryVelocity }, setPosition] = useState({
    index: initialIndex, lastDirection: 0, entryVelocity: 0,
  });
  const [reviewing, setReviewing] = useState(Boolean(reviewIds));
  const [mode, setMode] = useState<'practice' | 'exam'>('practice');
  const [drawerOpen, setDrawerOpen] = useState(openOverview);
  const [draftOpen, setDraftOpen] = useState(false);
  const [explanationOpen, setExplanationOpen] = useState(false);
  const [language, setLanguage] = useState<Language>('bi');
  const languageChanged = useRef(false);
  const [busy, setBusy] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  const [error, setError] = useState('');
  const operation = useRef(false);
  const mounted = useRef(true);
  const translateY = useSharedValue(0);
  const questionOpacity = useSharedValue(1);
  const starScale = useSharedValue(1);
  const trackWidth = useSharedValue(0);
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
  const result = examMode ? exam?.result : undefined;
  const answers = examMode ? exam?.answers ?? emptyAnswers : progress.answers;
  const grades = examMode ? result?.grades : session.practiceGrades;
  const canEdit = !busy && !result;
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
  const answer = answers[question.id] ?? '';
  const chosen = isChoiceAnswer(question) ? selectedChoices(question, answer).map(normalizeChoice) : [];
  const expectedChoices = [question.correctAnswer].flat().map(normalizeChoice);
  const grade = question.answerUnconfirmed ? undefined : grades?.[question.id];
  const starred = progress.starred.includes(question.id);
  const isChoice = isChoiceAnswer(question);
  const showResult = Boolean(result || (!examMode && answer));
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
  const fraction = answered / questions.length;
  const answerProgress = useSharedValue(fraction);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!isBilingual) return;
    let active = true;
    void AsyncStorage.getItem(languagePreferenceKey).then((saved) => {
      if (active && !languageChanged.current && (saved === 'bi' || saved === 'en' || saved === 'zh')) setLanguage(saved);
    }).catch(() => {});
    return () => { active = false; };
  }, [isBilingual]);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    answerProgress.set(reduceMotion ? fraction : withTiming(fraction, { duration: 180, easing: Easing.linear }));
  }, [answerProgress, fraction, reduceMotion]);

  useLayoutEffect(() => {
    scrollY.set(0);
    contentHeight.set(0);
    cancelAnimation(translateY);
    if (lastDirection && !reduceMotion) {
      translateY.set(lastDirection * 44);
      questionOpacity.set(0.25);
      translateY.set(withSpring(0, { ...pageSpring, velocity: entryVelocity, overshootClamping: true }));
      questionOpacity.set(withTiming(1, cardTurn));
    } else {
      translateY.set(0);
      questionOpacity.set(1);
    }
    committing.set(false);
  }, [index, lastDirection, entryVelocity, translateY, questionOpacity, scrollY, contentHeight, committing, reduceMotion]);

  const closeExplanation = useCallback(() => setExplanationOpen(false), []);
  const jump = useCallback((target: number, velocity = 0) => {
    if (target === index) return;
    Keyboard.dismiss();
    setDraftOpen(false);
    setExplanationOpen(false);
    setError('');
    setPosition((current) => current.index === index
      ? { index: target, lastDirection: target > index ? 1 : -1, entryVelocity: velocity }
      : current);
  }, [index]);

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
  const onScroll = useAnimatedScrollHandler((event) => {
    "worklet";
    scrollY.set(event.contentOffset.y);
  });

  const pan = usePanGesture({
    enabled: !busy && !drawerOpen && !explanationOpen && !keyboardVisible,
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
  const progressStyle = useAnimatedStyle(() => {
    "worklet";
    const measured = trackWidth.get();
    return { opacity: measured > 0 ? 1 : 0, transform: [{ translateX: measured * (answerProgress.get() - 1) }] };
  });
  const starStyle = useAnimatedStyle(() => {
    "worklet";
    return { transform: [{ scale: starScale.get() }] };
  });

  function setAnswer(update: string | ((previous: string) => string)) {
    const resolve = (previous: ExamProgress['answers']) =>
      typeof update === 'string' ? update : update(previous[question.id] ?? '');
    if (examMode) {
      updateSession((current) => current.exam ? ({
        ...current, exam: { ...current.exam, answers: { ...current.exam.answers, [question.id]: resolve(current.exam.answers) } },
      }) : current);
    } else {
      updateProgress((current) => {
        const value = resolve(current.answers);
        const wrong = new Set(current.wrongIds);
        if (question.answerUnconfirmed) {
          wrong.delete(question.id);
        } else if (isChoice && value) {
          if (isCorrectChoice(question, value)) wrong.delete(question.id);
          else wrong.add(question.id);
        }
        return { ...current, answers: { ...current.answers, [question.id]: value }, wrongIds: [...wrong] };
      });
      if (grade) {
        updateSession((current) => {
          const practiceGrades = { ...current.practiceGrades };
          delete practiceGrades[question.id];
          return { ...current, practiceGrades };
        });
      }
    }
    setError('');
  }

  function selectOption(key: string) {
    const selected = selectedChoices(question, answer);
    const multiple = question.type === 'multiple-choice';
    const deselecting = multiple && chosen.includes(normalizeChoice(key));
    setAnswer(multiple
      ? (deselecting ? selected.filter((option) => normalizeChoice(option) !== normalizeChoice(key)) : [...selected, key]).join(',')
      : key);
    if (examMode || deselecting || question.answerUnconfirmed) return;
    return expectedChoices.includes(normalizeChoice(key)) ? 'correct' : 'wrong';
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

  function startExam() {
    Keyboard.dismiss();
    setError('');
    setReviewing(false);
    setExplanationOpen(false);
    setMode('exam');
    if (!exam) {
      updateSession((current) => ({ ...current, exam: { answers: {}, startedAt: Date.now() } }));
      jump(0);
    }
  }

  async function gradeAnswer() {
    if (operation.current || question.answerUnconfirmed || !answer.trim()) return;
    operation.current = true;
    setBusy(true);
    setError('');
    Keyboard.dismiss();
    try {
      const graded = await requestGrade(question, answer);
      if (!mounted.current) return;
      updateSession((current) => ({
        ...current, practiceGrades: { ...current.practiceGrades, [question.id]: graded },
      }));
      updateProgress((current) => {
        const wrong = new Set(current.wrongIds);
        if (graded.score >= question.points) wrong.delete(question.id);
        else wrong.add(question.id);
        return { ...current, wrongIds: [...wrong] };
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
    setError('');
    Keyboard.dismiss();
    const submittedAt = Date.now();
    try {
      const graded: Record<number, SubjectiveGrade> = {};
      const correct = new Set<number>();
      let score = 0;
      let total = paper.totalPoints;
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
          const itemGrade = await requestGrade(item, response);
          if (!mounted.current) return;
          graded[item.id] = itemGrade;
          score += itemGrade.score;
          if (itemGrade.score >= item.points) correct.add(item.id);
        }
      }
      score = Math.round(score * 100) / 100;
      updateProgress((current) => {
        const wrong = new Set(current.wrongIds);
        questions.forEach((item) => {
          if (item.answerUnconfirmed || correct.has(item.id)) wrong.delete(item.id);
          else wrong.add(item.id);
        });
        return {
          ...current,
          wrongIds: [...wrong],
          history: [{
            score, total, durationSec: Math.floor((submittedAt - exam.startedAt) / 1000),
            date: new Date(submittedAt).toISOString(),
          }, ...current.history],
        };
      });
      updateSession((current) => ({ ...current, exam: { ...exam, result: { score, total, grades: graded } } }));
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : '交卷失败，请重试');
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function tileStatus(item: Question): AnswerStatus {
    const response = answers[item.id]?.trim();
    if (item.answerUnconfirmed || (examMode && !result)) return response ? 'answered' : 'unanswered';
    if (!response) return result ? 'wrong' : 'unanswered';
    if (isChoiceAnswer(item)) {
      return isCorrectChoice(item, response) ? 'correct' : 'wrong';
    }
    const scored = grades?.[item.id];
    if (scored) return scored.score >= item.points ? 'correct' : 'wrong';
    return !examMode && progress.wrongIds.includes(item.id) ? 'wrong' : 'answered';
  }

  const content = (
    <View style={styles.root}>
      <View
        style={styles.progressTrack}
        onLayout={(event) => trackWidth.set(event.nativeEvent.layout.width)}
        accessibilityRole="progressbar"
        accessibilityLabel="答题进度"
        accessibilityValue={{ min: 0, max: questions.length, now: answered }}>
        <Animated.View style={[styles.progressFill, progressStyle]} />
      </View>
      <View style={styles.top}>
        <Text style={styles.positionBadge} numberOfLines={1} accessibilityLabel={`第 ${index + 1} 题，共 ${questions.length} 题`}>
          {twoDigits(index + 1)}/{twoDigits(questions.length)}
        </Text>
        <View style={styles.modeGroup}>
          <PressableScale onPress={() => { setMode('practice'); setError(''); }} disabled={busy} accessibilityState={{ selected: !examMode }} style={styles.modeToggle}>
            <Text numberOfLines={1} style={[styles.modeLabel, !examMode && styles.activeMode]}>{reviewing ? '错题回顾' : '刷题'}</Text>
          </PressableScale>
          <PressableScale onPress={startExam} disabled={busy || examMode} accessibilityState={{ selected: examMode }} style={styles.modeToggle}>
            <Text numberOfLines={1} style={[styles.modeLabel, examMode && styles.activeMode]}>模拟考</Text>
          </PressableScale>
        </View>
        {examMode && !result && exam && <ExamTimer key={exam.startedAt} startedAt={exam.startedAt} />}
        <PressableScale
          accessibilityLabel={starred ? '取消收藏此题' : '收藏此题'}
          accessibilityState={{ selected: starred }}
          onPress={toggleFavorite}
          style={[styles.icon, styles.starButton, starred && styles.starred]}>
          <Animated.View style={starStyle}>
            <Star size={20} color={starred ? colors.yellow : colors.textSecondary} fill={starred ? colors.yellow : 'none'} />
          </Animated.View>
        </PressableScale>
      </View>
      {result && (
        <View style={styles.result}>
          <Text accessibilityRole="header" style={styles.heading}>成绩 {result.score} / {result.total ?? paper.totalPoints} 分</Text>
          <PressableScale style={styles.mode} onPress={() => {
            updateSession((current) => ({ ...current, exam: { answers: {}, startedAt: Date.now() } }));
            jump(0);
          }}>
            <Text style={styles.smallButton}>重新模拟</Text>
          </PressableScale>
        </View>
      )}
      <View style={styles.viewport} onLayout={(event) => {
        const measuredHeight = event.nativeEvent.layout.height;
        layoutHeight.set(measuredHeight);
        setViewportHeight(measuredHeight);
      }}>
        <Animated.View style={[styles.canvas, canvasStyle]} collapsable={false}>
            <AnimatedScrollView key={question.id} simultaneousWith={pan} scrollEnabled={scrollEnabled}
              nestedScrollEnabled keyboardShouldPersistTaps="handled"
              overScrollMode="never" bounces={false} scrollEventThrottle={16} onScroll={onScroll}
              onContentSizeChange={(_width, measuredHeight) => {
                contentHeight.set(measuredHeight);
                setContentSize((size) => size.index === index && size.height === measuredHeight
                  ? size : { index, height: measuredHeight });
              }}
              contentContainerStyle={styles.body}>
              <View style={styles.badges}>
                <Text style={styles.badge}>{questionTypes[question.type]}</Text>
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
              {passage !== undefined && <PassageCard passage={passage} mode="stem" language={lang} />}
              <View>
                <MathRichText interactive accessibilityRole="header"
                  style={[styles.heading, bilingualStem ? styles.stemPrimary : undefined]}
                  text={primaryStem} />
                {translation && (
                  <View style={styles.stemTranslation}>
                    <MathRichText interactive style={styles.stemSecondary} text={translation} />
                  </View>
                )}
              </View>
              {!!question.formula && <MathFormula latex={question.formula} />}
              {!!question.image && <Image
                source={/^(https?:|data:)/.test(question.image) ? question.image : `${BASE_URL}/${question.image.replace(/^\/+/, '')}`}
                contentFit="contain"
                style={styles.questionImage}
                accessibilityLabel="试题配图"
              />}
              {question.stemVisualHtml?.map((html, i) => <VisualBlock key={i} html={html} />)}
              {!!code?.body && <CodeCard code={code.body} lang={code.lang} />}
              {isChoice ? (
                <View style={styles.answers}>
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
                        selected={chosen.includes(key)}
                        expected={expectedChoices.includes(key)}
                        showResult={showResult && !question.answerUnconfirmed}
                        editable={canEdit}
                        onSelect={() => selectOption(option.key)}
                      />
                    );
                  })}
                </View>
              ) : (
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
                                onChangeText={(value) => setAnswer((previous) => {
                                  const next = blankValues(previous, blanks.length);
                                  next[i] = value;
                                  return next.some((item) => item.trim()) ? '@blanks:' + JSON.stringify(next) : '';
                                })}
                              />
                            </View>
                          );
                        })}
                      </View>
                    ) : <TextInput
                      accessibilityLabel="作答"
                      placeholder={question.type === 'fill-blank' ? '填写答案' : '输入解题过程与答案'}
                      placeholderTextColor={colors.textSecondary}
                      multiline
                      editable={canEdit}
                      style={styles.input}
                      value={answer}
                      onChangeText={setAnswer}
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
                  style={[styles.accordion, styles.panel, busy && styles.disabled]}>
                  <View style={styles.accordionLine}>
                    <Text style={styles.smallButton}>查看答案解析</Text>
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
                    <Text style={styles.smallButton}>草稿</Text>
                    <AccordionChevron expanded={draftOpen} reduced={reduceMotion} />
                  </View>
                </PressableScale>
                {draftOpen && <TextInput accessibilityLabel="逐题草稿" multiline placeholder="记录思路"
                  placeholderTextColor={colors.textSecondary}
                  style={[styles.input, styles.draft]} value={progress.drafts[question.id] ?? ''}
                  onChangeText={(value) => updateProgress((current) => ({
                    ...current, drafts: { ...current.drafts, [question.id]: value },
                  }))}
                />}
              </View>
            </AnimatedScrollView>
        </Animated.View>
      </View>
      {!keyboardVisible && (
        <View style={[styles.footer, { paddingBottom: Math.max(bottom, 8) }]}>
          <PressableScale disabled={busy || previous === undefined} onPress={() => onStepQuestion(-1)} style={[styles.action, styles.footerSide, (busy || previous === undefined) && styles.disabled]}>
            <View style={styles.navLabel}><ChevronUp size={16} color={colors.ink} /><Text style={styles.smallButton}>上一题</Text></View>
          </PressableScale>
          <PressableScale disabled={busy} onPress={() => { Keyboard.dismiss(); setDrawerOpen(true); }} style={styles.action}>
            <View style={styles.navLabel}><ClipboardList size={16} color={colors.ink} /><Text style={styles.smallButton}>答题卡</Text></View>
          </PressableScale>
          <PressableScale disabled={busy} onPress={() => {
            if (next !== undefined) onStepQuestion(1);
            else if (examMode && !result) void submitExam();
            else onExit();
          }} style={[styles.action, styles.footerSide, styles.primary, busy && styles.disabled]}>
            <View style={styles.navLabel}>
              <Text style={styles.primaryText}>{next !== undefined ? '下一题' : busy && examMode ? '评分中…' : examMode && !result ? '交卷' : '返回大盘'}</Text>
              {next !== undefined && <ChevronDown size={16} color={colors.onPrimary} />}
            </View>
          </PressableScale>
        </View>
      )}
      {explanationOpen && canViewExplanation && (
        <ExplanationSheet visible={explanationOpen} onClose={closeExplanation}
          question={question} passage={passage} language={lang} grade={grade} score={score} />
      )}
      {drawerOpen && (
        <AnswerSheetDrawer
          visible={drawerOpen}
          currentIndex={index}
          tiles={questions.map((item) => ({ id: item.id, starred: progress.starred.includes(item.id), status: tileStatus(item) }))}
          onClose={() => setDrawerOpen(false)}
          onSelect={(target) => {
            if (reviewIndices && !reviewIndices.includes(target)) setReviewing(false);
            jump(target);
          }}
        />
      )}
    </View>
  );
  return <GestureDetector gesture={pan} touchAction="pan-y">{content}</GestureDetector>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  progressTrack: { height: 2.5, backgroundColor: colors.blueSurface, overflow: 'hidden' },
  progressFill: { ...StyleSheet.absoluteFill, backgroundColor: colors.blueAccent },
  top: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14,
    backgroundColor: colors.canvas, minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  icon: { minWidth: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  starred: { backgroundColor: colors.yellowSoft },
  positionBadge: {
    flexShrink: 1, paddingHorizontal: 6, paddingVertical: 4, backgroundColor: colors.blueSoft,
    color: colors.ink, borderRadius: 6, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'],
  },
  modeGroup: { flexDirection: 'row', flexShrink: 1, backgroundColor: colors.surfaceSubtle, borderRadius: 10 },
  modeToggle: { flexShrink: 1, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  modeLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', paddingVertical: 5, paddingHorizontal: 6 },
  timer: { flexShrink: 1, color: colors.ink, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  starButton: { marginLeft: 'auto' },
  mode: { paddingHorizontal: 12, paddingVertical: 4, justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surfaceSubtle },
  activeMode: { color: colors.blueAccent, backgroundColor: colors.blueSoft, borderRadius: 6 },
  viewport: { flex: 1, overflow: 'hidden' },
  canvas: { flex: 1 },
  body: { paddingHorizontal: 14, paddingVertical: 10, gap: 10 },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: colors.blueSoft, color: colors.ink, fontSize: 12, fontWeight: '700' },
  languageGroup: { marginLeft: 'auto', flexDirection: 'row', padding: 2, borderRadius: 18, backgroundColor: colors.surfaceSubtle, borderWidth: 1, borderColor: colors.border },
  languageSegment: { minWidth: 32, minHeight: 28, paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center', borderRadius: 14 },
  languageSelected: { backgroundColor: colors.blueSoft },
  languageLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  languageSelectedLabel: { color: colors.blueAccent },
  heading: { color: colors.ink, fontSize: 20, fontWeight: '800', lineHeight: 26 },
  stemPrimary: { fontSize: 18, fontWeight: '700', lineHeight: 25 },
  stemTranslation: { marginTop: 4 },
  stemSecondary: { color: colors.textSecondary, fontSize: 15, fontWeight: '400', lineHeight: 21 },
  questionImage: { width: '100%', height: 220, backgroundColor: colors.surface },
  answers: { gap: 6 },
  option: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: colors.surface, justifyContent: 'center', overflow: 'hidden' },
  optionLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  verdictBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  optionKeyBadge: {
    minWidth: 26, minHeight: 26, paddingHorizontal: 3, borderRadius: 5,
    backgroundColor: colors.surfaceSubtle, alignItems: 'center', justifyContent: 'center',
  },
  optionKey: { color: colors.ink, fontWeight: '800', fontSize: 13 },
  optionCopy: { flex: 1, minWidth: 0 },
  optionText: { color: colors.ink, fontSize: 15, lineHeight: 22 },
  optionPrimary: { fontWeight: '500' },
  optionSecondary: { color: colors.textSecondary, fontSize: 13.5, fontWeight: '400', lineHeight: 19 },
  selected: { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder },
  correct: { backgroundColor: colors.greenSoft, borderColor: colors.greenBorder },
  wrong: { backgroundColor: colors.redSoft, borderColor: colors.redBorder },
  correctBadge: { backgroundColor: colors.greenBorder },
  wrongBadge: { backgroundColor: colors.redBorder },
  wrongText: { color: colors.red },
  input: { minHeight: 96, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, fontSize: 16, color: colors.ink, backgroundColor: colors.surface, textAlignVertical: 'top' },
  answerBox: { borderRadius: 12, overflow: 'hidden' },
  blankFields: { gap: 8 },
  blankField: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  blankInput: { flex: 1, minHeight: 48, textAlignVertical: 'center' },
  scanLine: { position: 'absolute', top: 0, left: 0, width: '25%', height: 2, backgroundColor: colors.blueAccent },
  draft: { margin: 8, backgroundColor: colors.surfaceSubtle },
  panel: { borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  accordion: { justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12 },
  accordionLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  scoreStamp: {
    marginLeft: 'auto', borderWidth: 1, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 3,
    fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'],
  },
  correctStamp: { borderColor: colors.green, color: colors.green, backgroundColor: colors.greenSoft },
  wrongStamp: { borderColor: colors.red, color: colors.red, backgroundColor: colors.redSoft },
  result: { marginHorizontal: 16, marginTop: 8, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: colors.blueSoft, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  footer: { flexDirection: 'row', paddingHorizontal: 14, paddingTop: 6, gap: 8, backgroundColor: colors.canvas, borderTopWidth: 1, borderColor: colors.border },
  footerSide: { flex: 1 },
  action: { minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8, borderRadius: 10, backgroundColor: colors.surfaceSubtle },
  navLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2 },
  primary: { backgroundColor: colors.primary },
  smallButton: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: colors.ink },
  primaryText: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: colors.onPrimary },
  disabled: { opacity: 0.45 },
});
