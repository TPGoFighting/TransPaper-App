const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { enrichPaperFromHtml } = require('../src/components/exam/paper-enricher.ts');

const translatedQuestion = {
  id: 1,
  type: 'single-choice',
  section: 'Physics',
  question: 'Which force opposes motion?',
  questionZh: '哪种力阻碍运动？',
  options: [{ key: 'A', text: 'Friction', textZh: '摩擦力' }],
  correctAnswer: 'A',
  explanation: 'Friction opposes relative motion.',
  points: 2,
  passageId: 'motion',
};
const translatedPassage = {
  id: 'motion', content: 'A block slides on a table.', contentZh: '一个物块在桌面上滑动。',
};
const serverPaper = {
  id: 'physics', title: 'Physics', questions: [translatedQuestion], passages: { motion: translatedPassage },
};
const serverFormat = enrichPaperFromHtml(serverPaper);
assert.equal(serverFormat.isBilingual, true);
assert.equal(serverFormat.questions[0].qEn, 'Which force opposes motion?');
assert.equal(serverFormat.questions[0].qZh, '哪种力阻碍运动？');
assert.deepEqual(serverFormat.questions[0].options, [{ key: 'A', text: 'Friction', textEn: 'Friction', textZh: '摩擦力' }]);
assert.deepEqual(serverFormat.passages.motion, translatedPassage);

const { questionZh, options, ...originalQuestion } = translatedQuestion;
const originalPaper = { ...serverPaper, questions: [originalQuestion], passages: { motion: translatedPassage.content } };
for (const translation of [{ questionZh }, { options }, { qEn: 'A legacy stem', qZh: '旧题干' }]) {
  assert.equal(enrichPaperFromHtml({ ...originalPaper, questions: [{ ...originalQuestion, ...translation }] }).isBilingual, true);
}
assert.equal(enrichPaperFromHtml({ ...originalPaper, passages: serverPaper.passages }).isBilingual, true);
const embedded = enrichPaperFromHtml({ ...serverPaper, questions: [originalQuestion] },
  '<script id="tpaper-data">' + JSON.stringify({
    questions: [{ id: 1, questionZh, options, qEn: 'An explicit English stem' }],
    passages: { motion: { ...translatedPassage, contentZh: undefined } },
  }) + '</script>');
assert.equal(embedded.questions[0].qEn, 'An explicit English stem');
assert.equal(embedded.questions[0].qZh, questionZh);
assert.equal(embedded.questions[0].options[0].textEn, 'Friction');
assert.deepEqual(embedded.passages.motion, translatedPassage);

if (process.argv.includes('--enricher-only')) {
  console.log('Passed API and embedded bilingual paper enrichment regressions.');
  process.exit(0);
}

const { renderMathMarkup, hasMathSyntax, hasRichSyntax, isLikelyCodeBlock } = require('../src/components/exam/math-html.ts');

