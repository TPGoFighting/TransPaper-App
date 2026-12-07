const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  REVIEW_REMINDER_DELAY_MS,
  buildExamReportSnapshot,
  computePredictionDelta,
  countDueReviewPapers,
  detectWeakTypeStreaks,
  extractTrapSnippet,
  resolveWrongQuestionProgress,
} = require('../src/lib/exam-report.ts');

const {
  canonicalToExamState,
  examStateToCanonical,
  mergeCanonicalProgress,
  sanitizeHistory,
} = require('../src/lib/progress-codec.ts');

test('computePredictionDelta classifies exact, overestimate, underestimate, and missing predictions', () => {
  assert.equal(computePredictionDelta(undefined, 80), null);
  assert.equal(computePredictionDelta(Number.NaN, 80), null);

  assert.deepEqual(computePredictionDelta(82, 82), {
    predicted: 82,
    actual: 82,
    delta: 0,
    status: 'exact',
    label: '精准命中',
  });

  assert.deepEqual(computePredictionDelta(82.02, 82), {
    predicted: 82,
    actual: 82,
    delta: 0,
    status: 'exact',
    label: '精准命中',
  });

  assert.deepEqual(computePredictionDelta(90, 78.5), {
    predicted: 90,
    actual: 78.5,
    delta: 11.5,
    status: 'over',
    label: '高估 11.5 分',
  });

  assert.deepEqual(computePredictionDelta(68, 84), {
    predicted: 68,
    actual: 84,
    delta: -16,
    status: 'under',
    label: '低估 16 分',
  });

  assert.deepEqual(computePredictionDelta(-5, 10), {
    predicted: 0,
    actual: 10,
    delta: -10,
    status: 'under',
    label: '低估 10 分',
  });
});

test('extractTrapSnippet prioritizes red annotations, then trap labels, and truncates long text', () => {
  assert.equal(extractTrapSnippet(undefined), undefined);
  assert.equal(extractTrapSnippet([]), undefined);
  assert.equal(
    extractTrapSnippet([
      { color: 'blue', label: '考点', text: '洛必达法则' },
      { color: 'orange', label: '易错提示', text: '先检查是否为未定式' },
      { color: 'red', label: '注意', text: '分母极限必须为零或无穷' },
    ]),
    '分母极限必须为零或无穷',
  );
  assert.equal(
    extractTrapSnippet([
      { color: 'blue', label: '考点', text: '常规知识点' },
      { color: 'orange', label: '常见陷阱', text: '别漏掉负号' },
    ]),
    '别漏掉负号',
  );
  const longText = '错'.repeat(90);
  const truncated = extractTrapSnippet([{ color: 'red', text: longText }]);
  assert.equal(truncated.length, 73);
  assert.equal(truncated.endsWith('…'), true);
});

test('buildExamReportSnapshot sorts high-risk questions, extracts traps, and separates lucky guesses', () => {
  const snapshot = buildExamReportSnapshot({
    durationSec: 1245.6,
    predictedScore: 30,
    questions: [
      {
        id: 1,
        type: 'single-choice',
        section: '一、单选',
        points: 4,
        earned: 4,
        guessed: true,
        question: '下列哪个极限存在？',
      },
      {
        id: 2,
        type: 'single-choice',
        section: '一、单选',
        points: 4,
        earned: 0,
        guessed: true,
        question: '关于连续性的判断',
        annotations: [
          { color: 'blue', label: '考点', text: '左右极限相等' },
          { color: 'red', label: '陷阱', text: '忽略间断点定义' },
        ],
      },
      {
        id: 3,
        type: 'long-answer',
        section: '二、解答',
        points: 15,
        earned: 5,
        guessed: false,
        question: '证明中值定理推论并求极值',
        annotations: [{ color: 'orange', label: '易错点', text: '端点不可导未单独讨论' }],
      },
      {
        id: 4,
        type: 'fill-blank',
        section: '三、填空',
        points: 6,
        earned: 2,
        guessed: false,
        question: '计算定积分',
      },
      {
        id: 5,
        type: 'single-choice',
        points: 0,
        earned: 0,
        guessed: true,
        question: '零分示例题',
      },
      {
        id: 6,
        type: 'multiple-choice',
        points: 6,
        earned: 6,
        guessed: true,
        question: '多选蒙对题',
      },
    ],
  });

  assert.equal(snapshot.score, 17);
  assert.equal(snapshot.total, 35);
  assert.equal(snapshot.durationSec, 1246);
  assert.equal(snapshot.guessedWrongCount, 1);
  assert.deepEqual(snapshot.predictionDelta, {
    predicted: 30,
    actual: 17,
    delta: 13,
    status: 'over',
    label: '高估 13 分',
  });

  // High-risk wrong sorted by lost desc (10, then 4 tie -> id 2 before id 4)
  assert.deepEqual(
    snapshot.wrongQuestions.map((item) => ({ id: item.id, lost: item.lost, guessed: item.guessed, trap: item.trap })),
    [
      { id: 3, lost: 10, guessed: false, trap: '端点不可导未单独讨论' },
      { id: 2, lost: 4, guessed: true, trap: '忽略间断点定义' },
      { id: 4, lost: 4, guessed: false, trap: undefined },
    ],
  );

  // Lucky guesses exclude zero-point questions and sort by points desc
  assert.deepEqual(
    snapshot.luckyGuesses.map((item) => ({ id: item.id, points: item.points })),
    [
      { id: 6, points: 6 },
      { id: 1, points: 4 },
    ],
  );

  // Breakdown sorted by lost desc (long-answer -10, then single-choice -4 before fill-blank -4 by type order)
  assert.deepEqual(
    snapshot.typeBreakdown.map((item) => ({ type: item.type, lost: item.lost })),
    [
      { type: 'long-answer', lost: 10 },
      { type: 'single-choice', lost: 4 },
      { type: 'fill-blank', lost: 4 },
      { type: 'multiple-choice', lost: 0 },
    ],
  );
});

