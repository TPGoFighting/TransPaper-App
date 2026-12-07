import type { SubjectiveGrade } from '../api/tpaper';

export interface CanonicalExamTypeStat {
  earned: number;
  total: number;
  count: number;
}

export interface CanonicalExamAiDiagnosis {
  summary: string;
  actions: string[];
  traps: string[];
  generatedAt: string;
}

export interface CanonicalExamHistoryItem {
  score: number;
  total: number;
  durationSec: number;
  date: string;
  mode?: 'exam' | 'practice';
  predictedScore?: number;
  guessedIds?: number[];
  wrongIds?: number[];
  typeStats?: Record<string, CanonicalExamTypeStat>;
  aiDiagnosis?: CanonicalExamAiDiagnosis;
}

export interface CanonicalPaperProgress {
  answers: Record<string, string>;
  drafts: Record<string, string>;
  starred: number[];
  wrongIds: number[];
  guessedIds?: number[];
  resolvedWrongIds?: number[];
  reviewDueAt?: number;
  history: CanonicalExamHistoryItem[];
  lastPracticeQuestionId?: number;
  pendingMultipleChoices?: Record<string, string>;
  session?: Record<string, unknown>;
  webState?: Record<string, unknown>;
  updatedAt: number;
}

export interface ExamProgressLike {
  answers: Record<number, string>;
  lastPracticeQuestionId?: number;
  pendingMultipleChoices?: Record<number, string>;
  drafts: Record<number, string>;
  starred: number[];
  wrongIds: number[];
  guessedIds?: number[];
  resolvedWrongIds?: number[];
  reviewDueAt?: number;
  history: CanonicalExamHistoryItem[];
}

export interface NativeSessionLike {
  practiceGrades?: Record<number, SubjectiveGrade>;
  exam?: {
    answers: Record<number, string>;
    startedAt: number;
    lastQuestionId?: number;
    result?: { score: number; total?: number; grades: Record<number, SubjectiveGrade> };
  };
}

export interface ExamStateLike {
  progress: ExamProgressLike;
  session: NativeSessionLike;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function numRecordToStringRecord(raw: Record<number, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.length > 0) {
      out[String(key)] = value;
    }
  }
  return out;
}

function stringRecordToNumRecord(raw: Record<string, string> | undefined): Record<number, string> {
  const out: Record<number, string> = {};
  if (!raw) return out;
  for (const [key, value] of Object.entries(raw)) {
    const id = Number(key);
    if (Number.isInteger(id) && id > 0 && typeof value === 'string' && value.length > 0) {
      out[id] = value;
    }
  }
  return out;
}

function sanitizePositiveIntList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<number>();
  for (const item of raw) {
    const n = typeof item === 'number' ? item : Number(item);
    if (Number.isInteger(n) && n > 0) unique.add(n);
  }
  return [...unique].sort((a, b) => a - b);
}

