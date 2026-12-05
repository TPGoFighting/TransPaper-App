import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import type { PaperSummary, SamplePaper, SubjectiveGrade, UploadMode } from '@/api/tpaper';

export interface ActiveJob {
  jobId: string;
  fileName: string;
  sampleId?: string;
  mode?: UploadMode;
}

export interface ExamProgress {
  answers: Record<number, string>;
  lastPracticeQuestionId?: number;
  pendingMultipleChoices?: Record<number, string>;
  drafts: Record<number, string>;
  starred: number[];
  wrongIds: number[];
  history: { score: number; total: number; durationSec: number; date: string }[];
}

export type NativeSession = {
  practiceGrades?: Record<number, SubjectiveGrade>;
  exam?: {
    answers: ExamProgress['answers'];
    startedAt: number;
    lastQuestionId?: number;
    result?: { score: number; total?: number; grades: Record<number, SubjectiveGrade> };
  };
};

export type ExamState = { progress: ExamProgress; session: NativeSession };

export class ExamStorageLimitError extends Error {
  constructor() {
    super('本机答题记录已达存储上限，请缩短本卷的草稿或长答案');
  }
}

const ACTIVE_JOB_KEY = '@tpaper/active-job';
const RECENT_PAPERS_KEY = '@tpaper/recent-papers';
const LAST_STUDIED_PAPER_KEY = '@tpaper/last-studied-paper';
const EXAM_PROGRESS_PREFIX = '@tpaper/progress/';
const LEGACY_SESSION_PREFIX = '@tpaper/native-session/';
// Leave room in Android's SQLite CursorWindow for the key and row metadata.
const ANDROID_EXAM_RECORD_LIMIT = 2 * 1024 * 1024 - 8 * 1024;
const PAPER_CACHE_PREFIX = '@tpaper/paper-cache/';
const PAPER_CACHE_INDEX = '@tpaper/paper-cache-index';
const PAPER_CACHE_LIMIT = 10;
let cacheWrite = Promise.resolve();
export const languagePreferenceKey = '@tpaper/lang-pref';
export type PaperLanguage = 'bi' | 'en' | 'zh';

const RECENT_PAPERS_LIMIT = 20;
let recentWrite = Promise.resolve();

async function readJson<T>(key: string): Promise<T | null> {
  return parseJson<T>(await AsyncStorage.getItem(key));
}

function parseJson<T>(stored: string | null): T | null {
  if (stored === null) return null;

  try {
    return JSON.parse(stored) as T;
  } catch {
    return null;
  }
}

export function saveActiveJob(job: ActiveJob | null): Promise<void> {
  return job
    ? AsyncStorage.setItem(ACTIVE_JOB_KEY, JSON.stringify(job))
    : AsyncStorage.removeItem(ACTIVE_JOB_KEY);
}

export function loadActiveJob(): Promise<ActiveJob | null> {
  return readJson<ActiveJob>(ACTIVE_JOB_KEY);
}

export async function loadExamState(paperId: string): Promise<ExamState> {
  const stored = await readJson<Partial<ExamProgress> & { session?: NativeSession }>(EXAM_PROGRESS_PREFIX + paperId);
  return {
    progress: {
      answers: stored?.answers ?? {},
      lastPracticeQuestionId: stored?.lastPracticeQuestionId,
      pendingMultipleChoices: stored?.pendingMultipleChoices,
      drafts: stored?.drafts ?? {},
      starred: stored?.starred ?? [],
      wrongIds: stored?.wrongIds ?? [],
      history: stored?.history ?? [],
    },
    session: stored?.session ?? await readJson<NativeSession>(LEGACY_SESSION_PREFIX + paperId) ?? {},
  };
}

export function getResumeQuestionIndex(
  questions: readonly Pick<SamplePaper['questions'][number], 'id'>[],
  lastQuestionId: number | undefined,
  answers: ExamProgress['answers'],
): number {
  const savedIndex = questions.findIndex(({ id }) => id === lastQuestionId);
  if (savedIndex >= 0) return savedIndex;
  return Math.max(0, questions.findIndex(({ id }) => !answers[id]?.trim()));
}

