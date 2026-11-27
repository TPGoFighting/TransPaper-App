import { File, Paths, UploadTask, UploadType } from 'expo-file-system';
import { Platform } from 'react-native';

import { enrichPaperFromHtml } from '@/components/exam/paper-enricher';

import { cachePaper, loadCachedPaper } from '@/storage/exam-store';

export const BASE_URL = 'https://tpaper.tpgofighting.top';

export interface QuestionOption {
  key: string;
  text: string;
  textEn?: string;
  textZh?: string;
}

export interface Question {
  id: number;
  type: 'single-choice' | 'multiple-choice' | 'fill-blank' | 'long-answer';
  section: string;
  question: string;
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
  explanation: string;
  points: number;
}

export interface SamplePaper {
  id: string;
  title: string;
  titleEn?: string;
  isBilingual?: boolean;
  subject: string;
  grade: string;
  durationMinutes: number;
  totalPoints: number;
  description: string;
  questions: Question[];
  school?: string;
  accessTier?: 'free' | 'member';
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

type JobReceipt = { jobId: string; fileName?: string; status?: JobStatus };
type PaperDetail = { paper: SamplePaper; html?: string; hasCustomHtml?: boolean };

class TransportError extends Error {}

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
  let result: (T & { success?: boolean; error?: string }) | null;
  try {
    result = JSON.parse(body);
  } catch {
    throw new Error(fallback);
  }

  if (!ok || result?.success !== true) {
    const detail = typeof result?.error === 'string' && result.error.trim();
    throw new Error(detail ? `${action}失败：${detail}` : fallback);
  }
  return result;
}

function request<T>(path: string, action: string, init?: RequestInit, timeoutMs = 15_000) {
  return withTimeout(action, timeoutMs, async (signal) => {
    let response: Response;
    let body: string;
    try {
      response = await fetch(`${BASE_URL}/api/papers${path}`, { ...init, signal });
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

export async function fetchPapers(): Promise<PaperSummary[]> {
  const { papers } = await request<{ papers: PaperSummary[] }>('', '加载试卷列表');
  return papers;
}

export async function uploadPaperFile({
  uri,
  name,
  mimeType,
}: {
  uri: string;
  name: string;
  mimeType?: string | null;
}): Promise<JobReceipt> {
  const action = '上传试卷文件';
  const uploadTimeout = 180_000;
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
    const body = new FormData();
    body.append('file', mimeType ? file.slice(0, file.size, mimeType) : file, name);
    body.append('fileName', name);
    return request<JobReceipt>('/upload', action, { method: 'POST', body }, uploadTimeout);
  }

  const { status, body } = await withTimeout(action, uploadTimeout, async (signal) => {
    let tempFile: File | undefined;
    let task: UploadTask | undefined;
    try {
      const sourceFile = new File(uri);
      if (!/^[\x20-\x7E]+$/.test(sourceFile.name)) {
        const extension = /\.[a-z0-9]{1,10}$/i;
        const ext = sourceFile.name.match(extension)?.[0] ?? name.match(extension)?.[0] ?? '.bin';
        tempFile = new File(Paths.cache, `upload-${Date.now()}${ext}`);
        await sourceFile.copy(tempFile);
      }

      const uploadFile = tempFile ?? sourceFile;
      task = new UploadTask(uploadFile, `${BASE_URL}/api/papers/upload`, {
        httpMethod: 'POST',
        uploadType: UploadType.MULTIPART,
        fieldName: 'file',
        mimeType: mimeType || 'application/octet-stream',
        parameters: { fileName: name },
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
}

export function uploadPaperText(text: string): Promise<JobReceipt> {
  const body = new FormData();
  body.append('text', text);
  return request<JobReceipt>('/upload', '上传试卷文本', { method: 'POST', body }, 60_000);
}

export function startSampleJob(paperId: string, fileName: string): Promise<JobReceipt> {
  return request<JobReceipt>('/generate', '启动样卷生成', jsonPost({ paperId, fileName }));
}

export async function fetchJobStatus(jobId: string): Promise<JobState> {
  const { job } = await request<{ job: JobState }>(`/status/${encodeURIComponent(jobId)}`, '查询生成进度', undefined, 25_000);
  return job;
}

export async function fetchPaperDetail(id: string): Promise<PaperDetail> {
  let result: PaperDetail;
  try {
    result = await request<PaperDetail>(`/${encodeURIComponent(id)}`, '加载试卷详情', undefined, 45_000);
  } catch (error) {
    if (error instanceof TransportError) {
      const paper = await loadCachedPaper(id).catch(() => null);
      if (paper) return { paper };
    }
    throw error;
  }
  const paper = enrichPaperFromHtml(result.paper, result.html);
  await cachePaper(id, paper).catch(() => {});
  return { paper };
}

export async function gradeSubjectiveAnswer(payload: SubjectiveGradePayload): Promise<SubjectiveGrade> {
  const { grade } = await request<{ grade: SubjectiveGrade }>('/grade', '批改主观题', jsonPost(payload), 60_000);
  return grade;
}