function sanitizeTypeStats(raw: unknown): Record<string, CanonicalExamTypeStat> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, CanonicalExamTypeStat> = {};
  for (const [key, value] of Object.entries(raw)) {
    const typeKey = key.trim().slice(0, 32);
    if (!typeKey || !isRecord(value)) continue;
    const earned = Number(value.earned);
    const total = Number(value.total);
    const count = Number(value.count);
    if (!Number.isFinite(earned) || !Number.isFinite(total) || !Number.isFinite(count)) continue;
    out[typeKey] = {
      earned: Math.max(0, Math.round(earned * 100) / 100),
      total: Math.max(0, Math.round(total * 100) / 100),
      count: Math.max(0, Math.round(count)),
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeStringList(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (trimmed) out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeAiDiagnosis(raw: unknown): CanonicalExamAiDiagnosis | undefined {
  if (!isRecord(raw)) return undefined;
  const summary = typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 600) : '';
  const actions = sanitizeStringList(raw.actions, 6, 240);
  const traps = sanitizeStringList(raw.traps, 6, 240);
  const generatedAt = typeof raw.generatedAt === 'string' && raw.generatedAt.trim()
    ? raw.generatedAt.trim().slice(0, 48)
    : new Date().toISOString();
  if (!summary && actions.length === 0) return undefined;
  return { summary, actions, traps, generatedAt };
}

function sanitizeReviewDueAt(raw: unknown): number | undefined {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
}

export function sanitizeHistory(raw: unknown): CanonicalExamHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, CanonicalExamHistoryItem>();
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const score = Number(entry.score);
    const total = Number(entry.total);
    const durationSec = Number(entry.durationSec);
    const date = typeof entry.date === 'string' ? entry.date.trim() : '';
    if (!Number.isFinite(score) || !Number.isFinite(total) || !Number.isFinite(durationSec) || !date) continue;
    const rawPredicted = entry.predictedScore !== undefined && entry.predictedScore !== null ? Number(entry.predictedScore) : NaN;
    const predictedScore = Number.isFinite(rawPredicted) && rawPredicted >= 0
      ? Math.round(rawPredicted * 100) / 100
      : undefined;
    const guessedIds = sanitizePositiveIntList(entry.guessedIds);
    const wrongIds = sanitizePositiveIntList(entry.wrongIds);
    const typeStats = sanitizeTypeStats(entry.typeStats);
    const aiDiagnosis = sanitizeAiDiagnosis(entry.aiDiagnosis);
    const mode = entry.mode === 'exam' || entry.mode === 'practice' ? entry.mode : undefined;

    const item: CanonicalExamHistoryItem = {
      score: Math.max(0, score),
      total: Math.max(0, total),
      durationSec: Math.max(0, Math.round(durationSec)),
      date,
      ...(mode ? { mode } : {}),
      ...(predictedScore !== undefined ? { predictedScore } : {}),
      ...(guessedIds.length > 0 ? { guessedIds } : {}),
      ...(wrongIds.length > 0 ? { wrongIds } : {}),
      ...(typeStats ? { typeStats } : {}),
      ...(aiDiagnosis ? { aiDiagnosis } : {}),
    };
    const key = `${item.date}|${item.score}|${item.total}|${item.durationSec}`;
    const existing = byKey.get(key);
    if (existing) {
      // Keep predictedScore immutable once recorded; allow attaching aiDiagnosis later.
      const mergedPredicted = existing.predictedScore ?? item.predictedScore;
      const mergedMode = existing.mode ?? item.mode;
      const mergedGuessed = existing.guessedIds ?? item.guessedIds;
      const mergedWrong = existing.wrongIds ?? item.wrongIds;
      const mergedStats = existing.typeStats ?? item.typeStats;
      const mergedDiagnosis = item.aiDiagnosis ?? existing.aiDiagnosis;
      byKey.set(key, {
        score: existing.score,
        total: existing.total,
        durationSec: existing.durationSec,
        date: existing.date,
        ...(mergedMode ? { mode: mergedMode } : {}),
        ...(mergedPredicted !== undefined ? { predictedScore: mergedPredicted } : {}),
        ...(mergedGuessed?.length ? { guessedIds: mergedGuessed } : {}),
        ...(mergedWrong?.length ? { wrongIds: mergedWrong } : {}),
        ...(mergedStats ? { typeStats: mergedStats } : {}),
        ...(mergedDiagnosis ? { aiDiagnosis: mergedDiagnosis } : {}),
      });
    } else {
      byKey.set(key, item);
    }
  }
  return [...byKey.values()]
    .sort((a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0))
    .slice(-50);
}

export function examStateToCanonical(
  state: ExamStateLike,
  options?: { updatedAt?: number; webState?: Record<string, unknown> },
): CanonicalPaperProgress {
  const pending = numRecordToStringRecord(state.progress.pendingMultipleChoices);
  const hasSession = isRecord(state.session) && Object.keys(state.session).length > 0;
  const wrongIds = sanitizePositiveIntList(state.progress.wrongIds);
  const wrongSet = new Set(wrongIds);
  const guessedIds = sanitizePositiveIntList(state.progress.guessedIds);
  const resolvedWrongIds = sanitizePositiveIntList(state.progress.resolvedWrongIds).filter((id) => !wrongSet.has(id));
  const reviewDueAt = sanitizeReviewDueAt(state.progress.reviewDueAt);
  return {
    answers: numRecordToStringRecord(state.progress.answers),
    drafts: numRecordToStringRecord(state.progress.drafts),
    starred: sanitizePositiveIntList(state.progress.starred),
    wrongIds,
    ...(guessedIds.length > 0 ? { guessedIds } : {}),
    ...(resolvedWrongIds.length > 0 ? { resolvedWrongIds } : {}),
    ...(reviewDueAt !== undefined && wrongIds.length > 0 ? { reviewDueAt } : {}),
    history: sanitizeHistory(state.progress.history),
    ...(typeof state.progress.lastPracticeQuestionId === 'number' && state.progress.lastPracticeQuestionId > 0
      ? { lastPracticeQuestionId: state.progress.lastPracticeQuestionId }
      : {}),
    ...(Object.keys(pending).length > 0 ? { pendingMultipleChoices: pending } : {}),
    ...(hasSession ? { session: state.session as unknown as Record<string, unknown> } : {}),
    ...(options?.webState && Object.keys(options.webState).length > 0 ? { webState: options.webState } : {}),
    updatedAt: options?.updatedAt ?? Date.now(),
  };
}

