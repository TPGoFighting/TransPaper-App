const assert = require('node:assert/strict');
const { readdirSync, readFileSync, statSync } = require('node:fs');
const { registerHooks } = require('node:module');
const path = require('node:path');
const { beforeEach, test } = require('node:test');

const { forAll, forAllAsync } = require('./pbt.cjs');

const ROOT = path.resolve(__dirname, '..');
const SRC_ROOT = path.join(ROOT, 'src');

// Mock React Native / AsyncStorage and resolve `@/` aliases to real `src/` modules.
const mockData = new Map();
const mockOps = [];
const mockStorage = {
  getItem: async (key) => mockData.get(key) ?? null,
  multiGet: async (keys) => keys.map((key) => [key, mockData.get(key) ?? null]),
  setItem: async (key, value) => {
    mockOps.push({ op: 'setItem', key });
    mockData.set(key, value);
  },
  removeItem: async (key) => {
    mockOps.push({ op: 'removeItem', key });
    mockData.delete(key);
  },
  multiSet: async (entries) => {
    for (const [key, value] of entries) {
      mockOps.push({ op: 'setItem', key });
      mockData.set(key, value);
    }
  },
  multiRemove: async (keys) => {
    for (const key of keys) {
      mockOps.push({ op: 'removeItem', key });
      mockData.delete(key);
    }
  },
  getAllKeys: async () => [...mockData.keys()],
};

const mockPlatform = { OS: 'android' };