test('detectWeakTypeStreaks requires 3 consecutive < 60% runs in chronological order and resets on >= 60%', () => {
  const triggered = detectWeakTypeStreaks([
    // Intentionally out of chronological order
    { date: '2026-12-03T10:00:00Z', typeStats: { 'long-answer': { earned: 4, total: 10, count: 1 } } },
    { date: '2026-12-01T10:00:00Z', typeStats: { 'long-answer': { earned: 5, total: 10, count: 1 } } },
    { date: '2026-12-02T10:00:00Z', typeStats: { 'long-answer': { earned: 4.5, total: 10, count: 1 } } },
    // Broken by exact 60% threshold on Dec 2 -> only 1 consecutive after
    { date: '2026-12-01T10:00:00Z', typeStats: { 'fill-blank': { earned: 2, total: 10, count: 2 } } },
    { date: '2026-12-02T10:00:00Z', typeStats: { 'fill-blank': { earned: 6, total: 10, count: 2 } } },
    { date: '2026-12-03T10:00:00Z', typeStats: { 'fill-blank': { earned: 3, total: 10, count: 2 } } },
  ]);

  assert.equal(triggered.length, 1);
  assert.equal(triggered[0].type, 'long-answer');
  assert.equal(triggered[0].label, '解答题');
  assert.equal(triggered[0].streak, 3);
  assert.ok(Math.abs(triggered[0].avgRate - 0.45) < 1e-6);
  assert.ok(Math.abs(triggered[0].latestRate - 0.4) < 1e-6);

  // Two consecutive misses after a recovery should not alert
  const broken = detectWeakTypeStreaks([
    { date: '2026-12-01T00:00:00Z', typeStats: { 'single-choice': { earned: 2, total: 10, count: 5 } } },
    { date: '2026-12-02T00:00:00Z', typeStats: { 'single-choice': { earned: 2, total: 10, count: 5 } } },
    { date: '2026-12-03T00:00:00Z', typeStats: { 'single-choice': { earned: 8, total: 10, count: 5 } } },
    { date: '2026-12-04T00:00:00Z', typeStats: { 'single-choice': { earned: 4, total: 10, count: 5 } } },
    { date: '2026-12-05T00:00:00Z', typeStats: { 'single-choice': { earned: 5, total: 10, count: 5 } } },
  ]);
  assert.deepEqual(broken, []);
});

test('resolveWrongQuestionProgress clears mistakes into resolvedWrongIds and moves re-misses back', () => {
  // Answering a question that was never wrong stays clean
  assert.deepEqual(resolveWrongQuestionProgress([2, 5], undefined, 1, true), {
    wrongIds: [2, 5],
  });

  // Answering a wrong question right moves it into resolvedWrongIds
  const cleared = resolveWrongQuestionProgress([5, 2], undefined, 2, true);
  assert.deepEqual(cleared, {
    wrongIds: [5],
    resolvedWrongIds: [2],
  });

  // Re-missing a previously resolved question moves it back and omits empty resolvedWrongIds
  const remissed = resolveWrongQuestionProgress(cleared.wrongIds, cleared.resolvedWrongIds, 2, false);
  assert.deepEqual(remissed, {
    wrongIds: [2, 5],
  });
});