export function canonicalToExamState(canonical: CanonicalPaperProgress): {
  state: ExamStateLike;
  webState?: Record<string, unknown>;
} {
  const pending = stringRecordToNumRecord(canonical.pendingMultipleChoices);
  const wrongIds = sanitizePositiveIntList(canonical.wrongIds);
  const wrongSet = new Set(wrongIds);
  const guessedIds = sanitizePositiveIntList(canonical.guessedIds);
  const resolvedWrongIds = sanitizePositiveIntList(canonical.resolvedWrongIds).filter((id) => !wrongSet.has(id));
  const reviewDueAt = sanitizeReviewDueAt(canonical.reviewDueAt);
  return {
    state: {
      progress: {
        answers: stringRecordToNumRecord(canonical.answers),
        drafts: stringRecordToNumRecord(canonical.drafts),
        starred: sanitizePositiveIntList(canonical.starred),
        wrongIds,
        ...(guessedIds.length > 0 ? { guessedIds } : {}),
        ...(resolvedWrongIds.length > 0 ? { resolvedWrongIds } : {}),
        ...(reviewDueAt !== undefined && wrongIds.length > 0 ? { reviewDueAt } : {}),
        history: sanitizeHistory(canonical.history),
        ...(typeof canonical.lastPracticeQuestionId === 'number' && canonical.lastPracticeQuestionId > 0
          ? { lastPracticeQuestionId: canonical.lastPracticeQuestionId }
          : {}),
        ...(Object.keys(pending).length > 0 ? { pendingMultipleChoices: pending } : {}),
      },
      session: isRecord(canonical.session) ? (canonical.session as unknown as NativeSessionLike) : {},
    },
    ...(isRecord(canonical.webState) ? { webState: canonical.webState } : {}),
  };
}

export function mergeCanonicalProgress(a: CanonicalPaperProgress, b: CanonicalPaperProgress): CanonicalPaperProgress {
  const [older, newer] = a.updatedAt <= b.updatedAt ? [a, b] : [b, a];
  const pending = older.pendingMultipleChoices || newer.pendingMultipleChoices
    ? { ...(older.pendingMultipleChoices ?? {}), ...(newer.pendingMultipleChoices ?? {}) }
    : undefined;
  const lastPracticeQuestionId = newer.lastPracticeQuestionId ?? older.lastPracticeQuestionId;
  const session = newer.session ?? older.session;
  const webState = newer.webState ?? older.webState;

  const newerWrongSet = new Set(newer.wrongIds);
  const resolvedWrongIds = sanitizePositiveIntList([
    ...(older.resolvedWrongIds ?? []),
    ...(newer.resolvedWrongIds ?? []),
  ]).filter((id) => !newerWrongSet.has(id));
  const resolvedSet = new Set(resolvedWrongIds);
  const wrongIds = sanitizePositiveIntList([...older.wrongIds, ...newer.wrongIds]).filter(
    (id) => !resolvedSet.has(id),
  );
  const guessedIds = sanitizePositiveIntList(
    newer.guessedIds !== undefined ? newer.guessedIds : (older.guessedIds ?? []),
  );
  const reviewDueAt = wrongIds.length > 0 ? (newer.reviewDueAt ?? older.reviewDueAt) : undefined;

  return {
    answers: { ...older.answers, ...newer.answers },
    drafts: { ...older.drafts, ...newer.drafts },
    starred: sanitizePositiveIntList([...older.starred, ...newer.starred]),
    wrongIds,
    ...(guessedIds.length > 0 ? { guessedIds } : {}),
    ...(resolvedWrongIds.length > 0 ? { resolvedWrongIds } : {}),
    ...(reviewDueAt !== undefined ? { reviewDueAt } : {}),
    history: sanitizeHistory([...older.history, ...newer.history]),
    ...(lastPracticeQuestionId !== undefined ? { lastPracticeQuestionId } : {}),
    ...(pending && Object.keys(pending).length > 0 ? { pendingMultipleChoices: pending } : {}),
    ...(session ? { session } : {}),
    ...(webState ? { webState } : {}),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}
