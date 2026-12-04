const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const { beforeEach, test } = require('node:test');

const data = new Map();
const writes = [];
const storage = {
  getItem: async (key) => data.get(key) ?? null,
  multiGet: async (keys) => keys.map((key) => [key, data.get(key) ?? null]),
  setItem: async (key, value) => {
    writes.push(key);
    data.set(key, value);
  },
};

const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@react-native-async-storage/async-storage') {
      return { url: 'test:async-storage', shortCircuit: true };
    }
    if (specifier === 'react-native') {
      return { url: 'test:react-native', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'test:async-storage') {
      return { format: 'module', source: 'export default globalThis.__examTestStorage;', shortCircuit: true };
    }
    if (url === 'test:react-native') {
      return { format: 'module', source: 'export const Platform = { OS: "android" };', shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
globalThis.__examTestStorage = storage;
const { loadExamState, loadPaperProgressSummary, saveExamState } = require('../src/storage/exam-store.ts');
delete globalThis.__examTestStorage;
hook.deregister();

const paperId = 'example';
const progressKey = '@tpaper/progress/' + paperId;
const legacySessionKey = '@tpaper/native-session/' + paperId;
const attempt = { startedAt: 1000, answers: { 2: 'B,A' }, lastQuestionId: 2 };

beforeEach(() => {
  data.clear();
  writes.length = 0;
});

test('restores previous app versions and supplies missing progress fields', async () => {
  data.set(progressKey, JSON.stringify({ answers: { 1: 'A' }, lastPracticeQuestionId: 1 }));
  data.set(legacySessionKey, JSON.stringify({ exam: attempt }));
  assert.deepEqual(await loadExamState(paperId), {
    progress: {
      answers: { 1: 'A' }, lastPracticeQuestionId: 1, pendingMultipleChoices: undefined,
      drafts: {}, starred: [], wrongIds: [], history: [],
    },
    session: { exam: attempt },
  });
});

test('commits a result, wrong questions and history together and restores the result ahead of legacy data', async () => {
  data.set(legacySessionKey, JSON.stringify({ exam: attempt }));
  const { progress } = await loadExamState(paperId);
  const state = {
    progress: {
      ...progress, answers: { 1: 'A' }, wrongIds: [3],
      history: [{ score: 2, total: 5, durationSec: 3, date: '2026-12-04' }],
    },
    session: { exam: { ...attempt, result: { score: 2, total: 5, grades: {} } } },
  };
  await saveExamState(paperId, state);
  assert.deepEqual(writes, [progressKey]);
  assert.deepEqual(await loadExamState(paperId), state);
  assert.deepEqual(await loadPaperProgressSummary([paperId]), { example: { answered: 1, wrong: 1 } });
});

test('ignores malformed legacy sessions and does not revive stale legacy data', async () => {
  data.set(legacySessionKey, '{');
  const state = await loadExamState(paperId);
  assert.deepEqual(state.session, {});
  data.set(legacySessionKey, JSON.stringify({ exam: attempt }));
  await saveExamState(paperId, state);
  assert.deepEqual(await loadExamState(paperId), state);
});

test('preserves the last readable Android record when a combined snapshot cannot fit', async () => {
  const state = await loadExamState(paperId);
  await saveExamState(paperId, state);
  const tooLarge = {
    ...state, progress: { ...state.progress, drafts: { 1: '答'.repeat(700_000) } },
  };
  await assert.rejects(() => saveExamState(paperId, tooLarge), /存储上限/);
  assert.deepEqual(writes, [progressKey]);
  assert.deepEqual(await loadExamState(paperId), state);
});

test('counts confirmed multi-select points alongside single choice and skips unconfirmed keys', () => {
  const { getPracticeChoiceScore, isCorrectChoice } = require('../src/components/exam/choice-answers.ts');
  const questions = [
    { id: 1, type: 'single-choice', correctAnswer: 'A', points: 2 },
    { id: 2, type: 'multiple-choice', correctAnswer: ['A', 'B'], points: 3 },
    { id: 3, type: 'multiple-choice', correctAnswer: ['A', 'C'], points: 4 },
    { id: 4, type: 'single-choice', correctAnswer: 'A', points: 5, answerUnconfirmed: true },
    { id: 5, type: 'fill-blank', correctAnswer: '42', points: 6 },
  ];
  assert.deepEqual(getPracticeChoiceScore(questions, { 1: 'A', 2: ' b, A ', 3: 'A', 4: 'A', 5: '42' }), {
    score: 5, max: 9,
  });
  assert.equal(isCorrectChoice(questions[1], 'A,A'), false);
  assert.equal(isCorrectChoice(questions[3], 'A'), false);
});
