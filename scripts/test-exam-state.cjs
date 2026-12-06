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

test('adaptive presentation grid and explanation section parser classify pedagogy cleanly', () => {
  const { shouldUseTwoColumnOptions, parseExplanationSections } = require('../src/components/exam/explanation-layout.ts');
  const shortChoice = {
    id: 1,
    type: 'single-choice',
    section: '一',
    question: '1+1=?',
    options: [
      { key: 'A', text: '$0$' },
      { key: 'B', text: '$1$' },
      { key: 'C', text: '$2$' },
      { key: 'D', text: '$4$' },
    ],
    correctAnswer: 'C',
    explanation: '',
    points: 2,
  };
  assert.equal(shouldUseTwoColumnOptions(shortChoice, false, 'zh'), true);
  assert.equal(shouldUseTwoColumnOptions({ ...shortChoice, presentation: { optionColumns: 1 } }, false, 'zh'), false);
  const longerOption = (length) => ({ ...shortChoice, options: [
    { key: 'A', text: '字'.repeat(length) }, { key: 'B', text: '正确' },
  ] });
  assert.equal(shouldUseTwoColumnOptions(longerOption(12), false, 'zh'), true);
  assert.equal(shouldUseTwoColumnOptions(longerOption(13), false, 'zh'), false);
  const forceColumns = { optionColumns: 2 };
  assert.equal(shouldUseTwoColumnOptions({ ...longerOption(16), presentation: forceColumns }, false, 'zh'), true);
  assert.equal(shouldUseTwoColumnOptions({ ...longerOption(17), presentation: forceColumns }, false, 'zh'), false);
  assert.equal(shouldUseTwoColumnOptions({
    ...shortChoice,
    options: [
      { key: 'A', text: 'This is a long English option', textZh: '这是一个比较长的双语选项说明文字' },
      { key: 'B', text: 'Another long option here', textZh: '另一个选项说明' },
    ],
  }, true, 'bi'), false);

  const sections = parseExplanationSections(
    '【考查知识点】导数定义\n\n【逐步推理】先化简增量比。\n\n【常见错误】忽略无穷小高阶项。\n\n【结论】选 C。',
  );
  assert.deepEqual(sections.map(({ title, tone }) => ({ title, tone })), [
    { title: '考查知识点', tone: 'blue' },
    { title: '逐步推理', tone: 'orange' },
    { title: '常见错误', tone: 'red' },
    { title: '结论', tone: 'green' },
  ]);
  assert.deepEqual(parseExplanationSections('```py\nprint(1)\n```'), [{ tone: 'neutral', body: '```py\nprint(1)\n```' }]);
});

test('typography scaling clamps, steps cleanly, and resolves cross-platform font presets', () => {
  const {
    clampFontScale, extractTailwindFontSize, isFontPreset, resolveAppFontFamily, scaleFontSize,
  } = require('../src/theme/typography.ts');
  assert.equal(clampFontScale(0.2), 0.85);
  assert.equal(clampFontScale(1.8), 1.25);
  assert.equal(clampFontScale(1.07), 1.05);
  assert.equal(clampFontScale(Number.NaN), 1);
  assert.equal(scaleFontSize(14, 1.1), 15.5);
  assert.equal(scaleFontSize(14, 0.85), 12);
  assert.equal(isFontPreset('serif'), true);
  assert.equal(isFontPreset('comic-sans'), false);
  assert.equal(resolveAppFontFamily('system', 'android'), undefined);
  assert.equal(resolveAppFontFamily('serif', 'ios'), 'Songti SC');
  assert.equal(resolveAppFontFamily('serif', 'android'), 'serif');
  assert.equal(resolveAppFontFamily('compact', 'android'), 'sans-serif-condensed');
  assert.equal(resolveAppFontFamily('mono', 'android'), 'monospace');
  assert.deepEqual(extractTailwindFontSize('text-sm font-medium'), { fontSize: 14, lineHeight: 20 });
  assert.deepEqual(extractTailwindFontSize('text-ink text-[15.5px] font-bold'), { fontSize: 15.5 });
});

