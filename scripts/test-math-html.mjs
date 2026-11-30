import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { hasMathSyntax, parseNativeInline, renderMathMarkup } = require('../src/components/exam/math-html.ts');

test('renders exam options as native code, with code contents kept literal', () => {
  assert.deepEqual(parseNativeInline('`subtype/type`'), [{ type: 'inline', body: 'subtype/type' }]);
  assert.deepEqual(parseNativeInline('**Use `$x*2$`** and *continue*'), [
    { type: 'bold', children: [{ type: 'text', body: 'Use ' }, { type: 'inline', body: '$x*2$' }] },
    { type: 'text', body: ' and ' },
    { type: 'italic', children: [{ type: 'text', body: 'continue' }] },
  ]);
});

test('keeps mathematical, fenced code and table options on the rich rendering path', () => {
  for (const input of ['`code` and $x^2$', '```js\nconst x = 1;\n```', 'Table:\r| A | B |']) {
    assert.equal(parseNativeInline(input), null);
  }
});

const katex = /class="katex"/g;
const rendersAsMath = [
  '$x_0$', '$y_1$', '$C_1$', '$dx$', '$dy$', '$dt$', '$dV$', '$dF$', '$dW$',
  '$a, b, c, d$',
  '$\\lim_{n\\to\\infty} \\sqrt[n]{a^n+b^n+c^n+d^n} = $',
  '$dx = \\cos\\theta d\\theta$',
  '$dx = 2t \\, dt$',
  '$dV = \\pi r^2 dx$',
  '$dV = 2\\pi x \\cdot f(x)\\,dx$',
  '$Cy = e^{-\\frac{3x^2}{2y^2}}$',
  '$C_1 = 4$',
  "$1 \\cdot y'(0) = 0$",
  '$2 x + 1$', '$2 x$', '$2 x * 3$',
  '$ 2 x + 1 $',
  '$ \\text{第 {一} 项} + \\mathrm{单位} $',
  '$ \\, x $',
  '$100$',
];

const staysText = [
  '$count$', '$user_name$',
  '$name = "a"; $age = 1;$',
  "$_POST['id']",
  "$_POST['id']$",
  '$_GET["id"]$', '$_SESSION["id"]$',
  '$echo 1$', '$print(1)$', '$array(1)$', '$mysqli_connect()$', '$obj->method()$',
  '$words = $new;',
  '`$name = "a"; $age = 1;$`',
  '```php\n$words = $new;\n```',
  'Price is $5 and $10.',
  'Prices are $100 USD, $50,000, and $12.50.',
  'Prices are $5 - $10.',
  '$12.50$', '$50,000$', '$100 USD$',
  '$ 均为正数，则 $',
  '$ 均为正数，则 x=2 $',
];

for (const input of rendersAsMath) {
  test('renders ' + input, () => {
    assert.ok(hasMathSyntax(input));
    const html = renderMathMarkup(input, 'rich');
    assert.equal([...html.matchAll(katex)].length, 1, html);
  });
}

for (const input of staysText) {
  test('leaves plain text ' + input, () => {
    assert.equal(hasMathSyntax(input), false);
    assert.equal([...renderMathMarkup(input, 'rich').matchAll(katex)].length, 0);
  });
}

test('keeps CJK prose and prices outside adjacent formulas', () => {
  const html = renderMathMarkup('价格为 $5 和 $10。随后 $x_0$ 均为正数，则 $ dx = 2t \\, dt $。', 'rich');
  assert.ok(html.startsWith('价格为 $5 和 $10。随后 <span class="katex">'));
  assert.match(html, /<\/span> 均为正数，则 <span class="katex">/);
  assert.equal([...html.matchAll(katex)].length, 2);
});