const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@react-native-async-storage/async-storage') {
      return { url: 'test:async-storage', shortCircuit: true };
    }
    if (specifier === 'react-native') {
      return { url: 'test:react-native', shortCircuit: true };
    }
    if (specifier.startsWith('@/')) {
      const candidate = path.join(SRC_ROOT, specifier.slice(2));
      return nextResolve(candidate, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'test:async-storage') {
      return { format: 'module', source: 'export default globalThis.__pbtExamStorage;', shortCircuit: true };
    }
    if (url === 'test:react-native') {
      return { format: 'module', source: 'export const Platform = globalThis.__pbtPlatform;', shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

globalThis.__pbtExamStorage = mockStorage;
globalThis.__pbtPlatform = mockPlatform;

const examStore = require('../src/storage/exam-store.ts');
const choiceAnswers = require('../src/components/exam/choice-answers.ts');
const mathHtml = require('../src/components/exam/math-html.ts');
const paperEnricher = require('../src/components/exam/paper-enricher.ts');
const paperView = require('../src/lib/paper-view.ts');

delete globalThis.__pbtExamStorage;
delete globalThis.__pbtPlatform;
hook.deregister();

beforeEach(() => {
  mockData.clear();
  mockOps.length = 0;
  mockPlatform.OS = 'android';
});

function utf8ByteLength(text) {
  return Buffer.byteLength(text, 'utf8');
}

// 1. Exam Storage Atomicity, Corrupted JSON Resilience, Android 2MB CursorWindow Guard, Resume Index & LRU Bounds
test('Property 1: exam storage is atomic, resists corrupted legacy JSON, enforces Android size cap, and bounds LRU/recent lists', async () => {
  await forAllAsync('exam-store-atomicity-and-guards', { runs: 120 }, (rng) => {
    const paperId = `pbt-${rng.asciiWord(3, 8)}-${rng.int(1, 999)}`;
    const qIds = rng.array((i) => i + 1, 1, 8);
    const answers = {};
    const drafts = {};
    for (const id of qIds) {
      if (rng.bool(0.5)) answers[id] = rng.pick(['A', 'B,C', '  ', '42', '\\frac{1}{2}']);
      if (rng.bool(0.3)) drafts[id] = rng.cjkText(1, 8);
    }
    const lastQuestionId = rng.bool(0.7) ? rng.pick([...qIds, 999]) : undefined;
    const examAnswers = { [qIds[0]]: rng.pick(['A', 'B']) };
    const state = {
      progress: {
        answers,
        lastPracticeQuestionId: lastQuestionId,
        pendingMultipleChoices: rng.bool() ? { [qIds[0]]: 'A' } : undefined,
        drafts,
        starred: qIds.filter(() => rng.bool(0.3)),
        wrongIds: qIds.filter(() => rng.bool(0.35)),
        history: rng.array(
          (idx) => ({ score: rng.int(0, 10), total: 10, durationSec: rng.int(1, 300), date: `2026-12-0${(idx % 5) + 1}` }),
          0,
          3,
        ),
      },
      session: {
        exam: {
          answers: examAnswers,
          startedAt: 1700000000000,
          ...(lastQuestionId !== undefined ? { lastQuestionId } : {}),
          result: { score: rng.int(0, 10), total: 10, grades: {} },
        },
      },
    };
    const corruptLegacy = rng.pick(['{', '{"exam":', 'not-json', '[1,']);
    const useEmojiOverflow = rng.bool();
    const oversizedText = useEmojiOverflow ? '\u{1F600}'.repeat(530_000) : '答'.repeat(700_000);
    return { paperId, qIds, answers, lastQuestionId, state, corruptLegacy, oversizedText };
  }, async ({ paperId, qIds, answers, lastQuestionId, state, corruptLegacy, oversizedText }) => {
    mockData.clear();
    mockOps.length = 0;
    mockPlatform.OS = 'android';

    const progressKey = '@tpaper/progress/' + paperId;
    const legacyKey = '@tpaper/native-session/' + paperId;

    // Corrupted progress & legacy JSON never throw
    mockData.set(progressKey, corruptLegacy);
    mockData.set(legacyKey, corruptLegacy);
    const recovered = await examStore.loadExamState(paperId);
    assert.deepEqual(recovered.progress.answers, {});
    assert.deepEqual(recovered.session, {});
    const corruptedSummary = await examStore.loadPaperProgressSummary([paperId]);
    assert.deepEqual(corruptedSummary[paperId], { answered: 0, wrong: 0 });

    // Stale legacy session is overridden by saved unified state in 1 atomic setItem
    mockData.set(legacyKey, JSON.stringify({ exam: { startedAt: 1, answers: { 99: 'Z' } } }));
    mockOps.length = 0;
    await examStore.saveExamState(paperId, state);
    assert.deepEqual(mockOps, [{ op: 'setItem', key: progressKey }]);
    const loaded = await examStore.loadExamState(paperId);
    assert.deepEqual(loaded, state);

    const expectedAnswered = Object.values(answers).filter((a) => typeof a === 'string' && a.trim()).length;
    const summary = await examStore.loadPaperProgressSummary([paperId], { includeExamDates: true });
    assert.equal(summary[paperId].answered, expectedAnswered);
    assert.equal(summary[paperId].wrong, state.progress.wrongIds.length);

    // Oversized payload on Android rejects BEFORE mutating storage
    const tooLarge = {
      ...state,
      progress: { ...state.progress, drafts: { 1: oversizedText } },
    };
    mockOps.length = 0;
    await assert.rejects(() => examStore.saveExamState(paperId, tooLarge), examStore.ExamStorageLimitError);
    assert.equal(mockOps.length, 0);
    assert.deepEqual(await examStore.loadExamState(paperId), state);

    // Resume index invariant
    const questions = qIds.map((id) => ({ id }));
    const idx = examStore.getResumeQuestionIndex(questions, lastQuestionId, answers);
    assert.ok(idx >= 0 && idx < questions.length);
    const savedPos = questions.findIndex(({ id }) => id === lastQuestionId);
    if (savedPos >= 0) {
      assert.equal(idx, savedPos);
    } else {
      const firstUnanswered = questions.findIndex(({ id }) => !answers[id]?.trim());
      assert.equal(idx, Math.max(0, firstUnanswered));
    }

    assert.ok(utf8ByteLength(progressKey + oversizedText) > 2 * 1024 * 1024 - 8 * 1024);
  });

  // Recent papers (cap 20) & Offline cache LRU (cap 10)
  await forAllAsync('exam-store-lru-bounds', { runs: 25 }, (rng) => {
    const recentSeq = rng.array((i) => `recent-${rng.int(1, 25)}`, 22, 28);
    const cacheSeq = rng.array((i) => `cache-${rng.int(1, 14)}`, 12, 16);
    return { recentSeq, cacheSeq };
  }, async ({ recentSeq, cacheSeq }) => {
    mockData.clear();
    const mkSummary = (id) => ({
      id,
      title: 'Paper ' + id,
      subject: 'Math',
      grade: 'Uni',
      durationMinutes: 60,
      totalPoints: 100,
      questionCount: 5,
    });
    for (const id of recentSeq) {
      await examStore.recordRecentPaper(mkSummary(id));
    }
    const recent = await examStore.loadRecentPapers();
    assert.ok(recent.length <= 20);
    assert.equal(new Set(recent.map((p) => p.id)).size, recent.length);
    assert.equal(recent[0].id, recentSeq[recentSeq.length - 1]);

    for (const slug of cacheSeq) {
      await examStore.cachePaper(slug, { ...mkSummary(slug), questions: [] });
    }
    const cacheIndex = JSON.parse(mockData.get('@tpaper/paper-cache-index'));
    assert.ok(cacheIndex.length <= 10);
    assert.equal(cacheIndex[0], cacheSeq[cacheSeq.length - 1]);
    const cacheKeys = [...mockData.keys()].filter((k) => k.startsWith('@tpaper/paper-cache/'));
    assert.equal(cacheKeys.length, cacheIndex.length);
    for (const slug of cacheIndex) {
      assert.ok(mockData.has('@tpaper/paper-cache/' + slug));
    }
  });
});

// 2. Choice Answer Normalization & Multi-Select Confirmed vs Unconfirmed Scoring
test('Property 2: choice-answers handles permutations/case/spaces, rejects duplicates/subsets/supersets, and excludes unconfirmed/non-choice', () => {
  const KEYS = ['A', 'B', 'C', 'D', 'E'];
  forAll('choice-answers-scoring', { runs: 200 }, (rng) => {
    const questions = rng.array((idx) => {
      const id = idx + 1;
      const kind = rng.pick(['single-choice', 'multiple-choice', 'fill-blank', 'long-answer']);
      const answerUnconfirmed = rng.bool(0.25);
      const points = rng.int(1, 10);
      if (kind === 'single-choice') {
        return { id, type: kind, correctAnswer: rng.pick(KEYS), points, answerUnconfirmed };
      }
      if (kind === 'multiple-choice') {
        const expected = rng.subset(KEYS, 2, 4);
        return { id, type: kind, correctAnswer: expected, points, answerUnconfirmed };
      }
      return { id, type: kind, correctAnswer: '42', points, answerUnconfirmed };
    }, 1, 10);

    const answers = {};
    for (const q of questions) {
      if (q.type === 'single-choice') {
        const key = q.correctAnswer;
        answers[q.id] = rng.bool(0.6) ? ` ${rng.bool() ? key.toLowerCase() : key} ` : KEYS.find((k) => k !== key);
      } else if (q.type === 'multiple-choice') {
        const expected = q.correctAnswer;
        const mode = rng.pick(['perm', 'dup', 'subset', 'superset', 'empty']);
        if (mode === 'perm') {
          answers[q.id] = rng.shuffle(expected).map((k) => (rng.bool() ? k.toLowerCase() : k)).join(rng.pick([',', ' , ', ', ']));
        } else if (mode === 'dup') {
          answers[q.id] = [expected[0], expected[0]].join(',');
        } else if (mode === 'subset') {
          answers[q.id] = expected[0];
        } else if (mode === 'superset') {
          const extra = KEYS.find((k) => !expected.includes(k));
          answers[q.id] = [...expected, extra].join(',');
        } else {
          answers[q.id] = '   ';
        }
      } else {
        answers[q.id] = '42';
      }
    }
    return { questions, answers };
  }, ({ questions, answers }) => {
    const { score, max } = choiceAnswers.getPracticeChoiceScore(questions, answers);
    const expectedMax = questions
      .filter((q) => choiceAnswers.isChoiceAnswer(q) && !q.answerUnconfirmed)
      .reduce((sum, q) => sum + q.points, 0);
    assert.equal(max, expectedMax);
    assert.ok(score >= 0 && score <= max);

    for (const q of questions) {
      if (q.answerUnconfirmed) {
        const ans = Array.isArray(q.correctAnswer) ? q.correctAnswer.join(',') : q.correctAnswer;
        assert.equal(choiceAnswers.isCorrectChoice(q, ans), false);
      }
      if (q.type === 'multiple-choice' && !q.answerUnconfirmed) {
        const exp = q.correctAnswer;
        assert.equal(choiceAnswers.isCorrectChoice(q, exp.slice().reverse().map((k) => k.toLowerCase()).join(' , ')), true);
        assert.equal(choiceAnswers.isCorrectChoice(q, `${exp[0]},${exp[0]}`), false);
        assert.equal(choiceAnswers.isCorrectChoice(q, exp[0]), false);
      }
    }

    // Monotonicity: fixing one wrong confirmed choice answer adds exactly q.points
    const wrongConfirmed = questions.find(
      (q) => choiceAnswers.isChoiceAnswer(q) && !q.answerUnconfirmed && !choiceAnswers.isCorrectChoice(q, answers[q.id] ?? ''),
    );
    if (wrongConfirmed) {
      const fixed = {
        ...answers,
        [wrongConfirmed.id]: Array.isArray(wrongConfirmed.correctAnswer)
          ? wrongConfirmed.correctAnswer.join(',')
          : wrongConfirmed.correctAnswer,
      };
      const updated = choiceAnswers.getPracticeChoiceScore(questions, fixed);
      assert.equal(updated.max, max);
      assert.equal(updated.score, score + wrongConfirmed.points);
    }
  });
});

// 3. Math/LaTeX vs PHP/Currency/CJK Heuristics, Native Inline Partitioning & Lossless Syntax Highlighting
test('Property 3: math-html isolates PHP & currency from KaTeX, preserves code/HTML escaping, partitions inline AST, and highlights losslessly', () => {
  const PHP_VARS = ['$count', '$user_name', '$_POST["id"]', '$_GET[\'id\']', '$_SESSION["id"]', '$words = $new;', '$obj->method()'];
  const PRICES = ['$12.50', '$50,000', '$100 USD', 'Price is $5 and $10.', 'Range $5 - $10.'];
  const VALID_TEX = ['$x_0$', '$dx = 2t \\, dt$', '$\\frac{a}{b}$', '$2 x + 1$', '$C_1 = 4$'];

  forAll('math-php-currency-isolation', { runs: 200 }, (rng) => {
    const php = rng.pick(PHP_VARS);
    const price = rng.pick(PRICES);
    const plain = `${rng.cjkText(2, 6)} ${price} 和 ${php} ${rng.cjkText(2, 5)}`;
    const formulas = rng.array(() => rng.pick(VALID_TEX), 1, 3);
    const mixed = formulas.map((f) => `${rng.cjkText(2, 4)} ${f} ${price}`).join('，');
    return { plain, mixed, expectedFormulas: formulas.length };
  }, ({ plain, mixed, expectedFormulas }) => {
    assert.equal(mathHtml.hasMathSyntax(plain), false, plain);
    assert.equal([...mathHtml.renderMathMarkup(plain, 'rich').matchAll(/class="katex"/g)].length, 0);

    assert.equal(mathHtml.hasMathSyntax(mixed), true, mixed);
    const katexMatches = [...mathHtml.renderMathMarkup(mixed, 'rich').matchAll(/class="katex"/g)];
    assert.equal(katexMatches.length, expectedFormulas);
  });

  forAll('math-code-and-inline-ast', { runs: 200 }, (rng) => {
    const rawProse = `if (x < 1) alert("<script>");`;
    const inlineSample = '**' + rng.asciiWord(2, 6) + ' `' + `$${rng.asciiWord(1, 3)}*2$` + '`** and *' + rng.asciiWord(2, 6) + '*';
    const richOnlySample = rng.pick([
      '`code` and $x^2$',
      '```js\nconst a = 1;\n```',
      '<pre>code</pre>',
      '| A | B |\n| --- | --- |',
    ]);
    const langs = ['js', 'ts', 'python', 'html', 'css', 'sql', 'json', 'c', 'php', undefined];
    const codeSnippet = rng.pick([
      'function add(a, b) { /* c */ return a + b; } // end',
      'SELECT * FROM users WHERE id = 1 -- note',
      '<div class="a">hi<!-- c --></div>',
      '{"k": 123, "s": "v"}',
      '#include <stdio.h>\nint main() { return 0; }',
      '<?php $x = "$10"; echo $x; ?>',
      'body { color: #1E3A5F; font-size: 14px; }',
      'def solve(n): # py\n  return """ok"""',
    ]);
    return { rawProse, inlineSample, richOnlySample, lang: rng.pick(langs), codeSnippet };
  }, ({ rawProse, inlineSample, richOnlySample, lang, codeSnippet }) => {
    // Code blocks hide $...$ from KaTeX and HTML-escape scripts
    const codeWithMath = '`' + `$x_0$ <script>pwn()</script>` + '`';
    const fencedWithMath = '\n```js\nconst y = "$a+b$";\n```\n';
    const rich = mathHtml.renderMathMarkup(codeWithMath + ' ' + rawProse + fencedWithMath, 'rich');
    assert.equal([...rich.matchAll(/class="katex"/g)].length, 0);
    assert.equal(rich.includes('<script>'), false);

    // Native inline partitioning
    assert.equal(mathHtml.parseNativeInline(richOnlySample), null);
    const ast = mathHtml.parseNativeInline(inlineSample);
    assert.ok(Array.isArray(ast) && ast.length > 0);
    const flatten = (nodes) => nodes.map((n) => ('children' in n ? flatten(n.children) : n.body)).join('');
    assert.ok(flatten(ast).includes('*2$'), 'Inline code content with $ and * must remain literal');

    // Lossless code highlighting across all languages
    const tokens = mathHtml.highlightCode(codeSnippet, lang);
    assert.equal(tokens.map((t) => t.text).join(''), codeSnippet);
  });
});

// 4. HTML Paper Enricher Resilience & Bilingual Option Splitting
test('Property 4: enrichPaperFromHtml resists malformed embedded JSON, splits bilingual options, and escapes figure captions', () => {
  forAll('enricher-resilience-and-bilingual', { runs: 120 }, (rng) => {
    const qCount = rng.int(1, 5);
    const sep = rng.pick([' / ', '\n']);
    const optPair = { en: 'Binary Search ' + rng.asciiWord(3, 6), zh: '二分查找' + rng.cjkText(1, 3) };
    const questions = Array.from({ length: qCount }, (_, i) => ({
      id: i + 1,
      section: 'S',
      type: 'single-choice',
      question: `Question ${i + 1}`,
      options: [{ key: 'A', text: `${optPair.en}${sep}${optPair.zh}` }, { key: 'B', text: 'Only EN' }],
      correctAnswer: 'A',
      points: 2,
      explanation: 'Exp',
    }));
    const paper = {
      id: 'enr-' + rng.asciiWord(3, 6),
      title: 'Test Paper',
      subject: 'CS',
      grade: 'Uni',
      isBilingual: true,
      durationMinutes: 60,
      totalPoints: qCount * 2,
      description: '',
      questions,
    };
    const badJsonHtml = `<script id="tpaper-data" type="application/json">{broken json: ${rng.asciiWord(2, 6)}</script>`;
    const maliciousCaption = `Cap <img src=x> & "q" 's'`;
    const figHtml = `<script>const FIGURES = { "f1": { "svg": "<svg viewBox=\\"0 0 10 10\\"></svg>", "caption": ${JSON.stringify(maliciousCaption)} } };</script>`;
    return { paper, badJsonHtml, figHtml, optPair };
  }, ({ paper, badJsonHtml, figHtml, optPair }) => {
    const res1 = paperEnricher.enrichPaperFromHtml(paper, badJsonHtml);
    assert.equal(res1.questions.length, paper.questions.length);
    assert.deepEqual(res1.questions.map((q) => q.id), paper.questions.map((q) => q.id));
    assert.equal(res1.questions[0].options[0].textEn, optPair.en);
    assert.equal(res1.questions[0].options[0].textZh, optPair.zh);
    assert.equal(paperEnricher.hasPaperTranslations(res1), true);

    const paperWithFig = {
      ...paper,
      questions: [{ ...paper.questions[0], stemFigure: 'f1' }, ...paper.questions.slice(1)],
    };
    const res2 = paperEnricher.enrichPaperFromHtml(paperWithFig, figHtml);
    const visualHtml = res2.questions[0].stemVisualHtml?.[0];
    assert.ok(typeof visualHtml === 'string');
    assert.equal(visualHtml.includes('<img src=x>'), false);
    assert.ok(visualHtml.includes('&lt;img src=x&gt;'));
  });
});

// 5. Hero Title Splitting, Hanging Indent & Continuing-State Invariants
test('Property 5: computeHeroMetrics never loses characters, guards hanging indent strictly on 《, and clamps continuing metrics', () => {
  const KEYWORDS = ['期中', '期末', '综合', '模拟', '强化', '真题'];
  forAll('hero-metrics-properties', { runs: 200 }, (rng) => {
    const style = rng.pick(['book', 'paren', 'keyword', 'plain']);
    let rawTitle;
    if (style === 'book') {
      rawTitle = `  《${rng.cjkText(2, 6)}》 ${rng.cjkText(2, 8)}  `;
    } else if (style === 'paren') {
      rawTitle = `${rng.cjkText(3, 6)}${rng.pick(['（', '('])}${rng.cjkText(2, 4)}${rng.pick(['）', ')'])} ${rng.cjkText(2, 6)}`;
    } else if (style === 'keyword') {
      rawTitle = `${rng.cjkText(5, 8)}${rng.pick(KEYWORDS)}${rng.cjkText(2, 5)}`;
    } else {
      rawTitle = `  ${rng.bool() ? rng.cjkText(3, 14) : rng.asciiWord(4, 15)}  `;
    }
    const questionCount = rng.pick([undefined, -5, 0, rng.int(1, 120)]);
    const answered = rng.pick([undefined, -3, 0, rng.int(1, 150)]);
    return { rawTitle, questionCount, answered };
  }, ({ rawTitle, questionCount, answered }) => {
    const m = paperView.computeHeroMetrics(
      { id: 'hero-1', title: rawTitle, questionCount },
      answered === undefined ? undefined : { answered, wrong: 0 },
    );
    const norm = (s) => s.replace(/\s+/g, '');
    assert.equal(norm(m.line1 + (m.line2 ?? '')), norm(rawTitle));
    if (m.line2 !== undefined) assert.ok(m.line2.trim().length > 0);
    assert.equal(m.hangingIndent, m.line1.startsWith('《') ? -5 : 0);
    assert.ok(m.total >= 0);
    assert.ok(m.answered >= 0 && m.answered <= m.total);
    assert.ok(m.percent >= 0 && m.percent <= 100);
    assert.equal(m.isContinuing, m.answered > 0);
  });
});

// 6. Library Filtering, wrongOnly, activeFilterCount & Sort Invariants
test('Property 6: filterAndSortLibraryPapers never mutates input, enforces filter soundness/sorts, and counts active filters accurately', () => {
  const SUBJECTS = ['微积分', '大学物理', '操作系统', 'Web 技术'];
  const SOURCES = ['all', 'generated', 'mock', 'sample'];
  const SORTS = ['default', 'progress', 'questions'];
  forAll('library-filtering-and-sorting', { runs: 200 }, (rng) => {
    const count = rng.int(0, 20);
    const papers = Array.from({ length: count }, (_, idx) => {
      const isSample = rng.bool();
      const isNjupt = rng.bool(0.3);
      return {
        id: (isNjupt ? 'njupt-' : 'p-') + (idx + 1),
        title: `${rng.pick(SUBJECTS)} ${rng.cjkText(2, 4)} ${idx + 1}`,
        subject: rng.pick(SUBJECTS),
        grade: rng.pick(['大一', '大二', '通用']),
        school: isNjupt ? undefined : rng.pick([undefined, '清华大学', '北京大学']),
        isSample,
        generationKind: isSample ? undefined : rng.pick(['transcribed', 'mock-material', 'mock-paper']),
        questionCount: rng.int(0, 80),
        viewedAt: `2026-12-0${rng.int(1, 5)}T10:00:00Z`,
        durationMinutes: 60,
        totalPoints: 100,
      };
    });
    const progressMap = {};
    for (const p of papers) {
      progressMap[p.id] = { answered: rng.bool(0.5) ? rng.int(1, 20) : 0, wrong: rng.bool(0.3) ? rng.int(1, 5) : 0 };
    }
    const recentOrder = rng.shuffle(papers.map((p) => p.id)).slice(0, rng.int(0, papers.length));
    const school = rng.pick([paperView.ALL_SCHOOLS, '南京邮电大学', '通用', '清华大学']);
    const subject = rng.pick([paperView.ALL_SUBJECTS, ...SUBJECTS]);
    const source = rng.pick(SOURCES);
    const sort = rng.pick(SORTS);
    const wrongOnly = rng.bool();
    const query = rng.pick(['', ' ', '物理', 'web', 'njupt', '大一']);
    return { papers, progressMap, recentOrder, school, subject, source, sort, wrongOnly, query };
  }, ({ papers, progressMap, recentOrder, school, subject, source, sort, wrongOnly, query }) => {
    const snapshot = papers.map((p) => p.id);
    const result = paperView.filterAndSortLibraryPapers({
      papers, progressMap, recentOrder, school, subject, source, sort, wrongOnly, query,
    });
    // Input never mutated
    assert.deepEqual(papers.map((p) => p.id), snapshot);

    const byId = new Map(papers.map((p) => [p.id, p]));
    assert.equal(new Set(result.map((p) => p.id)).size, result.length);
    for (const p of result) {
      assert.ok(byId.has(p.id));
      if (school !== paperView.ALL_SCHOOLS) assert.equal(paperView.getPaperSchool(p), school);
      if (subject !== paperView.ALL_SUBJECTS) assert.equal(p.subject?.trim(), subject);
      if (source === 'sample') assert.equal(Boolean(p.isSample), true);
      if (source === 'generated') assert.equal(Boolean(p.isSample), false);
      if (source === 'mock') assert.ok(p.generationKind === 'mock-material' || p.generationKind === 'mock-paper');
      if (wrongOnly) assert.ok((progressMap[p.id]?.wrong ?? 0) > 0);
      const kw = query.trim().toLowerCase();
      if (kw) {
        const hay = [p.title, p.subject, paperView.getPaperSchool(p), p.grade].filter(Boolean).join(' ').toLowerCase();
        assert.ok(hay.includes(kw));
      }
    }

    if (sort === 'questions') {
      for (let i = 1; i < result.length; i++) {
        assert.ok((result[i - 1].questionCount ?? 0) >= (result[i].questionCount ?? 0));
      }
    } else if (sort === 'progress') {
      let seenUnanswered = false;
      for (const p of result) {
        const hasProg = (progressMap[p.id]?.answered ?? 0) > 0;
        if (!hasProg) seenUnanswered = true;
        else assert.equal(seenUnanswered, false, 'Answered paper appeared after unanswered paper');
      }
    }

    const activeCount = paperView.countActiveLibraryFilters({ school, subject, sort, wrongOnly });
    assert.ok(activeCount >= 0 && activeCount <= 4);
    assert.equal(
      paperView.countActiveLibraryFilters({
        school: paperView.ALL_SCHOOLS,
        subject: paperView.ALL_SUBJECTS,
        sort: 'default',
        wrongOnly: false,
      }),
      0,
    );
  });
});

// 7. Cross-Platform UI & IA Structural Invariants
function collectTsxFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...collectTsxFiles(full));
    else if (full.endsWith('.tsx')) out.push(full);
  }
  return out;
}

