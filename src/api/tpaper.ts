import { File, Paths, UploadTask, UploadType } from 'expo-file-system';
import { Platform } from 'react-native';

import { enrichPaperFromHtml } from '@/components/exam/paper-enricher';
import { authClient, hasExpoAuthDeps } from '@/lib/auth-client';
import { BASE_URL, UPLOAD_BASE_URL } from '@/lib/config';
import type { CanonicalExamAiDiagnosis, CanonicalExamTypeStat } from '@/lib/progress-codec';

import {
  cachePaper,
  getCachedPaperSync,
  loadCachedPaper,
  loadCachedPapersCatalog,
  saveCachedPapersCatalog,
} from '@/storage/exam-store';

import {
  ApiHttpError,
  TransportError,
  extensionForMimeType,
  isRetryableApiError,
  normalizeUploadFileName,
  retryTransient,
} from './upload-helpers';

export { BASE_URL, UPLOAD_BASE_URL } from '@/lib/config';

export interface QuestionOption {
  key: string;
  text: string;
  textEn?: string;
  textZh?: string;
}

export interface PaperPassage {
  id: string;
  title?: string;
  content: string;
  contentZh?: string;
}

export interface PassageHighlight {
  quote: string;
  color?: 'yellow' | 'cyan' | 'pink' | 'green';
  note: string;
  tag?: string;
}

export type QuestionLayoutArchetype =
  | 'standard'
  | 'compact-grid'
  | 'derivation'
  | 'code-trace'
  | 'reading-split'
  | 'diagram-focus';

export interface QuestionPresentation {
  layout?: QuestionLayoutArchetype;
  optionColumns?: 1 | 2;
}

export type StudyAnnotationColor = 'orange' | 'blue' | 'red';

export interface StudyAnnotation {
  color: StudyAnnotationColor;
  label: string;
  text: string;
}

export interface Question {
  id: number;
  sourceNumber?: string;
  type: 'single-choice' | 'multiple-choice' | 'fill-blank' | 'long-answer';
  section: string;
  question: string;
  questionZh?: string;
  qEn?: string;
  qZh?: string;
  explEn?: string;
  explZh?: string;
  code?: { lang?: string; body: string } | string;
  stemVisualHtml?: string[];
  answerVisualHtml?: string[];
  blanks?: { label?: string; accepted?: string[]; display?: string }[];
  formula?: string;
  image?: string;
  options?: QuestionOption[];
  correctAnswer: string | string[];
  answerUnconfirmed?: boolean;
  explanation: string;
  passageId?: string;
  passageHighlights?: PassageHighlight[];
  presentation?: QuestionPresentation;
  annotations?: StudyAnnotation[];
  points: number;
}

export type PaperGenerationKind = 'transcribed' | 'mock-material' | 'mock-paper';
export type MockDifficulty = 'easy' | 'standard' | 'hard';
export type MockScale = 'match' | 'material' | 'custom';
export type UploadMode = 'transcribe' | 'mock-material' | 'mock-paper';

export interface MockExamConfig {
  difficulty?: MockDifficulty;
  scale?: MockScale;
  customQuestionCount?: number;
  customSpec?: string;
  focusNote?: string;
}

export interface UploadOptions {
  mode?: UploadMode;
  mockConfig?: MockExamConfig;
}

export interface SamplePaper {
  id: string;
  title: string;
  titleEn?: string;
  isBilingual?: boolean;
  enriching?: boolean;
  subject: string;
  grade: string;
  durationMinutes: number;
  totalPoints: number;
  description: string;
  questions: Question[];
  figures?: Record<string, string | { svg: string; caption?: string }>;
  passages?: Record<string, PaperPassage | string>;
  school?: string;
  accessTier?: 'free' | 'member';
  generationKind?: PaperGenerationKind;
  sourcePaperId?: string;
  difficulty?: MockDifficulty;
}

export interface PaperSummary {
  id: string;
  title: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  totalPoints: number;
  questionCount: number;
  isSample: boolean;
  school?: string;
  accessTier?: 'free' | 'member';
  generationKind?: PaperGenerationKind;
  sourcePaperId?: string;
  difficulty?: MockDifficulty;
  viewedAt?: string;
}

export type JobStatus =
  | 'uploaded'
  | 'parsing'
  | 'understanding'
  | 'designing'
  | 'generating'
  | 'verifying'
  | 'repairing'
  | 'ready'
  | 'failed';

