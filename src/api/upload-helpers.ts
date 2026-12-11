export class TransportError extends Error {}

export class ApiHttpError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(message: string, status: number, retryable = false, nonJsonProxyError = false) {
    super(message);
    this.status = status;
    this.retryable = status === 400 ? nonJsonProxyError : retryable;
  }
}

const mimeExtensions = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/heic', '.heic'],
  ['image/heif', '.heif'],
  ['image/bmp', '.bmp'],
  ['image/gif', '.gif'],
  ['application/pdf', '.pdf'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['text/html', '.html'],
  ['application/xhtml+xml', '.html'],
  ['text/markdown', '.md'],
  ['text/plain', '.txt'],
]);

export function extensionForMimeType(mimeType?: string | null): string | undefined {
  return mimeExtensions.get(mimeType?.split(';', 1)[0].trim().toLowerCase() ?? '');
}

const recognizedExtensions = new Set([
  '.pdf', '.docx', '.txt', '.md', '.html', '.htm',
  '.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.bmp', '.gif',
]);

export function normalizeUploadFileName(
  rawName: string | null | undefined,
  mimeType?: string | null,
  fallbackBase?: string,
): string {
  const name = rawName?.split(/[?#]/, 1)[0].trim() || fallbackBase || '试卷文档';
  const extension = name.match(/\.[^./\\]+$/)?.[0].toLowerCase();
  if (extension && recognizedExtensions.has(extension)) return name;
  const inferred = extensionForMimeType(mimeType);
  return inferred ? name.replace(/\.bin$/i, '') + inferred : name;
}

export function isRetryableApiError(error: unknown): boolean {
  if (error instanceof TransportError) return true;
  if (!(error instanceof ApiHttpError)) return false;
  if ([401, 402, 403, 404, 413].includes(error.status)) return false;
  return error.retryable || [408, 429, 500, 502, 503, 504].includes(error.status);
}

export async function retryTransient<T>(
  operation: () => Promise<T>,
  {
    maxRetries = 2,
    baseDelayMs = 500,
    sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms)),
  }: { maxRetries?: number; baseDelayMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxRetries || !isRetryableApiError(error)) throw error;
      await sleep(baseDelayMs * 2 ** attempt);
    }
  }
}
