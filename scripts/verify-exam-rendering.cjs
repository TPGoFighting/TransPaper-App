const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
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

const { enrichPaperFromHtml } = require('../src/components/exam/paper-enricher.ts');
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

console.log('Passed Web B Q22–Q31, Math Q1–Q2, bilingual quiz and scanner regressions.');