export interface JobState {
  id: string;
  fileName: string;
  status: JobStatus;
  mode?: UploadMode;
  progressPercent: number;
  liveActivity?: string;
  updatedAt?: string | number;
  paperId?: string;
  paper?: SamplePaper;
  hasCustomHtml: boolean;
  error?: string;
}

export interface SubjectiveGrade {
  score: number;
  feedback: string;
  strengths: string[];
  missingPoints: string[];
  confidence: 'high' | 'medium' | 'low';
}

export interface SubjectiveGradePayload {
  question: string;
  answer: string;
  referenceAnswer?: unknown;
  explanation?: unknown;
  points: number;
}

export interface ExamRubricTypeItem {
  type: Question['type'];
  count: number;
  pointsEach: number;
  weightPercent: number;
}

export interface ExamRubricSectionItem {
  title: string;
  weightPercent: number;
  sampleTopics: string[];
}

export interface ExamRubric {
  sourcePaperIds: string[];
  sourceTitles: string[];
  subject: string;
  grade: string;
  questionCount: number;
  totalPoints: number;
  durationMinutes: number;
  typeMix: ExamRubricTypeItem[];
  sectionWeights: ExamRubricSectionItem[];
  difficultyMix: {
    easy: number;
    medium: number;
    hard: number;
  };
  styleNotes: string[];
  note?: string;
}

export interface DiagnosePaperRequest {
  paperId?: string;
  paperTitle: string;
  subject?: string;
  score: number;
  total: number;
  predictedScore?: number;
  durationSec?: number;
  typeStats?: Record<string, CanonicalExamTypeStat>;
  wrongItems: {
    id: number;
    type: string;
    section?: string;
    question: string;
    userAnswer?: string;
    correctAnswer?: string;
    points: number;
    earned: number;
    traps?: string[];
  }[];
  guessedCorrectItems?: {
    id: number;
    type: string;
    section?: string;
    question: string;
    traps?: string[];
  }[];
}

export interface DiagnosePaperResponse {
  success: true;
  source: 'ai' | 'heuristic';
  diagnosis: CanonicalExamAiDiagnosis;
}

type JobReceipt = { jobId: string; fileName?: string; status?: JobStatus };
type PaperDetail = { paper: SamplePaper; html?: string; hasCustomHtml?: boolean };

async function withTimeout<T>(
  action: string,
  timeoutMs: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await operation(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) {
      throw new TransportError(`${action}超时，请稍后重试`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function toTransportError(action: string, error: unknown): Error {
  if (error instanceof Error && error.name === 'AbortError') throw error;

  const msg = (error instanceof Error ? error.message : typeof error === 'string' ? error : '').trim();
  if (!msg || /network|failed to fetch|unable to resolve host|failed to connect|socket|timeout|ssl|tls|dns|offline|connection/i.test(msg)) {
    return new TransportError(`${action}失败，请检查网络连接后重试`);
  }
  return new TransportError(`${action}失败：${msg}`);
}

function parseApiResponse<T>(action: string, status: number, body: string): T {
  const ok = status >= 200 && status < 300;
  const fallback = ok ? `${action}失败，服务器返回的数据格式有误` : `${action}失败（HTTP ${status}）`;
  let result: (T & { success?: boolean; error?: string; retryable?: boolean }) | null;
  try {
    result = JSON.parse(body);
  } catch {
    throw new ApiHttpError(fallback, status);
  }

  if (!ok || result?.success !== true) {
    const detail = typeof result?.error === 'string' && result.error.trim();
    throw new ApiHttpError(detail ? `${action}失败：${detail}` : fallback, status, Boolean(result?.retryable));
  }
  return result;
}

async function getSessionCookie(): Promise<string> {
  if (Platform.OS === 'web' || !hasExpoAuthDeps || typeof authClient.getCookie !== 'function') return '';
  try {
    return (await authClient.getCookie()) || '';
  } catch {
    return '';
  }
}

async function withAuthHeaders(init?: RequestInit): Promise<RequestInit> {
  const headers = new Headers(init?.headers);
  const cookie = await getSessionCookie();
  if (cookie && !headers.has('Cookie')) headers.set('Cookie', cookie);
  return {
    ...init,
    headers,
    credentials: Platform.OS === 'web' ? 'include' : 'omit',
  };
}

function request<T>(path: string, action: string, init?: RequestInit, timeoutMs = 15_000, baseUrl = BASE_URL) {
  return withTimeout(action, timeoutMs, async (signal) => {
    let response: Response;
    let body: string;
    try {
      const authedInit = await withAuthHeaders(init);
      response = await fetch(`${baseUrl}/api/papers${path}`, { ...authedInit, signal });
      body = await response.text();
    } catch (error) {
      throw toTransportError(action, error);
    }
    return parseApiResponse<T>(action, response.status, body);
  });
}

function jsonPost(payload: object): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  };
}

const singleUploadLimit = 1 * 1024 * 1024;
const uploadChunkSize = 96 * 1024;
const maxUploadSize = 2000 * 32 * 1024;

function encodeChunkBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let encoded = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1] ?? 0;
    const third = bytes[index + 2] ?? 0;
    encoded += alphabet[first >> 2] + alphabet[((first & 3) << 4) | (second >> 4)];
    encoded += index + 1 < bytes.length ? alphabet[((second & 15) << 2) | (third >> 6)] : '=';
    encoded += index + 2 < bytes.length ? alphabet[third & 63] : '=';
  }
  return encoded;
}

