import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import type { PaperSummary, SamplePaper, SubjectiveGrade, UploadMode } from '@/api/tpaper';
import type { CanonicalExamHistoryItem } from '@/lib/progress-codec';

export type ExamHistoryEntry = CanonicalExamHistoryItem;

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
  guessedIds?: number[];
  resolvedWrongIds?: number[];
  reviewDueAt?: number;
  history: ExamHistoryEntry[];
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

export interface ExamSyncMeta {
  updatedAt: number;
  syncedAt?: number;
  dirty?: boolean;
  ownerUserId?: string;
  webState?: Record<string, unknown>;
}

export type ExamRecordWithMeta = ExamProgress & {
  session?: NativeSession;
  _meta?: ExamSyncMeta;
};

export class ExamStorageLimitError extends Error {
  constructor() {
    super('本机答题记录已达存储上限，请缩短本卷的草稿或长答案');
  }
}

const ACTIVE_JOB_KEY = '@tpaper/active-job';
const RECENT_PAPERS_KEY = '@tpaper/recent-papers';
const LAST_STUDIED_PAPER_KEY = '@tpaper/last-studied-paper';
const PAPERS_CATALOG_CACHE_KEY = '@tpaper/papers-catalog';
const MY_PAPERS_KEY = '@tpaper/my-paper-ids';
const EXAM_PROGRESS_PREFIX = '@tpaper/progress/';
const LEGACY_SESSION_PREFIX = '@tpaper/native-session/';
// Leave room in Android's SQLite CursorWindow for the key and row metadata.
const ANDROID_EXAM_RECORD_LIMIT = 2 * 1024 * 1024 - 8 * 1024;
const PAPER_CACHE_PREFIX = '@tpaper/paper-cache/';
const PAPER_CACHE_INDEX = '@tpaper/paper-cache-index';
const PAPER_CACHE_LIMIT = 10;
const PAPER_MEMORY_LIMIT = 12;
const PROGRESS_SUMMARY_CACHE_LIMIT = 256;
let cacheWrite = Promise.resolve();
let progressWrite = Promise.resolve();
export const languagePreferenceKey = '@tpaper/lang-pref';
export type PaperLanguage = 'bi' | 'en' | 'zh';

const RECENT_PAPERS_LIMIT = 20;
let recentWrite = Promise.resolve();
let myPapersWrite = Promise.resolve();

type ProgressSummaryItem = {
  answered: number;
  wrong: number;
  lastExamAt?: number;
  starred?: number;
  resolvedWrong?: number;
  reviewDueAt?: number;
};
const memoryPaperCache = new Map<string, SamplePaper>();
const progressSummaryCache = new Map<string, { raw: string | null; summary: ProgressSummaryItem }>();
let recentPapersCache: { raw: string | null; value: PaperSummary[] } | null = null;
let lastStudiedCache: { raw: string | null; value: PaperSummary | null } | null = null;
let papersCatalogCache: { raw: string | null; value: PaperSummary[] } | null = null;
let myPaperIdsCache: { raw: string | null; value: string[] } | null = null;

function setMemoryPaper(slug: string, paper: SamplePaper): SamplePaper {
  if (memoryPaperCache.has(slug)) memoryPaperCache.delete(slug);
  memoryPaperCache.set(slug, paper);
  if (memoryPaperCache.size > PAPER_MEMORY_LIMIT) {
    const oldest = memoryPaperCache.keys().next().value;
    if (oldest !== undefined) memoryPaperCache.delete(oldest);
  }
  return paper;
}

export function getCachedPaperSync(slug: string): SamplePaper | null {
  const cached = memoryPaperCache.get(slug);
  if (!cached) return null;
  memoryPaperCache.delete(slug);
  memoryPaperCache.set(slug, cached);
  return cached;
}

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

function normalizeExamState(stored: (Partial<ExamProgress> & { session?: NativeSession }) | null, legacySession?: NativeSession | null): ExamState {
  const wrongIds = stored?.wrongIds ?? [];
  const guessedIds = Array.isArray(stored?.guessedIds) && stored.guessedIds.length > 0 ? stored.guessedIds : undefined;
  const resolvedWrongIds = Array.isArray(stored?.resolvedWrongIds) && stored.resolvedWrongIds.length > 0
    ? stored.resolvedWrongIds
    : undefined;
  const reviewDueAt = typeof stored?.reviewDueAt === 'number' && Number.isFinite(stored.reviewDueAt) && stored.reviewDueAt > 0 && wrongIds.length > 0
    ? stored.reviewDueAt
    : undefined;
  return {
    progress: {
      answers: stored?.answers ?? {},
      lastPracticeQuestionId: stored?.lastPracticeQuestionId,
      pendingMultipleChoices: stored?.pendingMultipleChoices,
      drafts: stored?.drafts ?? {},
      starred: stored?.starred ?? [],
      wrongIds,
      ...(guessedIds ? { guessedIds } : {}),
      ...(resolvedWrongIds ? { resolvedWrongIds } : {}),
      ...(reviewDueAt !== undefined ? { reviewDueAt } : {}),
      history: stored?.history ?? [],
    },
    session: stored?.session ?? legacySession ?? {},
  };
}