test('Property 7: cross-platform UI and IA structural invariants hold across source tree', () => {
  const allTsx = collectTsxFiles(SRC_ROOT);
  const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

  // No <Image> style applies transform scale (which blanks on Android Fabric)
  for (const file of allTsx) {
    const src = readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    for (const match of src.matchAll(/<Image\b[^>]*>/g)) {
      assert.equal(/transform\s*:\s*\[[^\]]*scale/i.test(match[0]), false, `Disallowed Image transform scale in ${rel}`);
    }
    if (rel.startsWith('src/app/') || rel.startsWith('src/components/illustrations/') || rel.endsWith('MetallicPillButton.tsx')) {
      for (const match of src.matchAll(/<Svg\b[^>]*>/g)) {
        assert.equal(/accessible=\{false\}/.test(match[0]), false, `Disallowed <Svg accessible={false}> in ${rel}`);
      }
    }
  }

  // index.tsx invariants
  const home = read('src/app/(tabs)/index.tsx');
  assert.match(home, /Trans<Text[^>]*>Paper<\/Text>/);
  assert.equal(/router\.push\(\s*['"`]\/(?:me|settings|history|library)['"`]/.test(home), false, 'Home should not duplicate tab/account routes');
  assert.equal(/belowFold/.test(home), false, 'Home should not flatten belowFold catalog');
  assert.match(home, /edgeBottom:\s*\{[^}]*bottom:\s*-1/);
  assert.match(home, /deck:\s*\{[^}]*marginHorizontal:\s*24/);
  assert.equal(/orbZoom:[^\n]*transform/.test(home), false, 'orbZoom must use dimensions+margins instead of transform scale');

  // _layout.tsx alignment & scrim invariants
  const layout = read('src/app/(tabs)/_layout.tsx');
  assert.match(layout, /height:\s*76\s*\+\s*bottom/);
  assert.match(layout, /row:\s*\{[^}]*paddingHorizontal:\s*24/);

  // library.tsx invariants
  const library = read('src/app/(tabs)/library.tsx');
  assert.equal(/FadeInDown/.test(library), false, 'Library FlatList rows must not use FadeInDown wrapper');
  assert.equal(/accessibilityLabel="新建"/.test(library), false, 'Library header must not duplicate + action');

  // me.tsx invariants
  const me = read('src/app/(tabs)/me.tsx');
  assert.equal(/通知管理/.test(me), false, 'Me menu must not duplicate Settings notification entry');

  // auth-client.ts must not circularly import from @/api/tpaper
  const authClientSrc = read('src/lib/auth-client.ts');
  assert.equal(/@\/api\/tpaper/.test(authClientSrc), false, 'auth-client.ts must import BASE_URL from @/lib/config instead of @/api/tpaper');

  // ExamPortal.tsx invariants
  const portal = read('src/components/exam/ExamPortal.tsx');
  assert.match(portal, /chaptersSheetOpen/);
  assert.match(portal, /chapterLabel = `章节目录/);
  assert.match(portal, /title=\{chapterLabel\}/);
  assert.match(portal, /title="试卷操作"/);

  // settings.tsx invariants
  const settings = read('src/app/settings.tsx');
  for (const [h, m] of [[8, 0], [12, 0], [20, 0], [21, 30], [22, 0]]) {
    assert.ok(settings.includes(`hour: ${h}, minute: ${m}`), `Missing reminder time slot ${h}:${m} in settings.tsx`);
  }
  assert.match(settings, /permission === 'unavailable'/);
});