async function uploadChunksToStaging(
  size: number,
  readChunk: (start: number, end: number) => Uint8Array | Promise<Uint8Array>,
  fileName: string,
  mimeType?: string | null,
  mode?: UploadMode,
): Promise<{ uploadId: string; totalChunks: number; fileName: string; mimeType?: string }> {
  if (size > maxUploadSize) throw new Error('试卷文件超过 62.5 MiB');

  const randomId = globalThis.crypto?.randomUUID?.()
    ?? [Math.random(), Math.random()].map(value => value.toString(36).slice(2)).join('');
  const uploadId = `up_${Date.now()}_${randomId}`;
  const totalChunks = Math.max(1, Math.ceil(size / uploadChunkSize));
  let nextIndex = 0;
  let failed = false;

  async function uploadChunks() {
    try {
      while (!failed && nextIndex < totalChunks) {
        const chunkIndex = nextIndex++;
        const start = chunkIndex * uploadChunkSize;
        const bytes = await readChunk(start, Math.min(start + uploadChunkSize, size));
        const body = jsonPost({
          uploadId, chunkIndex, totalChunks, dataBase64: encodeChunkBase64(bytes),
          ...(mode && mode !== 'transcribe' ? { mode } : {}),
        });
        for (let attempt = 0; !failed; attempt++) {
          try {
            await request('/upload/chunk', '上传试卷分片', body, 25_000, UPLOAD_BASE_URL);
            break;
          } catch (error) {
            if (!isRetryableApiError(error) || attempt === 3) throw error;
            if (!failed) await new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt));
          }
        }
      }
    } catch (error) {
      failed = true;
      throw error;
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, totalChunks) }, uploadChunks));
  return {
    uploadId,
    totalChunks,
    fileName,
    ...(mimeType ? { mimeType } : {}),
  };
}

async function uploadChunkedPaper(
  size: number,
  readChunk: (start: number, end: number) => Uint8Array | Promise<Uint8Array>,
  fileName: string,
  mimeType?: string | null,
  options?: UploadOptions,
): Promise<JobReceipt> {
  if (size <= 0) throw new Error('所选文件为空，请重新选择');
  const staged = await uploadChunksToStaging(size, readChunk, fileName, mimeType, options?.mode);
  const modePayload = options?.mode && options.mode !== 'transcribe'
    ? { mode: options.mode, mockConfig: options.mockConfig }
    : {};
  return request<JobReceipt>(
    '/upload/complete',
    '完成试卷上传',
    jsonPost({ ...staged, ...modePayload }),
    25_000,
    UPLOAD_BASE_URL,
  );
}

const PAPERS_CACHE_TTL_MS = 15_000;
let papersCache: { data: PaperSummary[]; fetchedAt: number; signature: string } | null = null;
let papersInFlight: Promise<PaperSummary[]> | null = null;
const paperDetailInFlight = new Map<string, Promise<PaperDetail>>();

export function clearPapersMemoryCache(): void {
  papersCache = null;
  papersInFlight = null;
}

export function getCachedPapersSync(): PaperSummary[] | null {
  return papersCache?.data ?? null;
}

