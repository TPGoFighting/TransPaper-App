import katex from 'katex';

export const KATEX_STYLESHEET = 'https://tpaper.tpgofighting.top/katex/katex.min.css';

const KATEX_MACROS = { '\\oiint': '\\bigcirc\\!\\!\\!\\!\\!\\!\\!\\!\\iint' };
const closingDelimiter: Record<string, string> = { '$$': '$$', '\\[': '\\]', '\\(': '\\)' };
const currency = /^\d+(?:[.,]\d+)*(?:[ \t]+[a-zA-Z](?!$)|[ \t]*\||[,:!?]$)|^(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d{2})$/;
const php = /^\$|^_(?:POST|GET|SESSION)\b|\$_|->|;|\b(?:echo|mysqli\w*)\b|\b(?:array|print)\s*\(/i;
const mathSyntax = /\\.|[=^_+\-<>()]/;
const mathIdentifier = /^(?:[a-zA-Z]_[0-9a-zA-Z]|d[xyzuvtrstVFWSAQ])$/;
const cjkProse = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const texText = /\\(?:text|mathrm)\s*\{(?:[^{}\\]|\\.|(?:\{[^{}]*\}))*\}/g;

type Mode = 'formula' | 'rich';
type MathDocumentOptions = {
  content: string;
  mode: Mode;
  textColor: string;
  fontSize: number;
  lineHeight: number;
  fontWeight?: string;
  backgroundColor: string;
  cssVariables?: Record<string, string>;
  paddingX?: number;
  paddingY?: number;
};

function* mathSegments(text: string) {
  const opener = /\$\$|\\\[|\\\(|\$/g;
  const inlineDollar = /\$((?:\\[^\r\n]|[^\\$\r\n])+)\$/y;
  let match: RegExpExecArray | null;

  while ((match = opener.exec(text))) {
    const delimiter = match[0];
    const start = match.index;
    const contentStart = opener.lastIndex;

    if (start > 0 && text[start - 1] === '\\' && delimiter.startsWith('$')) continue;
    if (delimiter === '$') {
      inlineDollar.lastIndex = start;
      const inline = inlineDollar.exec(text);
      if (!inline) continue;
      const tex = inline[1].trim();
      const syntax = tex.replace(texText, '');
      const hasMath = mathSyntax.test(tex);
      if (!tex || cjkProse.test(syntax) || php.test(syntax)) continue;
      if (tex !== inline[1] && !hasMath) continue;
      if (!hasMath && !/[*/]/.test(tex) && currency.test(tex)) continue;
      if (/^_?[a-zA-Z]\w+$/.test(tex) && !mathIdentifier.test(tex)) continue;

      // The apparent closing dollar can be the start of another price or PHP variable.
      if (/^\d[\d,.]*\s*[+-]$/.test(tex) && /^\d/.test(text.slice(inlineDollar.lastIndex))) continue;
      if (/[=+*/.-]$/.test(tex) && /^[a-zA-Z_]\w*\s*(?:[;=[\]]|->)/.test(text.slice(inlineDollar.lastIndex))) continue;
      opener.lastIndex = inlineDollar.lastIndex;
      yield { start, end: opener.lastIndex, tex, displayMode: false };
    } else {
      const closing = closingDelimiter[delimiter];
      const closingIndex = text.indexOf(closing, contentStart);
      if (closingIndex === -1) continue;
      opener.lastIndex = closingIndex + closing.length;
      yield { start, end: opener.lastIndex, tex: text.slice(contentStart, closingIndex), displayMode: delimiter !== '\\(' };
    }
  }
}

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function renderTex(tex: string, displayMode: boolean) {
  return katex.renderToString(tex.trim(), {
    displayMode,
    throwOnError: false,
    strict: 'ignore',
    output: 'htmlAndMathml',
    macros: { ...KATEX_MACROS },
  });
}

const sectionHeading = /^(【[^】\n]+】|\[(?:Topic|Key Concept|Step-by-Step(?: Analysis)?|Trace|Design Points|Common Pitfalls?|Conclusion)\])/i;
const tableRow = /^\s*\|.*\|\s*$/;
const fencedCode = /^ {0,3}```([^\n`]*)\n([\s\S]*?)^ {0,3}```[ \t]*(?=\n|$)/gm;
const inlineCode = /(?<!`)(`+)(?!`)([^\n]*?)\1(?!`)/g;

type InlinePart =
  | { type: 'text'; body: string }
  | { type: 'inline'; body: string };

type NativeInlinePart = InlinePart | { type: 'bold' | 'italic'; children: NativeInlinePart[] };

type RichPart = InlinePart
  | { type: 'fenced'; body: string; lang: string };

function* inlineParts(text: string): Generator<InlinePart> {
  let end = 0;
  for (const match of text.matchAll(inlineCode)) {
    if (match.index > end) yield { type: 'text', body: text.slice(end, match.index) };
    yield { type: 'inline', body: match[2] };
    end = match.index + match[0].length;
  }
  if (end < text.length) yield { type: 'text', body: text.slice(end) };
}

function* richParts(text: string): Generator<RichPart> {
  let end = 0;
  for (const match of text.matchAll(fencedCode)) {
    yield* inlineParts(text.slice(end, match.index));
    yield { type: 'fenced', body: match[2], lang: match[1] };
    end = match.index + match[0].length;
  }
  yield* inlineParts(text.slice(end));
}

export function hasMathSyntax(text: string): boolean {
  if (isLikelyCodeBlock(text) || !/[$\\]/.test(text)) return false;
  for (const part of richParts(text.replace(/\r\n?/g, '\n'))) {
    if (part.type === 'text' && !mathSegments(part.body).next().done) return true;
  }
  return false;
}

function parseInlineEmphasis(text: string): NativeInlinePart[] {
  if (!text.includes('*')) return [...inlineParts(text)];

  // Preserve offsets while hiding asterisks inside code from the emphasis matcher.
  const masked = text.replace(inlineCode, (code) => ' '.repeat(code.length));
  const parts: NativeInlinePart[] = [];
  let end = 0;
  for (const match of masked.matchAll(/\*\*(.+?)\*\*|\*([^*\n]+)\*/g)) {
    parts.push(...inlineParts(text.slice(end, match.index)));
    const delimiterLength = match[1] === undefined ? 1 : 2;
    end = match.index + match[0].length;
    parts.push({
      type: delimiterLength === 2 ? 'bold' : 'italic',
      children: parseInlineEmphasis(text.slice(match.index + delimiterLength, end - delimiterLength)),
    });
  }
  parts.push(...inlineParts(text.slice(end)));
  return parts;
}

export function parseNativeInline(text: string): NativeInlinePart[] | null {
  const normalized = text.replace(/\r\n?/g, '\n');
  if (normalized.includes('```') || normalized.split('\n').some((line) => tableRow.test(line)) || hasMathSyntax(normalized)) {
    return null;
  }
  return parseInlineEmphasis(normalized);
}