export async function loadExamRecord(paperId: string): Promise<ExamRecordWithMeta | null> {
  const stored = await readJson<Partial<ExamRecordWithMeta>>(EXAM_PROGRESS_PREFIX + paperId);
  if (!stored) return null;
  const { progress, session } = normalizeExamState(stored, null);
  return {
    ...progress,
    session,
    ...(stored._meta ? { _meta: stored._meta } : {}),
  };
}

export async function loadExamState(paperId: string): Promise<ExamState> {
  const stored = await readJson<Partial<ExamRecordWithMeta>>(EXAM_PROGRESS_PREFIX + paperId);
  const legacySession = stored?.session ? null : await readJson<NativeSession>(LEGACY_SESSION_PREFIX + paperId);
  return normalizeExamState(stored, legacySession);
}

export async function listStoredExamRecords(): Promise<Array<{ paperId: string; record: ExamRecordWithMeta }>> {
  const allKeys = await AsyncStorage.getAllKeys();
  const progressKeys = allKeys.filter((key) => key.startsWith(EXAM_PROGRESS_PREFIX));
  if (!progressKeys.length) return [];
  const entries = await AsyncStorage.multiGet(progressKeys);
  const result: Array<{ paperId: string; record: ExamRecordWithMeta }> = [];
  for (const [key, raw] of entries) {
    const paperId = key.slice(EXAM_PROGRESS_PREFIX.length);
    if (!paperId) continue;
    const stored = parseJson<Partial<ExamRecordWithMeta>>(raw);
    if (!stored) continue;
    const { progress, session } = normalizeExamState(stored, null);
    result.push({
      paperId,
      record: {
        ...progress,
        session,
        ...(stored._meta ? { _meta: stored._meta } : {}),
      },
    });
  }
  return result;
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
  { includeExamDates = false, includeStarred = false }: { includeExamDates?: boolean; includeStarred?: boolean } = {},
): Promise<Record<string, ProgressSummaryItem>> {
  if (!paperIds.length) return {};

  const entries = await AsyncStorage.multiGet(paperIds.map((id) => EXAM_PROGRESS_PREFIX + id));
  const dateFlag = includeExamDates ? ':1' : ':0';
  const starredFlag = includeStarred ? ':1' : ':0';
  return Object.fromEntries(entries.map(([key, raw]) => {
    const id = key.slice(EXAM_PROGRESS_PREFIX.length);
    const cacheKey = id + dateFlag + starredFlag;
    const cached = progressSummaryCache.get(cacheKey);
    if (cached && cached.raw === raw) {
      progressSummaryCache.delete(cacheKey);
      progressSummaryCache.set(cacheKey, cached);
      return [id, cached.summary];
    }

    const progress = parseJson<Partial<ExamProgress>>(raw);
    const lastExamAt = includeExamDates && Array.isArray(progress?.history)
      ? progress.history.reduce((latest, item) => Math.max(latest, Date.parse(item?.date ?? '') || 0), 0)
      : 0;
    const starred = includeStarred
      ? (Array.isArray(progress?.starred) ? progress.starred.length : 0)
      : undefined;
    const wrongCount = Array.isArray(progress?.wrongIds) ? progress.wrongIds.length : 0;
    const resolvedWrong = Array.isArray(progress?.resolvedWrongIds) ? progress.resolvedWrongIds.length : 0;
    const reviewDueAt = wrongCount > 0 && typeof progress?.reviewDueAt === 'number' && progress.reviewDueAt > 0
      ? progress.reviewDueAt
      : undefined;
    const summary: ProgressSummaryItem = {
      answered: Object.values(progress?.answers ?? {}).filter((answer) => typeof answer === 'string' && answer.trim()).length,
      wrong: wrongCount,
      ...(lastExamAt > 0 && { lastExamAt }),
      ...(includeStarred && { starred }),
      ...(resolvedWrong > 0 && { resolvedWrong }),
      ...(reviewDueAt !== undefined && { reviewDueAt }),
    };
    if (progressSummaryCache.has(cacheKey)) progressSummaryCache.delete(cacheKey);
    progressSummaryCache.set(cacheKey, { raw, summary });
    if (progressSummaryCache.size > PROGRESS_SUMMARY_CACHE_LIMIT) {
      const oldest = progressSummaryCache.keys().next().value;
      if (oldest !== undefined) progressSummaryCache.delete(oldest);
    }
    return [id, summary];
  }));
}