export function loadOfflinePapers(): Promise<PaperSummary[]> {
  return loadCachedPapersCatalog();
}

export async function fetchPapers({ forceRefresh = false }: { forceRefresh?: boolean } = {}): Promise<PaperSummary[]> {
  if (!forceRefresh && papersCache && Date.now() - papersCache.fetchedAt < PAPERS_CACHE_TTL_MS) {
    return papersCache.data;
  }
  if (!forceRefresh && papersInFlight) {
    return papersInFlight;
  }

  const run = request<{ papers: PaperSummary[] }>('', '加载试卷列表')
    .then(({ papers }) => {
      void saveCachedPapersCatalog(papers).catch(() => {});
      const signature = JSON.stringify(papers);
      if (papersCache && papersCache.signature === signature) {
        papersCache = { ...papersCache, fetchedAt: Date.now() };
        return papersCache.data;
      }
      papersCache = { data: papers, fetchedAt: Date.now(), signature };
      return papers;
    })
    .finally(() => {
      if (papersInFlight === run) papersInFlight = null;
    });

  if (!forceRefresh) papersInFlight = run;
  return run;
}

export async function uploadPaperFile({
  uri,
  name,
  mimeType,
  options,
}: {
  uri: string;
  name: string;
  mimeType?: string | null;
  options?: UploadOptions;
}): Promise<JobReceipt> {
  const action = '上传试卷文件';
  const uploadTimeout = 180_000;
  const safeName = normalizeUploadFileName(name, mimeType);
  const uploadMode = options?.mode && options.mode !== 'transcribe' ? options.mode : undefined;
  const mockConfigJson = uploadMode && options?.mockConfig ? JSON.stringify(options.mockConfig) : undefined;
  if (Platform.OS === 'web') {
    const readAction = '读取试卷文件';
    const file = await withTimeout(readAction, 15_000, async (signal) => {
      try {
        const response = await fetch(uri, { signal });
        if (response.ok) return await response.blob();
      } catch (error) {
        throw toTransportError(readAction, error);
      }
      throw new Error('读取试卷文件失败，请重新选择文件');
    });
    if (!file.size) throw new Error('所选文件为空，请重新选择');
    const webMimeType = mimeType || file.type;
    const webName = normalizeUploadFileName(safeName, webMimeType);
    if (file.size > singleUploadLimit) {
      return uploadChunkedPaper(file.size, async (start, end) => {
        return new Uint8Array(await file.slice(start, end).arrayBuffer());
      }, webName, webMimeType, options);
    }
    const body = new FormData();
    body.append('file', mimeType ? file.slice(0, file.size, mimeType) : file, webName);
    body.append('fileName', webName);
    if (uploadMode) body.append('mode', uploadMode);
    if (mockConfigJson) body.append('mockConfig', mockConfigJson);
    return request<JobReceipt>('/upload', action, { method: 'POST', body }, uploadTimeout, UPLOAD_BASE_URL);
  }

  let sourceFile: File;
  let size: number;
  try {
    sourceFile = new File(uri);
    size = sourceFile.size;
  } catch (error) {
    throw toTransportError(action, error);
  }
  if (size > maxUploadSize) throw new Error('试卷文件超过 62.5 MiB');
  if (size > 0 && size <= singleUploadLimit) {
    try {
      const { status, body } = await withTimeout(action, uploadTimeout, async (signal) => {
        let tempFile: File | undefined;
        let task: UploadTask | undefined;
        try {
          if (!/^[\x20-\x7E]+$/.test(sourceFile.name)) {
            const extension = /\.[a-z0-9]{1,10}$/i;
            const ext = sourceFile.name.match(extension)?.[0] ?? safeName.match(extension)?.[0]
              ?? extensionForMimeType(mimeType) ?? '.bin';
            tempFile = new File(Paths.cache, `upload-${Date.now()}${ext}`);
            await sourceFile.copy(tempFile);
          }

          const uploadFile = tempFile ?? sourceFile;
          const parameters: Record<string, string> = { fileName: safeName };
          if (uploadMode) parameters.mode = uploadMode;
          if (mockConfigJson) parameters.mockConfig = mockConfigJson;
          const cookie = await getSessionCookie();
          task = new UploadTask(uploadFile, `${UPLOAD_BASE_URL}/api/papers/upload`, {
            httpMethod: 'POST',
            uploadType: UploadType.MULTIPART,
            fieldName: 'file',
            mimeType: mimeType || 'application/octet-stream',
            ...(cookie ? { headers: { Cookie: cookie } } : {}),
            parameters,
            signal,
          });
          return await task.uploadAsync();
        } catch (error) {
          throw toTransportError(action, error);
        } finally {
          try {
            task?.release();
          } finally {
            try {
              tempFile?.delete();
            } catch {
              // Preserve the upload result if cache cleanup fails.
            }
          }
        }
      });
      return parseApiResponse<JobReceipt>(action, status, body);
    } catch (error) {
      if (!isRetryableApiError(error)) throw error;
    }
  }

  const bytes = await sourceFile.bytes().catch(error => {
    throw toTransportError('读取试卷文件', error);
  });
  if (!bytes.length) throw new Error('所选文件为空，请重新选择');
  if (bytes.length > maxUploadSize) throw new Error('试卷文件超过 62.5 MiB');
  return uploadChunkedPaper(bytes.length, (start, end) => bytes.subarray(start, end), safeName, mimeType, options);
}

