const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const path = require('node:path');
const { test } = require('node:test');

const {
  ApiHttpError,
  TransportError,
  extensionForMimeType,
  isRetryableApiError,
  normalizeUploadFileName,
  retryTransient,
} = require('../src/api/upload-helpers.ts');

class UploadTask {
  constructor(_file, url, options) {
    this.url = url;
    this.signal = options.signal;
  }
  async uploadAsync() { assert.fail('Missing native upload fixture'); }
  release() {}
}

const paperFile = { uri: 'file:///paper.pdf', name: 'paper.pdf', mimeType: 'application/pdf' };
const aboveLimitPaper = { ...paperFile, uri: 'file:///above-limit.pdf', name: 'above-limit.pdf' };
const largePaper = { ...paperFile, uri: 'file:///large.pdf', name: 'large.pdf' };
const smallPaper = { ...paperFile, uri: 'file:///small.pdf', name: 'small.pdf' };
const secondPaper = { ...paperFile, uri: 'file:///second.pdf', name: 'second.pdf' };
const baseUrl = 'https://transpaper.space';
const uploadBaseUrl = 'https://up.transpaper.space:8443';
const chunkSize = 128 * 1024;
const largeBytes = Uint8Array.from({ length: 8 * chunkSize + 1 }, (_, index) =>
  (index + (index >> 17)) % 251);
const fileBytes = new Map([
  [paperFile.uri, new Uint8Array(1024 * 1024).fill(255)],
  [aboveLimitPaper.uri, new Uint8Array(1024 * 1024 + 1)],
  [largePaper.uri, largeBytes],
  [smallPaper.uri, new Uint8Array(32 * 1024)],
  [secondPaper.uri, new Uint8Array(224 * 1024)],
]);

const uploadModules = {
  'expo-file-system': `
    const fileBytes = globalThis.__testUploadFileBytes;
    export class File {
      constructor(uri) { this.uri = uri; }
      name = 'paper.pdf';
      get size() { return fileBytes.get(this.uri).length; }
      async bytes() { return fileBytes.get(this.uri); }
    }
    export const UploadTask = globalThis.__testUploadTask;
    export const Paths = {};
    export const UploadType = { MULTIPART: 1 };
  `,
  'react-native': "export const Platform = globalThis.__testUploadPlatform;",
  '@react-native-async-storage/async-storage': 'export default {};',
  '@/lib/auth-client': 'export const authClient = {}; export const hasExpoAuthDeps = false;',
};
const uploadHook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(uploadModules, specifier)) return { url: `upload-test:${specifier}`, shortCircuit: true };
    if (specifier.startsWith('@/')) {
      const resolved = nextResolve(path.resolve(__dirname, '../src', `${specifier.slice(2)}.ts`), context);
      return { ...resolved, format: 'module-typescript' };
    }
    return nextResolve(specifier === './upload-helpers' ? './upload-helpers.ts' : specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('upload-test:')) {
      return { format: 'module', source: uploadModules[url.slice('upload-test:'.length)], shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const platform = { get OS() { return 'android'; } };
globalThis.__testUploadTask = UploadTask;
globalThis.__testUploadFileBytes = fileBytes;
globalThis.__testUploadPlatform = platform;
const { uploadPaperFile, uploadPaperFiles, uploadPaperText } = require('../src/api/tpaper.ts');
delete globalThis.__testUploadTask;
delete globalThis.__testUploadFileBytes;
delete globalThis.__testUploadPlatform;
uploadHook.deregister();

function assertBinaryChunk(url, init, { uploadId, chunkIndex, totalChunks, mode }, expectedBytes) {
  assert.equal(url.pathname, '/api/papers/upload/chunk');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    uploadId, chunkIndex: String(chunkIndex), totalChunks: String(totalChunks),
    ...(mode ? { mode } : {}),
  });
  assert.equal(url.searchParams.size, mode ? 4 : 3);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.get('Content-Type'), 'application/octet-stream');
  assert.ok(init.body instanceof Uint8Array);
  assert.equal(init.body.byteOffset, 0);
  assert.equal(init.body.buffer.byteLength, expectedBytes.byteLength);
  assert.deepEqual(init.body, expectedBytes);
}