test('generic language controls in a Chinese HTML template do not make the paper bilingual', () => {
  const { enrichPaperFromHtml } = require('../src/components/exam/paper-enricher.ts');
  const paper = { id: 'winui', title: '应用开发模拟试卷', questions: [] };
  const html = '<style>[data-lang="en"]{display:none}</style><body><script>function setLang() {}</script></body>';
  assert.equal(enrichPaperFromHtml(paper, html).isBilingual, false);
  assert.equal(enrichPaperFromHtml(paper, '<body data-lang="bi"></body>').isBilingual, true);
  assert.equal(enrichPaperFromHtml(paper, '<script id="tpaper-data" type="application/json">{"isBilingual":true}</script>').isBilingual, true);
});

test('reference answers keep program fragments in separate paragraphs', () => {
  const { formatReferenceAnswer } = require('../src/components/exam/explanation-layout.ts');
  const { splitRichCode } = require('../src/components/exam/math-html.ts');
  const snippets = ['Page1.xaml：<Button Content="打开详情页"/>', 'Page1.xaml.cs：private void OpenPage() { Frame.GoBack(); }'];
  const answer = formatReferenceAnswer({ type: 'long-answer', correctAnswer: snippets });
  assert.equal(answer, snippets.join('\n\n'));
  assert.deepEqual(splitRichCode(answer).filter(({ type }) => type === 'block').map(({ lang }) => lang), ['XAML', 'C#']);
  assert.equal(formatReferenceAnswer({ type: 'long-answer', correctAnswer: ['甲', '乙'] }), '甲、乙');
  assert.equal(formatReferenceAnswer({ type: 'long-answer', correctAnswer: ['甲\n乙', '丙'] }), '甲\n乙\n\n丙');
  assert.equal(formatReferenceAnswer({ type: 'multiple-choice', correctAnswer: ['A', 'C'] }), 'A、C');
});

test('code annotations merge nearby highlights and leave unrelated lines out of the excerpt', () => {
  const { matchPassageHighlights } = require('../src/components/exam/passage-highlights.ts');
  const content = Array.from({ length: 24 }, (_, i) => `    var value${i} = ${i};`).join('\n');
  const highlights = [
    { quote: 'value7', note: 'first', color: 'cyan' },
    { quote: 'value9', note: 'second', color: 'green' },
  ];
  const excerpts = matchPassageHighlights(content, highlights, 2);
  assert.equal(excerpts.length, 1);
  const [excerpt] = excerpts;
  assert.equal(excerpt.text, content.split('\n').slice(5, 12).join('\n'));
  assert.deepEqual(excerpt.marks.map(({ start, end }) => excerpt.text.slice(start, end)), ['value7', 'value9']);
  assert.deepEqual(excerpt.notes, highlights);
});

test('deduplicates redundant generic choice section badges while keeping distinct sections', () => {
  const { shouldShowSectionBadge } = require('../src/lib/paper-view.ts');
  assert.equal(shouldShowSectionBadge('一、选择题', 'single-choice', '单选题'), false);
  assert.equal(shouldShowSectionBadge('一、单选题', 'single-choice', '单选题'), false);
  assert.equal(shouldShowSectionBadge('二、多项选择题', 'multiple-choice', '多选题'), false);
  assert.equal(shouldShowSectionBadge('全卷试题', 'single-choice', '单选题'), false);
  assert.equal(shouldShowSectionBadge('二、程序阅读题', 'long-answer', '简答题'), true);
});

test('parses custom mock question counts within 1..50 and rejects invalid numbers', () => {
  const { parseCustomQuestionCount } = require('../src/lib/paper-view.ts');
  assert.equal(parseCustomQuestionCount(''), undefined);
  assert.equal(parseCustomQuestionCount('   '), undefined);
  assert.equal(parseCustomQuestionCount('15'), 15);
  assert.equal(parseCustomQuestionCount('50'), 50);
  assert.equal(parseCustomQuestionCount('0'), null);
  assert.equal(parseCustomQuestionCount('51'), null);
  assert.equal(parseCustomQuestionCount('12.5'), null);
  assert.equal(parseCustomQuestionCount('abc'), null);
});
