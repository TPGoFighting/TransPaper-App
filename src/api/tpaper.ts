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
  onProgress?: (percent: number) => void;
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
    throw new ApiHttpError(fallback, status, false, status === 400);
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

function preferredUploadBaseUrl(): string {
  return Platform.OS === 'web' ? BASE_URL : UPLOAD_BASE_URL;
}

const singleUploadLimit = 1 * 1024 * 1024;
const uploadChunkSize = 128 * 1024;
const maxUploadSize = 2000 * 32 * 1024;

type ReadUploadChunk = (start: number, end: number) => Uint8Array<ArrayBuffer> | Promise<Uint8Array<ArrayBuffer>>;

function trackUploadProgress(totalBytes: number, onProgress?: UploadOptions['onProgress']) {
  if (!onProgress) return;
  let uploadedBytes = 0;
  onProgress(0);
  return (chunkBytes: number) => {
    uploadedBytes += chunkBytes;
    onProgress(Math.max(1, Math.floor(uploadedBytes * 100 / totalBytes)));
  };
}

async function uploadChunksToStaging(
  size: number,
  readChunk: ReadUploadChunk,
  fileName: string,
  mimeType?: string | null,
  mode?: UploadMode,
  onChunkUploaded?: (bytes: number) => void,
  initialBaseUrl = preferredUploadBaseUrl(),
): Promise<{ uploadId: string; totalChunks: number; fileName: string; mimeType?: string; baseUrl: string }> {
  if (size > maxUploadSize) throw new Error('试卷文件超过 62.5 MiB');

  const randomId = globalThis.crypto?.randomUUID?.()
    ?? [Math.random(), Math.random()].map(value => value.toString(36).slice(2)).join('');
  const uploadId = `up_${Date.now()}_${randomId}`;
  const totalChunks = Math.max(1, Math.ceil(size / uploadChunkSize));
  let activeBaseUrl = initialBaseUrl;
  let nextIndex = 1;
  let failed = false;

  async function uploadChunk(chunkIndex: number) {
    const start = chunkIndex * uploadChunkSize;
    const bytes = await readChunk(start, Math.min(start + uploadChunkSize, size));
    const params = new URLSearchParams({
      uploadId, chunkIndex: String(chunkIndex), totalChunks: String(totalChunks),
      ...(mode && mode !== 'transcribe' ? { mode } : {}),
    });
    const init: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes,
    };
    for (let retries = 0; !failed;) {
      try {
        await request(`/upload/chunk?${params}`, '上传试卷分片', init, 45_000, activeBaseUrl);
        break;
      } catch (error) {
        if (!isRetryableApiError(error) || retries === 3) throw error;
        if (chunkIndex === 0 && activeBaseUrl !== BASE_URL) {
          activeBaseUrl = BASE_URL;
          continue;
        }
        if (!failed) await new Promise(resolve => setTimeout(resolve, 300 * 2 ** retries));
        retries++;
      }
    }
    if (!failed) onChunkUploaded?.(bytes.byteLength);
  }

  async function uploadChunks() {
    try {
      while (!failed && nextIndex < totalChunks) {
        await uploadChunk(nextIndex++);
      }
    } catch (error) {
      failed = true;
      throw error;
    }
  }

  await uploadChunk(0);
  await Promise.all(Array.from({ length: Math.min(6, totalChunks - 1) }, uploadChunks));
  return {
    baseUrl: activeBaseUrl,
    uploadId,
    totalChunks,
    fileName,
    ...(mimeType ? { mimeType } : {}),
  };
}