async function writeExamRecord(paperId: string, record: ExamRecordWithMeta): Promise<void> {
  const key = EXAM_PROGRESS_PREFIX + paperId;
  const value = JSON.stringify(record);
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
  progressSummaryCache.clear();
  await AsyncStorage.setItem(key, value);
}

function enqueueProgressWrite<T>(operation: () => Promise<T>): Promise<T> {
  const write = progressWrite.then(operation);
  progressWrite = write.then(() => undefined, () => undefined);
  return write;
}

export function saveExamState(
  paperId: string,
  { progress, session }: ExamState,
  options?: { ownerUserId?: string; preserveMeta?: boolean },
): Promise<void> {
  return enqueueProgressWrite(async () => {
    const existing = await readJson<Partial<ExamRecordWithMeta>>(EXAM_PROGRESS_PREFIX + paperId);
    const prevMeta = existing?._meta;
    const ownerUserId = options?.ownerUserId ?? prevMeta?.ownerUserId;
    const nextMeta: ExamSyncMeta = {
      ...(options?.preserveMeta && prevMeta ? prevMeta : {}),
      ...(prevMeta?.syncedAt !== undefined ? { syncedAt: prevMeta.syncedAt } : {}),
      ...(prevMeta?.webState ? { webState: prevMeta.webState } : {}),
      ...(ownerUserId ? { ownerUserId } : {}),
      updatedAt: Date.now(),
      dirty: true,
    };
    await writeExamRecord(paperId, { ...progress, session, _meta: nextMeta });
  });
}

export function applySyncedExamRecord(
  paperId: string,
  { progress, session }: ExamState,
  meta: { updatedAt: number; syncedAt: number; ownerUserId: string; webState?: Record<string, unknown> },
): Promise<boolean> {
  return enqueueProgressWrite(async () => {
    const existing = await readJson<Partial<ExamRecordWithMeta>>(EXAM_PROGRESS_PREFIX + paperId);
    const prevMeta = existing?._meta;
    if (
      prevMeta?.dirty
      && (!prevMeta.ownerUserId || prevMeta.ownerUserId === meta.ownerUserId)
      && (prevMeta.updatedAt ?? 0) > meta.updatedAt
    ) {
      return false;
    }
    await writeExamRecord(paperId, {
      ...progress,
      session,
      _meta: {
        updatedAt: meta.updatedAt,
        syncedAt: meta.syncedAt,
        dirty: false,
        ownerUserId: meta.ownerUserId,
        ...(meta.webState ? { webState: meta.webState } : {}),
      },
    });
    return true;
  });
}

export function markExamRecordSynced(paperId: string, syncedAt: number, ownerUserId: string): Promise<void> {
  return enqueueProgressWrite(async () => {
    const existing = await readJson<Partial<ExamRecordWithMeta>>(EXAM_PROGRESS_PREFIX + paperId);
    if (!existing) return;
    const { progress, session } = normalizeExamState(existing, null);
    const prevMeta = existing._meta;
    if ((prevMeta?.updatedAt ?? 0) > syncedAt) {
      return;
    }
    await writeExamRecord(paperId, {
      ...progress,
      session,
      _meta: {
        ...(prevMeta ?? {}),
        updatedAt: prevMeta?.updatedAt ?? syncedAt,
        syncedAt,
        dirty: false,
        ownerUserId,
      },
    });
  });
}

export function clearUserExamRecords(userId: string): Promise<void> {
  if (!userId) return Promise.resolve();
  return enqueueProgressWrite(async () => {
    const allKeys = await AsyncStorage.getAllKeys();
    const progressKeys = allKeys.filter((key) => key.startsWith(EXAM_PROGRESS_PREFIX));
    if (!progressKeys.length) return;
    const entries = await AsyncStorage.multiGet(progressKeys);
    const keysToRemove: string[] = [];
    for (const [key, raw] of entries) {
      const parsed = parseJson<Partial<ExamRecordWithMeta>>(raw);
      const meta = parsed?._meta;
      if (meta?.ownerUserId === userId && meta.dirty !== true) {
        keysToRemove.push(key);
      }
    }
    if (keysToRemove.length > 0) {
      progressSummaryCache.clear();
      await AsyncStorage.multiRemove(keysToRemove);
    }
  });
}