export async function uploadPaperFiles(
  files: { uri: string; name: string; mimeType?: string | null }[],
  options?: UploadOptions,
): Promise<JobReceipt> {
  if (!files.length) throw new Error('请先选择要上传的文件或图片');
  if (files.length === 1) {
    return uploadPaperFile({ ...files[0], options });
  }
  if (files.length > 30) throw new Error('单次最多上传 30 个文件');

  let totalBytes = 0;
  const descriptors: { uploadId: string; totalChunks: number; fileName: string; mimeType?: string }[] = [];
  for (const [index, item] of files.entries()) {
    const safeName = normalizeUploadFileName(item.name, item.mimeType, `试卷_${index + 1}`);
    if (Platform.OS === 'web') {
      const readAction = '读取试卷文件';
      const blob = await withTimeout(readAction, 15_000, async (signal) => {
        try {
          const response = await fetch(item.uri, { signal });
          if (response.ok) return await response.blob();
        } catch (error) {
          throw toTransportError(readAction, error);
        }
        throw new Error(`读取文件 ${safeName} 失败，请重新选择`);
      });
      if (!blob.size) throw new Error(`文件 ${safeName} 为空，请重新选择`);
      totalBytes += blob.size;
      if (totalBytes > maxUploadSize) throw new Error('多文件总大小超过 62.5 MiB');
      descriptors.push(await uploadChunksToStaging(
        blob.size,
        async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer()),
        normalizeUploadFileName(safeName, item.mimeType || blob.type),
        item.mimeType || blob.type,
        options?.mode,
      ));
    } else {
      let bytes: Uint8Array;
      try {
        bytes = await new File(item.uri).bytes();
      } catch (error) {
        throw toTransportError('读取试卷文件', error);
      }
      if (!bytes.length) throw new Error(`文件 ${safeName} 为空，请重新选择`);
      totalBytes += bytes.length;
      if (totalBytes > maxUploadSize) throw new Error('多文件总大小超过 62.5 MiB');
      descriptors.push(await uploadChunksToStaging(
        bytes.length,
        (start, end) => bytes.subarray(start, end),
        safeName,
        item.mimeType,
        options?.mode,
      ));
    }
  }

  const compositeName = `${descriptors[0].fileName.replace(/\.[^.]+$/, '')} 等 ${files.length} 个文件`;
  const modePayload = options?.mode && options.mode !== 'transcribe'
    ? { mode: options.mode, mockConfig: options.mockConfig }
    : {};
  return request<JobReceipt>(
    '/upload/complete',
    '完成多文件上传',
    jsonPost({ files: descriptors, fileName: compositeName, ...modePayload }),
    25_000,
    UPLOAD_BASE_URL,
  );
}