export function isLikelyCodeBlock(text: string): boolean {
  const start = text.trimStart();
  return /^(?:<!doctype\b|<\?php\b|<(?:html|form|table|script)\b)/i.test(start)
    || /^(?:SELECT\s+|import\s+|def\s+|(?:async\s+)?function\s+)/.test(start)
    || /^select\s+(?:\*|\d|[^\n]+?\bfrom\b)/.test(start);
}

export function codeLanguage(text: string): string | undefined {
  const start = text.trimStart();
  if (/^<\?php\b/i.test(start)) return 'PHP';
  if (/^</.test(start)) return 'HTML';
  if (/^select\s/i.test(start)) return 'SQL';
  if (/^def\s/.test(start)) return 'Python';
  if (/^(?:async\s+)?function\s/.test(start)) return 'JavaScript';
}

export function hasRichSyntax(text: string): boolean {
  return isLikelyCodeBlock(text) || /\*\*|`|(?:^|\s)\*[^*\n]+\*/.test(text)
    || text.split(/\r?\n/).some((line) => sectionHeading.test(line.trimStart()) || tableRow.test(line))
    || hasMathSyntax(text);
}

function codeMarkup(body: string, lang?: string) {
  return '<div class="tp-code-block">' +
    (lang ? '<div class="tp-code-lang">' + escapeHtml(lang.trim()) + '</div>' : '') +
    '<pre><code>' + escapeHtml(body.replace(/\n$/, '')) + '</code></pre></div>';
}

function renderMarkdown(text: string) {
  const inline = (value: string) => escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  const lines = text.split('\n');
  const output: string[] = [];
  const cells = (line: string) => line.trim().slice(1, -1).split('|').map((cell) => cell.trim());
  const row = (line: string, tag: 'th' | 'td') =>
    '<tr>' + cells(line).map((cell) => '<' + tag + '>' + inline(cell) + '</' + tag + '>').join('') + '</tr>';

  for (let i = 0; i < lines.length; i++) {
    if (tableRow.test(lines[i])) {
      const first = lines[i];
      const header = tableRow.test(lines[i + 1] ?? '') && cells(lines[i + 1]).every((cell) => /^:?-{3,}:?$/.test(cell));
      let table = '<div class="tp-table"><table>';
      if (header) {
        table += '<thead>' + row(first, 'th') + '</thead><tbody>';
        i += 2;
      } else {
        table += '<tbody>';
      }
      while (i < lines.length && tableRow.test(lines[i])) table += row(lines[i++], 'td');
      output.push(table + '</tbody></table></div>');
      i--;
      continue;
    }
    const heading = sectionHeading.exec(lines[i].trimStart());
    output.push(heading
      ? '<span class="tp-section-badge">' + escapeHtml(heading[0]) + '</span>' + inline(lines[i].trimStart().slice(heading[0].length))
      : inline(lines[i]));
  }
  return output.join('\n');
}

export function renderMathMarkup(content: string, mode: Mode): string {
  if (mode === 'formula') {
    const tex = content.trim();
    for (const [open, close] of Object.entries({ ...closingDelimiter, $: '$' })) {
      if (tex.length >= open.length + close.length && tex.startsWith(open) && tex.endsWith(close)) {
        return renderTex(tex.slice(open.length, -close.length), true);
      }
    }
    return renderTex(tex, true);
  }

  const text = content.replace(/\r\n?/g, '\n');
  if (isLikelyCodeBlock(text)) return codeMarkup(text, codeLanguage(text));

  // Preserve trusted markup while Markdown escapes and formats the surrounding text.
  let prefix = '\u0001';
  while (text.includes(prefix)) prefix += '\u0001';
  const tokens: string[] = [];
  const store = (html: string) => prefix + (tokens.push(html) - 1) + '\u0002';
  const renderInline = (plain: string) => {
    let output = '';
    let end = 0;
    for (const segment of mathSegments(plain)) {
      output += plain.slice(end, segment.start) + store(renderTex(segment.tex, segment.displayMode));
      end = segment.end;
    }
    return output + plain.slice(end);
  };
  let output = '';
  for (const part of richParts(text)) {
    if (part.type === 'text') output += renderInline(part.body);
    else if (part.type === 'inline') output += store('<code>' + escapeHtml(part.body) + '</code>');
    else output += store(codeMarkup(part.body, part.lang));
  }
  return renderMarkdown(output).replace(new RegExp(prefix + '(\\d+)\\u0002', 'g'), (_, index: string) => tokens[Number(index)]);
}

export const MATH_LAYOUT_CSS = `
  .tpaper-math {
    display: flow-root;
    min-width: 0;
    margin: 0;
    box-sizing: border-box;
    word-break: break-word;
  }
  :root:not([data-tpaper-katex="ready"]) .tpaper-math .katex-html { display: none; }
  .tpaper-math--rich { white-space: pre-wrap; }
  .tpaper-math pre { margin: 0; padding: 10px 12px; overflow-x: auto; white-space: pre; font-weight: 400; }
  .tpaper-math code { font: 0.9em ui-monospace, Menlo, Consolas, monospace; background: var(--tp-subtle, #F1F5F9); border-radius: 4px; padding: 1px 3px; }
  .tpaper-math pre code { padding: 0; background: none; }
  .tp-code-block { background: var(--tp-subtle, #F8FAFC); border: 1px solid var(--tp-border, #E2E8F0); border-radius: 8px; }
  .tp-code-lang { padding: 3px 8px; border-bottom: 1px solid var(--tp-border, #E2E8F0); color: var(--tp-secondary, #475569); font: 600 12px/20px system-ui, sans-serif; }
  .tp-section-badge { display: inline-block; margin-right: 4px; padding: 0 5px; border-radius: 4px; background: var(--tp-tint, #EFF6FF); color: var(--tp-accent, #1E3A5F); font-weight: 700; }
  .tp-table { overflow-x: auto; }
  .tp-table table { border-collapse: collapse; white-space: normal; }
  .tp-table :is(th,td) { padding: 5px 9px; border: 1px solid var(--tp-border, #E2E8F0); }
  .tp-table th { background: var(--tp-subtle, #F8FAFC); }
  .tpaper-math--rich .katex { font-size: 1.04em; }
  .tpaper-math--rich .katex-display { margin: 8px 0; }
  .tpaper-math--formula .katex-display { margin: 0; }
  .tpaper-math .katex-display { max-width: 100%; white-space: normal; }
  .tpaper-math .katex-display > .katex { display: inline-block; width: max-content; }
  .tpaper-math .katex-display[data-overflow] { text-align: left; overflow-x: auto; overflow-y: hidden; }
`;

const resizeScript = `
  const root = document.getElementById('math-root');

  function fitAndReport() {
    root.querySelectorAll('.katex-display').forEach((block) => {
      const math = block.querySelector('.katex');
      if (!math) return;
      math.style.fontSize = '';
      const width = block.clientWidth;
      if (width > 0 && math.scrollWidth > width) {
        const size = parseFloat(getComputedStyle(math).fontSize);
        math.style.fontSize = Math.max(11, Math.floor(size * width / math.scrollWidth)) + 'px';
      }
      block.toggleAttribute('data-overflow', width > 0 && math.scrollWidth > width);
    });
    const h = Math.ceil(root.getBoundingClientRect().height);
    const w = Math.ceil(root.scrollWidth);
    window.ReactNativeWebView?.postMessage(JSON.stringify({ height: h + 4, width: w }));
  }

  document.addEventListener('DOMContentLoaded', () => {
    fitAndReport();
    document.fonts?.ready.then(fitAndReport);
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fitAndReport).observe(root);
  });
  window.addEventListener('load', fitAndReport);
  window.addEventListener('resize', fitAndReport);
`;

export function renderMathDocument({
  content, mode, textColor, fontSize, lineHeight, fontWeight = 'normal',
  backgroundColor, cssVariables, paddingX = 0, paddingY = 0,
}: MathDocumentOptions): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${KATEX_STYLESHEET}" onload="document.documentElement.dataset.tpaperKatex='ready'">
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; overflow: hidden; background: ${backgroundColor}; }
  body { -webkit-text-size-adjust: 100%; }
  ${MATH_LAYOUT_CSS}
  #math-root {
    ${Object.entries(cssVariables ?? {}).map(([key, value]) => `${key}: ${value};`).join(' ')}
    color: ${textColor};
    font: ${fontWeight} ${fontSize}px/${lineHeight}px system-ui, sans-serif;
    padding: ${paddingY}px ${paddingX}px;
    text-align: ${mode === 'formula' ? 'center' : 'left'};
  }
</style>
</head>
<body><div id="math-root" class="tpaper-math tpaper-math--${mode}">${renderMathMarkup(content, mode)}</div>
<script>${resizeScript}</script>
</body>
</html>`;
}