export async function loadRecentPapers(): Promise<PaperSummary[]> {
  const raw = await AsyncStorage.getItem(RECENT_PAPERS_KEY);
  if (recentPapersCache && recentPapersCache.raw === raw) return recentPapersCache.value;
  const value = parseJson<PaperSummary[]>(raw) ?? [];
  recentPapersCache = { raw, value };
  return value;
}

export function recordRecentPaper(summary: PaperSummary): Promise<void> {
  const write = recentWrite.then(async () => {
    const recent = await loadRecentPapers();
    const updated = [{ ...summary, viewedAt: new Date().toISOString() }, ...recent.filter((paper) => paper.id !== summary.id)]
      .slice(0, RECENT_PAPERS_LIMIT);
    const serialized = JSON.stringify(updated);
    recentPapersCache = { raw: serialized, value: updated };
    await AsyncStorage.setItem(RECENT_PAPERS_KEY, serialized);
  });
  recentWrite = write.catch(() => undefined);
  return write;
}

export async function loadLastStudiedPaper(): Promise<PaperSummary | null> {
  const raw = await AsyncStorage.getItem(LAST_STUDIED_PAPER_KEY);
  if (lastStudiedCache && lastStudiedCache.raw === raw) return lastStudiedCache.value;
  const value = parseJson<PaperSummary>(raw);
  lastStudiedCache = { raw, value };
  return value;
}

export function saveLastStudiedPaper(paper: PaperSummary): Promise<void> {
  const serialized = JSON.stringify(paper);
  lastStudiedCache = { raw: serialized, value: paper };
  return AsyncStorage.setItem(LAST_STUDIED_PAPER_KEY, serialized);
}

export function clearRecentPapers(): Promise<void> {
  recentPapersCache = null;
  const write = recentWrite.then(() => AsyncStorage.removeItem(RECENT_PAPERS_KEY));
  recentWrite = write.catch(() => undefined);
  return write;
}

export function saveCachedPapersCatalog(papers: PaperSummary[]): Promise<void> {
  const serialized = JSON.stringify(papers);
  papersCatalogCache = { raw: serialized, value: papers };
  return AsyncStorage.setItem(PAPERS_CATALOG_CACHE_KEY, serialized);
}

export async function loadCachedPapersCatalog(): Promise<PaperSummary[]> {
  const raw = await AsyncStorage.getItem(PAPERS_CATALOG_CACHE_KEY);
  if (papersCatalogCache && papersCatalogCache.raw === raw) return papersCatalogCache.value;
  const parsed = parseJson<PaperSummary[]>(raw);
  const value = Array.isArray(parsed) ? parsed : [];
  papersCatalogCache = { raw, value };
  return value;
}

export async function loadMyPaperIds(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(MY_PAPERS_KEY);
  if (myPaperIdsCache && myPaperIdsCache.raw === raw) return myPaperIdsCache.value;
  const parsed = parseJson<unknown[]>(raw);
  const value = Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string' && item.length > 0) : [];
  myPaperIdsCache = { raw, value };
  return value;
}

export function recordMyPaperId(id: string): Promise<void> {
  const trimmed = id.trim();
  if (!trimmed) return Promise.resolve();
  const write = myPapersWrite.then(async () => {
    const existing = await loadMyPaperIds();
    const updated = [trimmed, ...existing.filter((item) => item !== trimmed)];
    const serialized = JSON.stringify(updated);
    myPaperIdsCache = { raw: serialized, value: updated };
    await AsyncStorage.setItem(MY_PAPERS_KEY, serialized);
  });
  myPapersWrite = write.catch(() => undefined);
  return write;
}

export async function loadCachedPaper(slug: string): Promise<SamplePaper | null> {
  const mem = getCachedPaperSync(slug);
  if (mem) return mem;
  const loaded = await readJson<SamplePaper>(PAPER_CACHE_PREFIX + slug);
  if (loaded) setMemoryPaper(slug, loaded);
  return loaded;
}

function enqueueCacheWrite(operation: () => Promise<void>) {
  const write = cacheWrite.then(operation);
  cacheWrite = write.catch(() => undefined);
  return write;
}

export function cachePaper(slug: string, paper: SamplePaper): Promise<void> {
  setMemoryPaper(slug, paper);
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
  memoryPaperCache.clear();
  return enqueueCacheWrite(async () => {
    const keys = await AsyncStorage.getAllKeys();
    const cached = keys.filter((key) => key === PAPER_CACHE_INDEX || key.startsWith(PAPER_CACHE_PREFIX));
    if (cached.length) await AsyncStorage.multiRemove(cached);
  });
}