test('infers supported file extensions from MIME types', () => {
  for (const [mimeType, extension] of [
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
  ]) {
    assert.equal(extensionForMimeType(mimeType), extension);
  }
  assert.equal(extensionForMimeType(' Text/Plain; charset=utf-8 '), '.txt');
  assert.equal(extensionForMimeType('application/octet-stream'), undefined);
});

test('normalizes picker IDs, generic extensions, and URI suffixes', () => {
  assert.equal(normalizeUploadFileName('1000000034', 'image/jpeg'), '1000000034.jpg');
  assert.equal(normalizeUploadFileName('paper.bin', 'application/pdf'), 'paper.pdf');
  assert.equal(normalizeUploadFileName(' 数学试卷.PDF ', 'text/plain'), '数学试卷.PDF');
  assert.equal(normalizeUploadFileName('paper.pdf?download=1#page=2'), 'paper.pdf');
  assert.equal(normalizeUploadFileName('paper#page=2', 'application/pdf'), 'paper.pdf');
  assert.equal(normalizeUploadFileName(' ?download=1', 'text/plain', '试卷_2'), '试卷_2.txt');
  assert.equal(normalizeUploadFileName(null, 'text/html'), '试卷文档.html');
  assert.equal(normalizeUploadFileName('paper.xyz', 'application/pdf'), 'paper.xyz.pdf');
  assert.equal(normalizeUploadFileName('2026.05.模拟卷', 'application/pdf'), '2026.05.模拟卷.pdf');
  assert.equal(normalizeUploadFileName('paper.xyz', 'application/octet-stream'), 'paper.xyz');
});

test('classifies transport errors, transient HTTP statuses, and server retry hints', () => {
  assert.equal(isRetryableApiError(new TransportError('offline')), true);
  for (const status of [408, 429, 500, 502, 503, 504]) {
    assert.equal(isRetryableApiError(new ApiHttpError('try again', status, false)), true);
  }
  assert.equal(isRetryableApiError(new ApiHttpError('try again', 200, true)), true);
  assert.equal(isRetryableApiError(new ApiHttpError('proxy dropped the response', 400, false, true)), true);
  assert.equal(isRetryableApiError(new ApiHttpError('invalid file', 400, true)), false);
  for (const status of [401, 402, 403, 404, 413]) {
    assert.equal(isRetryableApiError(new ApiHttpError('request rejected', status, true, true)), false);
  }
  assert.equal(isRetryableApiError(new Error('validation failed')), false);
});

test('Android and iOS use the direct native UploadTask at 1 MiB', async (t) => {
  for (const os of ['android', 'ios']) {
    await t.test(os, async (t) => {
      t.mock.method(platform, 'OS', () => os, { getter: true });
      const upload = t.mock.method(UploadTask.prototype, 'uploadAsync', async function () {
        assert.equal(this.url, `${uploadBaseUrl}/api/papers/upload`);
        return { status: 200, body: JSON.stringify({ success: true, jobId: 'native-job' }) };
      });
      const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true }));
      assert.equal((await uploadPaperFile(paperFile)).jobId, 'native-job');
      assert.equal(upload.mock.callCount(), 1);
      assert.equal(fetch.mock.callCount(), 0);
    });
  }
});

test('web uploads a 1 MiB file on the main origin with cookie credentials', async (t) => {
  t.mock.method(platform, 'OS', () => 'web', { getter: true });
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === paperFile.uri) return new Response(fileBytes.get(url));
    assert.equal(url, `${baseUrl}/api/papers/upload`);
    assert.equal(init.credentials, 'include');
    assert.ok(init.body instanceof FormData);
    return Response.json({ success: true, jobId: 'web-job' });
  });
  assert.equal((await uploadPaperFile(paperFile)).jobId, 'web-job');
  assert.equal(fetch.mock.callCount(), 2);
});

