const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  ApiHttpError,
  TransportError,
  extensionForMimeType,
  isRetryableApiError,
  normalizeUploadFileName,
  retryTransient,
} = require('../src/api/upload-helpers.ts');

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
  for (const status of [400, 401, 402, 403, 404, 413]) {
    assert.equal(isRetryableApiError(new ApiHttpError('request rejected', status, false)), false);
  }
  assert.equal(isRetryableApiError(new ApiHttpError('login required', 401, true)), false);
  assert.equal(isRetryableApiError(new Error('validation failed')), false);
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