test('countDueReviewPapers counts only papers with active mistakes at or past reviewDueAt', () => {
  const now = 1_700_000_000_000;
  assert.equal(REVIEW_REMINDER_DELAY_MS, 3 * 24 * 60 * 60 * 1000);
  assert.equal(
    countDueReviewPapers(
      [
        { wrongCount: 3, reviewDueAt: now - 1000 },
        { wrongCount: 1, reviewDueAt: now },
        { wrongCount: 0, reviewDueAt: now - 5000 },
        { wrongCount: 4, reviewDueAt: now + 60_000 },
        { wrongCount: 2 },
      ],
      now,
    ),
    2,
  );
});

test('progress-codec preserves predictedScore immutably, attaches aiDiagnosis late, and resolves stale wrongIds', () => {
  const baseDate = '2026-12-05T12:00:00.000Z';
  const diagnosis = {
    summary: '解答题边界条件遗漏导致失分。',
    actions: ['重做第 3 题', '整理边界清单', '3 天后复刷'],
    traps: ['第 3 题：忽略端点'],
    generatedAt: '2026-12-05T12:05:00.000Z',
  };

  // sanitizeHistory keeps existing predictedScore immutable while allowing aiDiagnosis to attach later
  const mergedHistory = sanitizeHistory([
    {
      score: 76,
      total: 100,
      durationSec: 1800,
      date: baseDate,
      mode: 'exam',
      predictedScore: 88,
      wrongIds: [3, 7],
      guessedIds: [1, 3],
      typeStats: { 'long-answer': { earned: 12, total: 30, count: 2 } },
    },
    {
      score: 76,
      total: 100,
      durationSec: 1800,
      date: baseDate,
      predictedScore: 76, // tampered prediction should NOT override original 88
      aiDiagnosis: diagnosis,
    },
  ]);

  assert.equal(mergedHistory.length, 1);
  assert.equal(mergedHistory[0].predictedScore, 88);
  assert.deepEqual(mergedHistory[0].aiDiagnosis, diagnosis);
  assert.deepEqual(mergedHistory[0].wrongIds, [3, 7]);
  assert.deepEqual(mergedHistory[0].guessedIds, [1, 3]);

  // mergeCanonicalProgress: newer resolvedWrongIds clears stale wrongIds from older snapshot
  const older = examStateToCanonical(
    {
      progress: {
        answers: { 3: 'A', 7: 'B' },
        drafts: {},
        starred: [3],
        wrongIds: [3, 7],
        guessedIds: [3],
        reviewDueAt: 1_700_000_000_000,
        history: [{ score: 76, total: 100, durationSec: 1800, date: baseDate, predictedScore: 88 }],
      },
      session: {},
    },
    { updatedAt: 1000 },
  );

  const newer = examStateToCanonical(
    {
      progress: {
        answers: { 3: 'C', 7: 'B' },
        drafts: {},
        starred: [],
        wrongIds: [7],
        resolvedWrongIds: [3],
        guessedIds: [3],
        reviewDueAt: 1_700_100_000_000,
        history: [{ score: 76, total: 100, durationSec: 1800, date: baseDate, predictedScore: 99, aiDiagnosis: diagnosis }],
      },
      session: {},
    },
    { updatedAt: 2000 },
  );

  const merged = mergeCanonicalProgress(older, newer);
  assert.deepEqual(merged.wrongIds, [7]);
  assert.deepEqual(merged.resolvedWrongIds, [3]);
  assert.equal(merged.reviewDueAt, 1_700_100_000_000);
  assert.equal(merged.history[0].predictedScore, 88);
  assert.deepEqual(merged.history[0].aiDiagnosis, diagnosis);

  // Round-trip drops reviewDueAt once wrongIds are empty
  const clearedCanonical = examStateToCanonical({
    progress: {
      answers: { 3: 'C', 7: 'D' },
      drafts: {},
      starred: [],
      wrongIds: [],
      resolvedWrongIds: [3, 7],
      reviewDueAt: 1_700_100_000_000,
      history: [],
    },
    session: {},
  });
  assert.equal(clearedCanonical.reviewDueAt, undefined);
  const restored = canonicalToExamState(clearedCanonical);
  assert.deepEqual(restored.state.progress.resolvedWrongIds, [3, 7]);
  assert.equal(restored.state.progress.reviewDueAt, undefined);
});
