import type { CanonicalExamTypeStat } from './progress-codec';

export const REVIEW_REMINDER_DELAY_MS = 3 * 24 * 60 * 60 * 1000;

export const QUESTION_TYPE_ORDER = [
  'single-choice',
  'multiple-choice',
  'fill-blank',
  'long-answer',
] as const;

export const QUESTION_TYPE_LABELS: Record<string, string> = {
  'single-choice': '单选题',
  'multiple-choice': '多选题',
  'fill-blank': '填空题',
  'long-answer': '解答题',
};

export function getQuestionTypeLabel(type: string): string {
  return QUESTION_TYPE_LABELS[type] ?? type;
}

export function roundScore(value: number): number {
  return Math.round(value * 10) / 10;
}

export interface PredictionDelta {
  predicted: number;
  actual: number;
  delta: number;
  status: 'exact' | 'over' | 'under';
  label: string;
}

export function computePredictionDelta(
  predictedScore: number | undefined,
  actualScore: number,
): PredictionDelta | null {
  if (typeof predictedScore !== 'number' || !Number.isFinite(predictedScore)) return null;
  const predicted = roundScore(Math.max(0, predictedScore));
  const actual = roundScore(Math.max(0, actualScore));
  const delta = roundScore(predicted - actual);
  if (Math.abs(delta) < 0.05) {
    return { predicted, actual, delta: 0, status: 'exact', label: '精准命中' };
  }
  if (delta > 0) {
    return { predicted, actual, delta, status: 'over', label: `高估 ${delta} 分` };
  }
  return { predicted, actual, delta, status: 'under', label: `低估 ${Math.abs(delta)} 分` };
}

export interface ReportQuestionInput {
  id: number;
  type: string;
  section?: string;
  points: number;
  earned: number;
  guessed?: boolean;
  question?: string;
  annotations?: { color?: string; label?: string; text?: string }[];
}

export interface ReportTypeBreakdownItem {
  type: string;
  label: string;
  earned: number;
  total: number;
  lost: number;
  count: number;
  rate: number;
}

export interface ReportHighRiskItem {
  id: number;
  type: string;
  typeLabel: string;
  section?: string;
  points: number;
  earned: number;
  lost: number;
  guessed: boolean;
  questionSnippet: string;
  trap?: string;
}

export interface WeakTypeStreak {
  type: string;
  label: string;
  streak: number;
  avgRate: number;
  latestRate: number;
}

export interface ExamReportSnapshot {
  score: number;
  total: number;
  accuracy: number;
  durationSec: number;
  predictedScore?: number;
  predictionDelta: PredictionDelta | null;
  typeStats: Record<string, CanonicalExamTypeStat>;
  typeBreakdown: ReportTypeBreakdownItem[];
  wrongQuestions: ReportHighRiskItem[];
  luckyGuesses: ReportHighRiskItem[];
  guessedWrongCount: number;
  weakTypeStreaks: WeakTypeStreak[];
}

export function extractTrapSnippet(
  annotations?: { color?: string; label?: string; text?: string }[],
): string | undefined {
  if (!Array.isArray(annotations) || annotations.length === 0) return undefined;
  const preferred =
    annotations.find((item) => item?.color === 'red' && item.text?.trim())
    ?? annotations.find((item) => /陷阱|易错|注意/.test(item?.label ?? '') && item.text?.trim())
    ?? annotations.find((item) => item?.text?.trim());
  const text = preferred?.text?.trim();
  if (!text) return undefined;
  return text.length > 72 ? `${text.slice(0, 72)}…` : text;
}