assert.match(renderMathMarkup('$$x^2$$', 'rich'), /katex-display/);
assert.match(renderMathMarkup('**Bold `$x$`** and *italic*', 'rich'), /<strong>Bold <code>\$x\$<\/code><\/strong> and <em>italic<\/em>/);
assert.doesNotMatch(renderMathMarkup('$3 | Latte | $4 and $words = $new;', 'rich'), /class="katex/);
assert.match(renderMathMarkup('Let $x$ and $x+1$ be values.', 'rich'), /class="katex/);
assert.doesNotMatch(renderMathMarkup('```php\n$words = $new;\n```', 'rich'), /class="katex/);
assert.match(renderMathMarkup('| A | B |\n| --- | --- |\n| 1 | 2 |', 'rich'), /<table/);
assert.match(renderMathMarkup('【关键设计要点（10分）】\n[Step-by-Step Analysis] Review', 'rich'), /tp-section-badge.*tp-section-badge/s);
assert.ok(hasRichSyntax('`code`'));
assert.ok(!hasMathSyntax('`$x^2$`'));
assert.ok(isLikelyCodeBlock('<?php echo $words;'));
assert.ok(!isLikelyCodeBlock('Select the correct option.'));

const { sanitizeVisualHtml } = require('../src/components/exam/visual-html.ts');

function load(id) {
  const fixture = JSON.parse(readFileSync(join(process.argv[2] ?? '/tmp', 'paper_' + id + '.json'), 'utf8'));
  const paper = enrichPaperFromHtml(fixture.paper, fixture.html);
  return { paper, question: (id) => paper.questions.find((question) => question.id === id) };
}

const web = load('njupt-web-2024-2025-1-b');
assert.ok(web.paper.isBilingual && web.paper.titleEn);
for (let id = 22; id <= 31; id++) {
  const question = web.question(id);
  assert.ok(question.qEn && question.qZh, 'missing translations for Q' + id);
  const reference = [question.correctAnswer].flat().join('、');
  assert.doesNotMatch(renderMathMarkup(reference, 'rich'), /katex-error/);
  assert.doesNotMatch(renderMathMarkup(question.explanation, 'rich'), /katex-error/);
}
for (const id of [22, 23, 26, 30, 31]) {
  assert.match(web.question(id).stemVisualHtml.join(''), /<svg/);
  assert.doesNotMatch(web.question(id).question, /\[Figure \d/);
}
for (const id of [24, 29]) assert.match(web.question(id).stemVisualHtml.join(''), /<table/);
assert.match(sanitizeVisualHtml(web.question(24).stemVisualHtml.join('')), /<table class="sql-table">/);
assert.match(web.question(23).code.body, /\(1\).*action/);
assert.match(web.question(28).code.body, /\$words/);
assert.doesNotMatch(renderMathMarkup(web.question(28).explanation, 'rich'), /class="katex/);
assert.ok(isLikelyCodeBlock(web.question(30).correctAnswer));
assert.ok(isLikelyCodeBlock(web.question(31).correctAnswer));

const math = load('math-ch4-1-indefinite-integral-p31');
for (const id of [1, 2]) assert.match(sanitizeVisualHtml(math.question(id).answerVisualHtml.join('')), /<svg viewBox=.*<path /s);
assert.match(renderMathMarkup(math.question(2).correctAnswer, 'rich'), /katex-display/);

const quiz = load('njupt-web-bilingual-quiz');
assert.ok(quiz.paper.isBilingual);
assert.match(quiz.question(2).qEn, /In JavaScript.*```js/s);
assert.match(quiz.question(2).qZh, /在 JavaScript.*```js/s);
assert.match(quiz.question(4).qZh, /__________/);

const sample = { ...math.paper, questions: [{ ...math.question(1), answerVisualHtml: undefined }] };
const html = '<script id="tpaper-data" type="application/json">{"questions":[{"id":"1","figure":"axis"}]}</script>' +
  '<script>const FIGURES = { "axis": { caption: "It\\x27s {a} < b", svg: `<svg viewBox="0 0 20 20"><text>{x}</text></svg>` } };' +
  'const render = `<div class="answer-pre">${answer}</div><div class="expl-body">${figPart}</div>`;</script>';
const custom = enrichPaperFromHtml(sample, html);
assert.match(custom.questions[0].answerVisualHtml.join(''), /It&#39;s \{a\} &lt; b/);
assert.equal(custom.questions[0].stemVisualHtml, undefined);

const unsafe = '<svg onload="doSomething()"><path d="M0 0" stroke="url(#axis)" /><foreignObject><iframe src="https://example.test"></iframe></foreignObject></svg>';
assert.equal(sanitizeVisualHtml(unsafe), '<svg><path d="M0 0" stroke="url(#axis)"/></svg>');

const inlineOption = enrichPaperFromHtml({
  ...quiz.paper, isBilingual: false,
  questions: [{ ...quiz.question(1), qEn: undefined, qZh: undefined, options: [
    { key: 'A', text: 'Moved Permanently / 永久移动' },
    { key: 'B', text: 'Temporary Redirect\n临时重定向' },
  ] }],
});
assert.deepEqual(inlineOption.questions[0].options.map(({ textEn, textZh }) => [textEn, textZh]),
  [['Moved Permanently', '永久移动'], ['Temporary Redirect', '临时重定向']]);

const passage = { id: 'reading', title: 'Field Notes', content: 'The tide rose.\n\nAn otter  rested.\n\nIt left before dusk.' };
const highlights = [
  { quote: 'The tide rose.', note: 'Opening detail' },
  { quote: 'OTTER rested.', color: 'cyan', note: 'Main evidence', tag: 'Q21 依据' },
  { quote: 'rested. It left', note: 'Across paragraphs' },
  { quote: 'A fox appeared.', note: 'Keep this note visible' },
];
const reading = enrichPaperFromHtml({ ...sample, passages: { api: 'API passage' } },
  '<script id="tpaper-data" type="application/json">' + JSON.stringify({
    passages: { reading: passage }, questions: [{ id: '1', passageId: 'reading', passageHighlights: highlights }],
  }) + '</script>');
assert.deepEqual(reading.passages, { api: 'API passage', reading: passage });
assert.equal(reading.questions[0].passageId, 'reading');
assert.deepEqual(reading.questions[0].passageHighlights, highlights);

const { matchPassageHighlights } = require('../src/components/exam/passage-highlights.ts');
const excerpts = matchPassageHighlights(passage.content, highlights);
assert.deepEqual(excerpts.map(({ text, marks, notes }) => ({
  text, quotes: marks.map(({ start, end }) => text.slice(start, end)), notes: notes.map(({ note }) => note),
})), [
  { text: 'The tide rose.', quotes: ['The tide rose.'], notes: ['Opening detail'] },
  { text: 'An otter  rested.', quotes: ['otter  rested.', 'rested.'], notes: ['Main evidence'] },
  { text: 'It left before dusk.', quotes: ['It left'], notes: ['Across paragraphs'] },
  { text: 'A fox appeared.', quotes: ['A fox appeared.'], notes: ['Keep this note visible'] },
]);

console.log('Passed Web B Q22–Q31, Math Q1–Q2, bilingual quiz, server translations, scanner and reading passage regressions.');