test('native upload falls back to binary chunks on retryable failures', async (t) => {
  for (const [name, upload] of [
    ['empty HTTP 400', async () => ({ status: 400, body: '' })],
    ['HTML HTTP 400', async () => ({ status: 400, body: '<html>Bad Request</html>' })],
    ...[502, 503, 504].map((status) => [`HTTP ${status}`, async () => ({ status, body: '' })]),
    ['transport error', async () => { throw new Error('socket disconnected'); }],
    ['timeout', function () {
      this.signal.throwIfAborted();
      return new Promise((resolve, reject) => {
        this.signal.addEventListener('abort', () => reject(this.signal.reason), { once: true });
      });
    }],
  ]) {
    await t.test(name, async (t) => {
      const uploadAsync = t.mock.method(UploadTask.prototype, 'uploadAsync', upload);
      const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
        const result = url.endsWith('/upload/complete') ? { jobId: 'chunked-job' } : {};
        return Response.json({ success: true, ...result });
      });
      if (name === 'timeout') t.mock.timers.enable({ apis: ['setTimeout'] });
      const result = uploadPaperFile(paperFile);
      if (name === 'timeout') t.mock.timers.tick(180_000);
      assert.equal((await result).jobId, 'chunked-job');
      assert.equal(uploadAsync.mock.callCount(), 1);
      assert.equal(fetch.mock.callCount(), 9);
      const [completeUrl, complete] = fetch.mock.calls[8].arguments;
      assert.equal(completeUrl, `${uploadBaseUrl}/api/papers/upload/complete`);
      const { uploadId } = JSON.parse(complete.body);
      assert.ok(uploadId);
      for (const [chunkIndex, { arguments: [url, init] }] of fetch.mock.calls.slice(0, 8).entries()) {
        assert.equal(new URL(url).origin, uploadBaseUrl);
        assertBinaryChunk(new URL(url), init, { uploadId, chunkIndex, totalChunks: 8 },
          fileBytes.get(paperFile.uri).slice(chunkIndex * chunkSize, (chunkIndex + 1) * chunkSize));
      }
    });
  }
});

test('native upload returns structured HTTP 400 validation errors without falling back', async (t) => {
  t.mock.method(UploadTask.prototype, 'uploadAsync', async () => ({
    status: 400,
    body: JSON.stringify({ success: false, error: 'invalid file', retryable: true }),
  }));
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true }));
  await assert.rejects(uploadPaperFile(paperFile), { status: 400, message: /invalid file/ });
  assert.equal(fetch.mock.callCount(), 0);
});

test('staging stops on structured chunk 0 rejections from the direct origin', async (t) => {
  for (const status of [400, 401, 402, 403, 413]) {
    await t.test(`HTTP ${status}`, async (t) => {
      const uploadAsync = t.mock.method(UploadTask.prototype, 'uploadAsync');
      const fetch = t.mock.method(globalThis, 'fetch', async () =>
        Response.json({ success: false, error: 'request rejected', retryable: true }, { status }));
      await assert.rejects(uploadPaperFile(aboveLimitPaper), { status });
      assert.equal(uploadAsync.mock.callCount(), 0);
      assert.equal(fetch.mock.callCount(), 1);
      const url = new URL(fetch.mock.calls[0].arguments[0]);
      assert.equal(url.origin, uploadBaseUrl);
      assert.equal(url.searchParams.get('chunkIndex'), '0');
    });
  }
});

test('blocked direct uploads retry chunk 0 immediately and finish on the main origin', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const uploadAsync = t.mock.method(UploadTask.prototype, 'uploadAsync');
  const fetch = t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input);
    if (url.origin === uploadBaseUrl) throw new TypeError('Network request failed');
    return Response.json({ success: true, jobId: 'fallback-job' });
  });
  const result = uploadPaperFile(aboveLimitPaper);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(uploadAsync.mock.callCount(), 0);
  const calls = fetch.mock.calls.map(({ arguments: [url] }) => new URL(url));
  assert.deepEqual(calls.map(url => url.origin), [uploadBaseUrl, ...Array(10).fill(baseUrl)]);
  assert.deepEqual(calls.slice(0, -1).map(url => url.searchParams.get('chunkIndex')),
    ['0', '0', '1', '2', '3', '4', '5', '6', '7', '8']);
  assert.equal(calls[0].search, calls[1].search);
  assert.equal(calls.at(-1).pathname, '/api/papers/upload/complete');
  assert.equal((await result).jobId, 'fallback-job');
});