function stripSnippet(text?: string, maxLen = 48): string {
  if (!text) return '';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

export function buildTypeBreakdown(typeStats: Record<string, CanonicalExamTypeStat>): ReportTypeBreakdownItem[] {
  return Object.entries(typeStats)
    .filter(([, stat]) => stat && stat.total > 0)
    .map(([type, stat]) => {
      const earned = roundScore(stat.earned);
      const total = roundScore(stat.total);
      const lost = roundScore(Math.max(0, total - earned));
      return {
        type,
        label: getQuestionTypeLabel(type),
        earned,
        total,
        lost,
        count: stat.count,
        rate: total > 0 ? Math.max(0, Math.min(1, earned / total)) : 0,
      };
    })
    .sort((a, b) => {
      if (b.lost !== a.lost) return b.lost - a.lost;
      const idxA = QUESTION_TYPE_ORDER.indexOf(a.type as (typeof QUESTION_TYPE_ORDER)[number]);
      const idxB = QUESTION_TYPE_ORDER.indexOf(b.type as (typeof QUESTION_TYPE_ORDER)[number]);
      return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
    });
}

export function detectWeakTypeStreaks(
  histories: readonly { date: string; typeStats?: Record<string, CanonicalExamTypeStat> }[],
  threshold = 0.6,
  minStreak = 3,
): WeakTypeStreak[] {
  const ordered = [...histories]
    .filter((item) => item?.typeStats && Object.keys(item.typeStats).length > 0)
    .sort((a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0));

  const perTypeRates = new Map<string, number[]>();
  for (const item of ordered) {
    for (const [type, stat] of Object.entries(item.typeStats ?? {})) {
      if (!stat || stat.total <= 0) continue;
      const rate = Math.max(0, Math.min(1, stat.earned / stat.total));
      const list = perTypeRates.get(type) ?? [];
      list.push(rate);
      perTypeRates.set(type, list);
    }
  }

  const alerts: WeakTypeStreak[] = [];
  for (const [type, rates] of perTypeRates.entries()) {
    let streak = 0;
    for (let i = rates.length - 1; i >= 0; i -= 1) {
      if (rates[i] < threshold) streak += 1;
      else break;
    }
    if (streak >= minStreak) {
      const slice = rates.slice(-streak);
      const avgRate = slice.reduce((sum, r) => sum + r, 0) / slice.length;
      alerts.push({
        type,
        label: getQuestionTypeLabel(type),
        streak,
        avgRate,
        latestRate: slice[slice.length - 1],
      });
    }
  }

  return alerts.sort((a, b) => a.avgRate - b.avgRate || b.streak - a.streak);
}

export function buildExamReportSnapshot(input: {
  questions: ReportQuestionInput[];
  durationSec: number;
  predictedScore?: number;
  histories?: readonly { date: string; typeStats?: Record<string, CanonicalExamTypeStat> }[];
}): ExamReportSnapshot {
  const typeStats: Record<string, CanonicalExamTypeStat> = {};
  const wrongQuestions: ReportHighRiskItem[] = [];
  const luckyGuesses: ReportHighRiskItem[] = [];
  let earnedSum = 0;
  let totalSum = 0;
  let guessedWrongCount = 0;

  for (const q of input.questions) {
    const points = Math.max(0, Number(q.points) || 0);
    const earned = Math.max(0, Math.min(points, Number(q.earned) || 0));
    const lost = roundScore(Math.max(0, points - earned));
    earnedSum += earned;
    totalSum += points;

    const bucket = typeStats[q.type] ?? { earned: 0, total: 0, count: 0 };
    bucket.earned = roundScore(bucket.earned + earned);
    bucket.total = roundScore(bucket.total + points);
    bucket.count += 1;
    typeStats[q.type] = bucket;

    const isFull = points === 0 || earned >= points - 0.01;
    const trap = extractTrapSnippet(q.annotations);
    const item: ReportHighRiskItem = {
      id: q.id,
      type: q.type,
      typeLabel: getQuestionTypeLabel(q.type),
      ...(q.section ? { section: q.section } : {}),
      points: roundScore(points),
      earned: roundScore(earned),
      lost,
      guessed: Boolean(q.guessed),
      questionSnippet: stripSnippet(q.question),
      ...(trap ? { trap } : {}),
    };

    if (!isFull) {
      wrongQuestions.push(item);
      if (q.guessed) guessedWrongCount += 1;
    } else if (q.guessed && points > 0) {
      luckyGuesses.push(item);
    }
  }

  wrongQuestions.sort((a, b) => b.lost - a.lost || a.id - b.id);
  luckyGuesses.sort((a, b) => b.points - a.points || a.id - b.id);

  const score = roundScore(earnedSum);
  const total = roundScore(totalSum);
  const accuracy = total > 0 ? Math.max(0, Math.min(1, score / total)) : 0;

  return {
    score,
    total,
    accuracy,
    durationSec: Math.max(0, Math.round(input.durationSec)),
    ...(typeof input.predictedScore === 'number' && Number.isFinite(input.predictedScore)
      ? { predictedScore: roundScore(Math.max(0, input.predictedScore)) }
      : {}),
    predictionDelta: computePredictionDelta(input.predictedScore, score),
    typeStats,
    typeBreakdown: buildTypeBreakdown(typeStats),
    wrongQuestions,
    luckyGuesses,
    guessedWrongCount,
    weakTypeStreaks: input.histories ? detectWeakTypeStreaks(input.histories) : [],
  };
}

export function resolveWrongQuestionProgress(
  wrongIds: number[],
  resolvedWrongIds: number[] | undefined,
  questionId: number,
  isCorrect: boolean,
): { wrongIds: number[]; resolvedWrongIds?: number[] } {
  const wrongSet = new Set(wrongIds);
  const resolvedSet = new Set(resolvedWrongIds ?? []);
  if (isCorrect) {
    if (wrongSet.delete(questionId)) {
      resolvedSet.add(questionId);
    }
  } else {
    wrongSet.add(questionId);
    resolvedSet.delete(questionId);
  }
  const nextWrong = [...wrongSet].sort((a, b) => a - b);
  const nextResolved = [...resolvedSet].sort((a, b) => a - b);
  return {
    wrongIds: nextWrong,
    ...(nextResolved.length > 0 ? { resolvedWrongIds: nextResolved } : {}),
  };
}

export function countDueReviewPapers(
  items: readonly { wrongCount: number; reviewDueAt?: number }[],
  now = Date.now(),
): number {
  let due = 0;
  for (const item of items) {
    if (item.wrongCount > 0 && typeof item.reviewDueAt === 'number' && item.reviewDueAt <= now) {
      due += 1;
    }
  }
  return due;
}
