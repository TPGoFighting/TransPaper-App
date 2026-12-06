import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const {
  codeLanguage, hasMathSyntax, highlightCode, isLikelyCodeBlock, MATH_LAYOUT_CSS, parseNativeInline, renderMathMarkup, splitCodeIntoHighlightedLines, splitRichCode,
} = require('../src/components/exam/math-html.ts');

test('keeps generated WinUI identifiers and signatures in native inline code', () => {
  for (const [source, body] of [
    ['$TextBlock$', 'TextBlock'],
    ['$App.xaml$', 'App.xaml'],
    ['$#FF83DC17$', '#FF83DC17'],
    ['$async void$', 'async void'],
    [String.raw`$x:Name=\"HintText\"$`, 'x:Name="HintText"'],
    [String.raw`$HintText\_Tapped$`, 'HintText_Tapped'],
    [String.raw`$\mathrm{void\ OnBtnClick(object\ sender,\ RoutedEventArgs\ e)}$`, 'void OnBtnClick(object sender, RoutedEventArgs e)'],
    ['$sender is Button b$', 'sender is Button b'],
  ]) {
    assert.deepEqual(parseNativeInline(source), [{ type: 'inline', body }], source);
    assert.equal(hasMathSyntax(source), false, source);
  }
});

test('rich rendering preserves code capsules and genuine math in the same paragraph', () => {
  const html = renderMathMarkup('签名 $e.Parameter$，颜色 $x:Name="Hi"$，公式 $x_0$。', 'rich');
  assert.match(html, /<code>e\.Parameter<\/code>/);
  assert.match(html, /<code>x:Name=&quot;Hi&quot;<\/code>/);
  assert.equal([...html.matchAll(/class="katex"/g)].length, 1);
});

test('detects and highlights unfenced XAML and C# without pulling prose into code', () => {
  const xaml = '<StackPanel>\n  <Button x:Name="Submit"/>\n</StackPanel>';
  const csharp = 'protected override async void OnClick(object sender, RoutedEventArgs e)\n{\n    await DoWork();\n}';
  assert.equal(isLikelyCodeBlock(xaml), true);
  assert.equal(isLikelyCodeBlock(csharp), true);
  assert.equal(codeLanguage(xaml), 'XAML');
  assert.equal(codeLanguage(csharp), 'C#');
  const parts = splitRichCode(`阅读下面的材料：\n${xaml}\nC# 事件处理：\n${csharp}\n说明：点按按钮后运行。`);
  assert.deepEqual(parts.filter((part) => part.type === 'block'), [
    { type: 'block', body: xaml, lang: 'XAML' },
    { type: 'block', body: csharp, lang: 'C#' },
  ]);
  for (const lang of ['xaml', 'xml', 'axml']) {
    assert.ok(highlightCode(xaml, lang).some(({ text, kind }) => text === 'x:Name' && kind === 'attribute'));
  }
  for (const lang of ['csharp', 'cs', 'c#']) {
    for (const keyword of ['protected', 'override', 'async', 'void', 'await']) {
      assert.ok(highlightCode(csharp, lang).some(({ text, kind }) => text === keyword && kind === 'keyword'), keyword);
    }
  }
});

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

test('splits highlighted code into exact lines and preserves multi-line highlight marks', () => {
  const code = '<StackPanel>\n  <TextBlock x:Name="statusLabel" Text="连接正常" />\n</StackPanel>';
  const start = code.indexOf('x:Name');
  const end = code.indexOf('</StackPanel>') + 6;
  const lines = splitCodeIntoHighlightedLines(code, 'XAML', [{ start, end, backgroundColor: '#FEF08A' }]);
  assert.equal(lines.length, 3);
  assert.equal(lines.map((line) => line.map((segment) => segment.text).join('')).join('\n'), code);
  assert.ok(lines[1].some((segment) => segment.text === 'x:Name' && segment.kind === 'attribute' && segment.backgroundColor === '#FEF08A'));
  assert.ok(lines[2].some((segment) => segment.backgroundColor === '#FEF08A'));
  assert.match(MATH_LAYOUT_CSS, /\.tpaper-math pre\s*\{[^}]*white-space:\s*pre-wrap/);
});