test('staging switches immediately on non-JSON 400 and keeps the main origin retry budget', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const chunks = [];
  const progress = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    chunks.push(new URL(url));
    return new Response('<html>Bad Request</html>', { status: 400 });
  });
  const rejected = assert.rejects(uploadPaperFile({
    ...largePaper,
    options: { onProgress: (percent) => progress.push(percent) },
  }), { status: 400 });
  await new Promise(resolve => setImmediate(resolve));
  for (const [index, delay] of [300, 600, 1200].entries()) {
    t.mock.timers.tick(delay - 1);
    assert.equal(chunks.length, index + 2);
    t.mock.timers.tick(1);
    await new Promise(resolve => setImmediate(resolve));
  }
  await rejected;
  assert.deepEqual(chunks.map(url => url.origin), [uploadBaseUrl, ...Array(4).fill(baseUrl)]);
  assert.deepEqual(chunks.map(url => url.searchParams.get('chunkIndex')), Array(5).fill('0'));
  assert.deepEqual(progress, [0]);
});

test('staging sends exact binary chunks with six workers after chunk 0 and completes once', async (t) => {
  const uploadAsync = t.mock.method(UploadTask.prototype, 'uploadAsync');
  const chunks = [];
  const progress = [];
  let inFlight = 0;
  let peak = 0;
  let completions = 0;
  let staged;
  let startedBeforeChunkZeroFinished;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/upload/complete')) {
      completions++;
      staged = JSON.parse(init.body);
      return new Response('', { status: 503 });
    }
    chunks.push([url, init]);
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise(resolve => setImmediate(resolve));
    if (url.searchParams.get('chunkIndex') === '0') startedBeforeChunkZeroFinished = chunks.length;
    inFlight--;
    return Response.json({ success: true });
  });
  await assert.rejects(uploadPaperFile({
    ...largePaper,
    options: { mode: 'mock-paper', onProgress: (percent) => progress.push(percent) },
  }), { status: 503 });
  assert.equal(uploadAsync.mock.callCount(), 0);
  assert.equal(startedBeforeChunkZeroFinished, 1);
  assert.equal(chunks.length, 9);
  assert.ok(staged.uploadId);
  assert.equal(staged.totalChunks, 9);
  assert.equal(staged.mode, 'mock-paper');
  for (const [chunkIndex, [url, init]] of chunks.entries()) {
    assertBinaryChunk(url, init, { uploadId: staged.uploadId, chunkIndex, totalChunks: 9, mode: 'mock-paper' },
      largeBytes.slice(chunkIndex * chunkSize, (chunkIndex + 1) * chunkSize));
  }
  assert.deepEqual(progress, [0, 12, 24, 37, 49, 62, 74, 87, 99, 100]);
  assert.equal(peak, 6);
  assert.equal(completions, 1);
});