export async function loadPaperProgressSummary(
  paperIds: string[],
  { includeExamDates = false }: { includeExamDates?: boolean } = {},
): Promise<Record<string, { answered: number; wrong: number; lastExamAt?: number }>> {
  if (!paperIds.length) return {};

  const entries = await AsyncStorage.multiGet(paperIds.map((id) => EXAM_PROGRESS_PREFIX + id));
  return Object.fromEntries(entries.map(([key, raw]) => {
    const progress = parseJson<Partial<ExamProgress>>(raw);
    const lastExamAt = includeExamDates && Array.isArray(progress?.history)
      ? progress.history.reduce((latest, item) => Math.max(latest, Date.parse(item?.date ?? '') || 0), 0)
      : 0;
    return [key.slice(EXAM_PROGRESS_PREFIX.length), {
      answered: Object.values(progress?.answers ?? {}).filter((answer) => typeof answer === 'string' && answer.trim()).length,
      wrong: Array.isArray(progress?.wrongIds) ? progress.wrongIds.length : 0,
      ...(lastExamAt > 0 && { lastExamAt }),
    }];
  }));
}

export async function saveExamState(paperId: string, { progress, session }: ExamState): Promise<void> {
  const key = EXAM_PROGRESS_PREFIX + paperId;
  const value = JSON.stringify({ ...progress, session });
  if (Platform.OS === 'android' && (key.length + value.length) * 3 >= ANDROID_EXAM_RECORD_LIMIT) {
    let bytes = 0;
    for (const text of [key, value]) {
      for (const character of text) {
        const first = character.charCodeAt(0);
        bytes += character.length === 2 ? 4 : first < 0x80 ? 1 : first < 0x800 ? 2 : 3;
        if (bytes >= ANDROID_EXAM_RECORD_LIMIT) throw new ExamStorageLimitError();
      }
    }
  }
  await AsyncStorage.setItem(key, value);
}

export async function loadRecentPapers(): Promise<PaperSummary[]> {
  return (await readJson<PaperSummary[]>(RECENT_PAPERS_KEY)) ?? [];
}

export function recordRecentPaper(summary: PaperSummary): Promise<void> {
  const write = recentWrite.then(async () => {
    const recent = await loadRecentPapers();
    const updated = [{ ...summary, viewedAt: new Date().toISOString() }, ...recent.filter((paper) => paper.id !== summary.id)]
      .slice(0, RECENT_PAPERS_LIMIT);
    await AsyncStorage.setItem(RECENT_PAPERS_KEY, JSON.stringify(updated));
  });
  recentWrite = write.catch(() => undefined);
  return write;
}

export function loadLastStudiedPaper(): Promise<PaperSummary | null> {
  return readJson<PaperSummary>(LAST_STUDIED_PAPER_KEY);
}

export function saveLastStudiedPaper(paper: PaperSummary): Promise<void> {
  return AsyncStorage.setItem(LAST_STUDIED_PAPER_KEY, JSON.stringify(paper));
}

export function clearRecentPapers(): Promise<void> {
  const write = recentWrite.then(() => AsyncStorage.removeItem(RECENT_PAPERS_KEY));
  recentWrite = write.catch(() => undefined);
  return write;
}

export function loadCachedPaper(slug: string): Promise<SamplePaper | null> {
  return readJson<SamplePaper>(PAPER_CACHE_PREFIX + slug);
}

function enqueueCacheWrite(operation: () => Promise<void>) {
  const write = cacheWrite.then(operation);
  cacheWrite = write.catch(() => undefined);
  return write;
}

export function cachePaper(slug: string, paper: SamplePaper): Promise<void> {
  return enqueueCacheWrite(async () => {
    const index = (await readJson<string[]>(PAPER_CACHE_INDEX)) ?? [];
    const ordered = [slug, ...index.filter((id) => id !== slug)];
    const evicted = ordered.slice(PAPER_CACHE_LIMIT);
    if (evicted.length) await AsyncStorage.multiRemove(evicted.map((id) => PAPER_CACHE_PREFIX + id));
    await AsyncStorage.multiSet([
      [PAPER_CACHE_PREFIX + slug, JSON.stringify(paper)],
      [PAPER_CACHE_INDEX, JSON.stringify(ordered.slice(0, PAPER_CACHE_LIMIT))],
    ]);
  });
}

export function clearPaperCache(): Promise<void> {
  return enqueueCacheWrite(async () => {
    const keys = await AsyncStorage.getAllKeys();
    const cached = keys.filter((key) => key === PAPER_CACHE_INDEX || key.startsWith(PAPER_CACHE_PREFIX));
    if (cached.length) await AsyncStorage.multiRemove(cached);
  });
}