async function uploadChunkedPaper(
  size: number,
  readChunk: ReadUploadChunk,
  fileName: string,
  mimeType?: string | null,
  options?: UploadOptions,
): Promise<JobReceipt> {
  if (size <= 0) throw new Error('所选文件为空，请重新选择');
  const { baseUrl, ...staged } = await uploadChunksToStaging(
    size, readChunk, fileName, mimeType, options?.mode, trackUploadProgress(size, options?.onProgress),
  );
  const modePayload = options?.mode && options.mode !== 'transcribe'
    ? { mode: options.mode, mockConfig: options.mockConfig }
    : {};
  return request<JobReceipt>(
    '/upload/complete',
    '完成试卷上传',
    jsonPost({ ...staged, ...modePayload }),
    45_000,
    baseUrl,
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
    return request<JobReceipt>('/upload', action, { method: 'POST', body }, uploadTimeout, BASE_URL);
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
          task = new UploadTask(uploadFile, `${preferredUploadBaseUrl()}/api/papers/upload`, {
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
  return uploadChunkedPaper(bytes.length, (start, end) => bytes.slice(start, end), safeName, mimeType, options);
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
  const sources: { file: Blob | File; size: number; fileName: string; mimeType?: string | null }[] = [];
  for (const [index, item] of files.entries()) {
    const safeName = normalizeUploadFileName(item.name, item.mimeType, `试卷_${index + 1}`);
    let file: Blob | File;
    let size: number;
    let fileName = safeName;
    let mimeType = item.mimeType;
    if (Platform.OS === 'web') {
      const readAction = '读取试卷文件';
      file = await withTimeout(readAction, 15_000, async (signal) => {
        try {
          const response = await fetch(item.uri, { signal });
          if (response.ok) return await response.blob();
        } catch (error) {
          throw toTransportError(readAction, error);
        }
        throw new Error(`读取文件 ${safeName} 失败，请重新选择`);
      });
      size = file.size;
      mimeType = item.mimeType || file.type;
      fileName = normalizeUploadFileName(safeName, mimeType);
    } else {
      try {
        file = new File(item.uri);
        size = file.size;
      } catch (error) {
        throw toTransportError('读取试卷文件', error);
      }
    }
    if (!size) throw new Error(`文件 ${safeName} 为空，请重新选择`);
    totalBytes += size;
    if (totalBytes > maxUploadSize) throw new Error('多文件总大小超过 62.5 MiB');
    sources.push({ file, size, fileName, mimeType });
  }

  const onChunkUploaded = trackUploadProgress(totalBytes, options?.onProgress);
  const descriptors: { uploadId: string; totalChunks: number; fileName: string; mimeType?: string }[] = [];
  let activeBaseUrl = preferredUploadBaseUrl();
  for (const { file, size, fileName, mimeType } of sources) {
    let readChunk: ReadUploadChunk;
    if ('uri' in file) {
      const bytes = await file.bytes().catch(error => {
        throw toTransportError('读取试卷文件', error);
      });
      if (bytes.length !== size) throw new Error(`文件 ${fileName} 已变更，请重新选择`);
      readChunk = (start, end) => bytes.slice(start, end);
    } else {
      readChunk = async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer());
    }
    const { baseUrl, ...descriptor } = await uploadChunksToStaging(
      size, readChunk, fileName, mimeType, options?.mode, onChunkUploaded, activeBaseUrl,
    );
    activeBaseUrl = baseUrl;
    descriptors.push(descriptor);
  }

  const compositeName = `${descriptors[0].fileName.replace(/\.[^.]+$/, '')} 等 ${files.length} 个文件`;
  const modePayload = options?.mode && options.mode !== 'transcribe'
    ? { mode: options.mode, mockConfig: options.mockConfig }
    : {};
  return request<JobReceipt>(
    '/upload/complete',
    '完成多文件上传',
    jsonPost({ files: descriptors, fileName: compositeName, ...modePayload }),
    45_000,
    activeBaseUrl,
  );
}

export function uploadPaperText(text: string, options?: UploadOptions): Promise<JobReceipt> {
  const modePayload = options?.mode && options.mode !== 'transcribe'
    ? { mode: options.mode, mockConfig: options.mockConfig }
    : {};
  let textBaseUrl = preferredUploadBaseUrl();
  let init = jsonPost({ text, ...modePayload });
  const send = () => request<JobReceipt>('/upload', '上传试卷文本', init, 60_000, textBaseUrl)
    .catch((error: unknown) => {
      if (textBaseUrl !== BASE_URL && error instanceof TransportError) textBaseUrl = BASE_URL;
      throw error;
    });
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
  return request<PaperDetail>(path, action, undefined, 8_000)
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