test('batch uploads use one active origin and weight progress by bytes', async (t) => {
  for (const [os, blocked, expectedOrigin] of [
    ['android', false, uploadBaseUrl],
    ['android', true, baseUrl],
    ['web', false, baseUrl],
  ]) {
    await t.test(blocked ? `${os} with 8443 blocked` : os, async (t) => {
      t.mock.method(platform, 'OS', () => os, { getter: true });
      const progress = [];
      const chunks = [];
      const origins = [];
      let files;
      t.mock.method(globalThis, 'fetch', async (input, init) => {
        if (fileBytes.has(input)) return new Response(fileBytes.get(input), {
          headers: { 'Content-Type': 'application/pdf' },
        });
        const url = new URL(input);
        origins.push(url.origin);
        if (blocked && url.origin === uploadBaseUrl) throw new TypeError('Network request failed');
        if (url.pathname.endsWith('/upload/complete')) {
          ({ files } = JSON.parse(init.body));
          return Response.json({ success: true, jobId: 'batch-job' });
        }
        chunks.push([url, init]);
        return Response.json({ success: true });
      });
      const receipt = await uploadPaperFiles([smallPaper, secondPaper], {
        mode: 'transcribe',
        onProgress: (percent) => progress.push(percent),
      });
      assert.equal(receipt.jobId, 'batch-job');
      assert.deepEqual(origins, [...(blocked ? [uploadBaseUrl] : []), ...Array(4).fill(expectedOrigin)]);
      assert.deepEqual(progress, [0, 12, 62, 100]);
      assert.equal(chunks.length, 3);
      assert.ok(files.every(file => !Object.hasOwn(file, 'baseUrl')));
      assert.notEqual(files[0].uploadId, files[1].uploadId);
      const [{ uploadId: firstId }, { uploadId: secondId }] = files;
      const expectedChunks = [
        [{ uploadId: firstId, chunkIndex: 0, totalChunks: 1 }, fileBytes.get(smallPaper.uri)],
        [{ uploadId: secondId, chunkIndex: 0, totalChunks: 2 }, fileBytes.get(secondPaper.uri).slice(0, chunkSize)],
        [{ uploadId: secondId, chunkIndex: 1, totalChunks: 2 }, fileBytes.get(secondPaper.uri).slice(chunkSize)],
      ];
      for (const [index, [url, init]] of chunks.entries()) {
        assertBinaryChunk(url, init, ...expectedChunks[index]);
      }
    });
  }
});

test('text retries switch origins only on native transport errors', async (t) => {
  for (const [os, failure, origins] of [
    ['android', 'transport', [uploadBaseUrl, baseUrl]],
    ['android', 'HTTP 503', [uploadBaseUrl, uploadBaseUrl]],
    ['web', 'transport', [baseUrl, baseUrl]],
  ]) {
    await t.test(`${os} ${failure}`, async (t) => {
      t.mock.method(platform, 'OS', () => os, { getter: true });
      t.mock.timers.enable({ apis: ['setTimeout'] });
      let attempts = 0;
      const fetch = t.mock.method(globalThis, 'fetch', async () => {
        if (attempts++ === 0) {
          if (failure === 'transport') throw new TypeError('Network request failed');
          return new Response('', { status: 503 });
        }
        return Response.json({ success: true, jobId: 'text-job' });
      });
      const result = uploadPaperText('Paper text');
      await new Promise(resolve => setImmediate(resolve));
      t.mock.timers.tick(500);
      assert.equal((await result).jobId, 'text-job');
      assert.deepEqual(fetch.mock.calls.map(({ arguments: [url] }) => url),
        origins.map(origin => `${origin}/api/papers/upload`));
    });
  }
});

test('retries transient failures with exponential backoff and returns the result', async () => {
  let attempts = 0;
  const delays = [];
  const result = await retryTransient(async () => {
    attempts += 1;
    if (attempts === 1) throw new TransportError('offline');
    if (attempts === 2) throw new ApiHttpError('try again', 503, false);
    return 'uploaded';
  }, { maxRetries: 2, baseDelayMs: 500, sleep: async (ms) => { delays.push(ms); } });
  assert.equal(result, 'uploaded');
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [500, 1000]);
});

test('stops retrying when the retry budget is exhausted', async () => {
  let attempts = 0;
  const failure = new ApiHttpError('try again', 502, false);
  await assert.rejects(retryTransient(async () => {
    attempts += 1;
    throw failure;
  }, { maxRetries: 1, sleep: async () => {} }), (error) => error === failure);
  assert.equal(attempts, 2);
});

test('stops immediately on 401 and 400 without backing off', async () => {
  for (const status of [401, 400]) {
    let attempts = 0;
    const failure = new ApiHttpError('request rejected', status, false);
    await assert.rejects(retryTransient(async () => {
      attempts += 1;
      throw failure;
    }, { sleep: async () => assert.fail('should not back off') }), (error) => error === failure);
    assert.equal(attempts, 1);
  }
});