export function uploadPaperText(text: string, options?: UploadOptions): Promise<JobReceipt> {
  const modePayload = options?.mode && options.mode !== 'transcribe'
    ? { mode: options.mode, mockConfig: options.mockConfig }
    : {};
  let init = jsonPost({ text, ...modePayload });
  const send = () => request<JobReceipt>('/upload', '上传试卷文本', init, 60_000, UPLOAD_BASE_URL);
  return retryTransient(async () => {
    try {
      return await send();
    } catch (error) {
      // Older deployments reject JSON before reading the form or creating a job.
      if (!(error instanceof ApiHttpError) || init.body instanceof FormData) throw error;
      const unsupportedFormat = error.status === 415
        || (error.status === 500 && /Content-Type was not one of.*multipart\/form-data/i.test(error.message));
      if (!unsupportedFormat) throw error;

      const body = new FormData();
      body.append('text', text);
      if (modePayload.mode) {
        body.append('mode', modePayload.mode);
        if (modePayload.mockConfig) body.append('mockConfig', JSON.stringify(modePayload.mockConfig));
      }
      init = { method: 'POST', body };
      return send();
    }
  }, { maxRetries: 2, baseDelayMs: 500 });
}

export function generateMockPaper(payload: {
  sourcePaperId: string;
  sourcePaperIds?: string[];
  examRubric?: ExamRubric;
  difficulty?: MockDifficulty;
  scale?: MockScale;
  customQuestionCount?: number;
  customSpec?: string;
  wrongQuestionIds?: number[];
  focusNote?: string;
}): Promise<JobReceipt> {
  return request<JobReceipt>('/mock', '启动模拟卷生成', jsonPost(payload), 25_000);
}

export function requestPaperDiagnosis(payload: DiagnosePaperRequest): Promise<DiagnosePaperResponse> {
  return request<DiagnosePaperResponse>('/diagnose', '生成 AI 深度诊断', jsonPost(payload), 45_000);
}

export function requestExamRubric(
  sourcePaperIds: string[],
  note?: string,
): Promise<{ success: true; source: 'ai' | 'heuristic'; rubric: ExamRubric }> {
  const trimmed = note?.trim();
  return request<{ success: true; source: 'ai' | 'heuristic'; rubric: ExamRubric }>(
    '/rubric',
    '提取考情 Rubric',
    jsonPost({
      sourcePaperIds,
      ...(trimmed ? { note: trimmed } : {}),
    }),
    45_000,
  );
}

export async function fetchJobStatus(jobId: string): Promise<JobState> {
  const { job } = await request<{ job: JobState }>(`/status/${encodeURIComponent(jobId)}`, '查询生成进度', undefined, 25_000);
  return job;
}

function requestPaperDetail(path: string) {
  const action = '加载试卷详情';
  return request<PaperDetail>(path, action, undefined, 8_000, UPLOAD_BASE_URL)
    .catch(() => request<PaperDetail>(path, action, undefined, 45_000));
}

export async function fetchPaperDetail(id: string, { forceRefresh = false } = {}): Promise<PaperDetail> {
  if (!forceRefresh) {
    const mem = getCachedPaperSync(id);
    if (mem?.id === id && Array.isArray(mem.questions) && mem.questions.length) {
      return { paper: mem };
    }
    const inflight = paperDetailInFlight.get(id);
    if (inflight) return inflight;
  }

  const task = (async (): Promise<PaperDetail> => {
    if (!forceRefresh) {
      const paper = await loadCachedPaper(id).catch(() => null);
      if (paper?.id === id && Array.isArray(paper.questions) && paper.questions.length) return { paper };
    }

    const path = `/${encodeURIComponent(id)}`;
    let result = await requestPaperDetail(`${path}?slim=1`);
    if (!result.paper.questions?.length && !result.html) result = await requestPaperDetail(path);

    const paper = enrichPaperFromHtml(result.paper, result.html);
    if (paper.questions.length) await cachePaper(id, paper).catch(() => {});
    return { paper };
  })().finally(() => {
    if (paperDetailInFlight.get(id) === task) paperDetailInFlight.delete(id);
  });

  if (!forceRefresh) paperDetailInFlight.set(id, task);
  return task;
}

export function prefetchPaperDetail(id: string): void {
  if (!id || getCachedPaperSync(id) || paperDetailInFlight.has(id)) return;
  void fetchPaperDetail(id).catch(() => {});
}

export async function gradeSubjectiveAnswer(payload: SubjectiveGradePayload): Promise<SubjectiveGrade> {
  const { grade } = await retryTransient(
    () => request<{ grade: SubjectiveGrade }>('/grade', '批改主观题', jsonPost(payload), 60_000),
    { maxRetries: 2, baseDelayMs: 600 },
  );
  return grade;
}
