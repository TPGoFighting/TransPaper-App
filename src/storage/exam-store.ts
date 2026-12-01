import AsyncStorage from '@react-native-async-storage/async-storage';

import type { PaperSummary, SamplePaper } from '@/api/tpaper';

export interface ActiveJob {
  jobId: string;
  fileName: string;
  sampleId?: string;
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

const ACTIVE_JOB_KEY = '@tpaper/active-job';
const RECENT_PAPERS_KEY = '@tpaper/recent-papers';
const LAST_STUDIED_PAPER_KEY = '@tpaper/last-studied-paper';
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

export async function loadExamProgress(paperId: string): Promise<ExamProgress> {
  const stored = await readJson<Partial<ExamProgress>>(`@tpaper/progress/${paperId}`);
  return {
    answers: stored?.answers ?? {},
    lastPracticeQuestionId: stored?.lastPracticeQuestionId,
    pendingMultipleChoices: stored?.pendingMultipleChoices,
    drafts: stored?.drafts ?? {},
    starred: stored?.starred ?? [],
    wrongIds: stored?.wrongIds ?? [],
    history: stored?.history ?? [],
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
): Promise<Record<string, { answered: number; wrong: number }>> {
  if (!paperIds.length) return {};

  const prefix = '@tpaper/progress/';
  const entries = await AsyncStorage.multiGet(paperIds.map((id) => prefix + id));
  return Object.fromEntries(entries.map(([key, raw]) => {
    const progress = parseJson<Partial<ExamProgress>>(raw);
    return [key.slice(prefix.length), {
      answered: Object.values(progress?.answers ?? {}).filter((answer) => typeof answer === 'string' && answer.trim()).length,
      wrong: Array.isArray(progress?.wrongIds) ? progress.wrongIds.length : 0,
    }];
  }));
}

export function saveExamProgress(paperId: string, state: ExamProgress): Promise<void> {
  return AsyncStorage.setItem(`@tpaper/progress/${paperId}`, JSON.stringify(state));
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
