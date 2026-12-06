import katex from 'katex';

export const KATEX_STYLESHEET = 'https://tpaper.tpgofighting.top/katex/katex.min.css';

const KATEX_MACROS = { '\\oiint': '\\bigcirc\\!\\!\\!\\!\\!\\!\\!\\!\\iint' };

class LruCache<V> {
  private readonly map = new Map<string, V>();
  private readonly maxSize: number;

  constructor(maxSize: number) {
    this.maxSize = maxSize;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  get(key: string): V | undefined {
    const value = this.map.get(key);
    if (value !== undefined || this.map.has(key)) {
      this.map.delete(key);
      this.map.set(key, value as V);
    }
    return value;
  }

  set(key: string, value: V): V {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    return value;
  }
}

const texCache = new LruCache<string>(512);
const splitRichCodeCache = new LruCache<(CodeBlock | Extract<InlinePart, { type: 'text' }>)[]>(256);
const hasMathCache = new LruCache<boolean>(256);
const nativeInlineCache = new LruCache<NativeInlinePart[] | null>(256);
const highlightCache = new LruCache<CodeToken[]>(128);
const mathMarkupCache = new LruCache<string>(256);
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
  fontStyle?: string;
  fontFamily?: string;
  backgroundColor: string;
  cssVariables?: Record<string, string>;
  paddingX?: number;
  paddingY?: number;
};

type DelimitedSegment = { start: number; end: number } & (
  | { type: 'math'; tex: string; displayMode: boolean }
  | { type: 'inline'; body: string }
);

function dollarCode(tex: string) {
  if (mathIdentifier.test(tex)) return;
  // Generated programming papers sometimes put escaped signatures inside \mathrm.
  const body = tex.replace(/^\\mathrm\{([^{}]+)\}$/, '$1').replace(/\\(["_ ])/g, '$1');
  const identifier = /^(?:[A-Z][\w]*[a-z][\w]*|async(?:\/await| void)?|await|base|is|new|null|sender|string|typeof|void)$/;
  const member = /^(?:\.xaml(?:\.cs)?|[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\.(?:[A-Z]\w*|xaml(?:\.cs)?))(?:$|\(.*\)$|\s*=\s*(?:["'].*["']|[A-Z]\w*(?:\.\w+)*|\d+)$)/;
  const xaml = /^(?:x:(?:Name|Bind|Key|DataType|Class)\b|[A-Z][\w.]*\s*=(?!=)(?:["']|\d+$|[A-Z]\w*(?:\.\w+)*$))/;
  const csharp = /^(?:(?:private|public|protected|internal|static|override|async)\s+)*void\s+\w+\(|^await\s+[A-Za-z_]\w*|^\w+\s+is\s+[A-Z]\w*|^\(?(?:object|string|[A-Z]\w*(?:Args|Event))\s+\w+(?:$|[,)])/;
  const method = /^[A-Z][a-z]\w+\((?:\)|.*[A-Z「].*\))$/;
  if (/^#(?:[\da-f]{3,8})?$/i.test(body) || identifier.test(body) || member.test(body)
    || xaml.test(body) || csharp.test(body) || method.test(body)) return body;
}

function* mathSegments(text: string): Generator<DelimitedSegment> {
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
      const code = tex === inline[1] ? dollarCode(tex) : undefined;
      if (code !== undefined) {
        opener.lastIndex = inlineDollar.lastIndex;
        yield { start, end: opener.lastIndex, type: 'inline', body: code };
        continue;
      }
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
      yield { start, end: opener.lastIndex, type: 'math', tex, displayMode: false };
    } else {
      const closing = closingDelimiter[delimiter];
      const closingIndex = text.indexOf(closing, contentStart);
      if (closingIndex === -1) continue;
      opener.lastIndex = closingIndex + closing.length;
      yield { start, end: opener.lastIndex, type: 'math', tex: text.slice(contentStart, closingIndex), displayMode: delimiter !== '\\(' };
    }
  }
}

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function renderTex(tex: string, displayMode: boolean) {
  const normalized = tex.trim();
  const key = (displayMode ? 'D:' : 'I:') + normalized;
  const cached = texCache.get(key);
  if (cached !== undefined) return cached;
  return texCache.set(key, katex.renderToString(normalized, {
    displayMode,
    throwOnError: false,
    strict: 'ignore',
    output: 'htmlAndMathml',
    macros: { ...KATEX_MACROS },
  }));
}

const sectionHeading = /^(【[^】\n]+】|\[(?:Topic|Key Concept|Step-by-Step(?: Analysis)?|Trace|Design Points|Common Pitfalls?|Conclusion)\])/i;
const tableRow = /^\s*\|.*\|\s*$/;
const tagAttributes = String.raw`(?:"[^"]*"|'[^']*'|[^'"<>])*`;
const htmlPre = String.raw`<pre\b(${tagAttributes})>([\s\S]*?)<\/pre\s*>`;
const htmlCode = new RegExp(String.raw`^\s*<code\b(${tagAttributes})>([\s\S]*?)<\/code\s*>\s*$`, 'i');
const visualBlockCode = new RegExp(
  String.raw`${htmlPre}|<!--[\s\S]*?-->|<(?:script|style)\b${tagAttributes}>[\s\S]*?<\/(?:script|style)\s*>|<\/?[a-z][\w:-]*\b${tagAttributes}>`, 'gi',
);
// Keep the two HTML captures first in both patterns. The fence captures the
// full opening delimiter and its marker so a longer closing fence also works.
const richBlockCode = new RegExp(
  String.raw`${htmlPre}|^ {0,3}((\x60|~)\4{2,})([^\n\x60]*)\n([\s\S]*?)^ {0,3}\3\4*[ \t]*(?=\n|$)`, 'gim',
);
const inlineCode = new RegExp(
  String.raw`(?<!\x60)(\x60+)(?!\x60)([^\n]*?)\1(?!\x60)|<code\b${tagAttributes}>([^\n]*?)<\/code\s*>`, 'gi',
);

type InlinePart =
  | { type: 'text'; body: string }
  | { type: 'inline'; body: string };

type NativeInlinePart = InlinePart | { type: 'bold' | 'italic'; children: NativeInlinePart[] };

type CodeBlock = { type: 'block'; body: string; lang?: string };

function decodeCodeHtml(html: string) {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', Tab: '\t', NewLine: '\n', sol: '/', grave: '`', dollar: '$' };
  return html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?span\b[^<>]*>/gi, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
      if (!entity.startsWith('#')) return Object.hasOwn(entities, entity) ? entities[entity] : match;
      const point = /^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff) ? String.fromCodePoint(point) : '\uFFFD';
    });
}

function htmlCodeLanguage(attributes: string) {
  const lang = /\s(?:data-lang(?:uage)?|lang)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
  const className = /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
  return (lang?.[1] ?? lang?.[2] ?? lang?.[3])?.trim() ||
    /(?:^|\s)(?:language|lang)-([^\s]+)/i.exec(className?.[1] ?? className?.[2] ?? className?.[3] ?? '')?.[1];
}

function* splitCodeBlocks(text: string, pattern: RegExp): Generator<CodeBlock | Extract<InlinePart, { type: 'text' }>> {
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    const [, preAttrs, preBody, , , info, fencedBody] = match;
    if (fencedBody === undefined && preBody === undefined) continue;
    if (match.index > end) yield { type: 'text', body: text.slice(end, match.index) };
    if (fencedBody !== undefined) {
      yield { type: 'block', body: fencedBody.replace(/\n$/, ''), lang: info.trim().split(/\s+/, 1)[0] || undefined };
    } else {
      const code = htmlCode.exec(preBody);
      yield {
        type: 'block',
        body: decodeCodeHtml(code?.[2] ?? preBody.replace(/^\n/, '')).replace(/\r\n?/g, '\n'),
        lang: htmlCodeLanguage(code?.[1] ?? '') ?? htmlCodeLanguage(preAttrs),
      };
    }
    end = match.index + match[0].length;
  }
  if (end < text.length) yield { type: 'text', body: text.slice(end) };
}

export function splitVisualCode(text: string) {
  return [...splitCodeBlocks(text, visualBlockCode)];
}

export function splitRichCode(text: string) {
  const cached = splitRichCodeCache.get(text);
  if (cached !== undefined) return cached;
  const normalized = text.replace(/\r\n?/g, '\n');
  const parts = [...splitCodeBlocks(normalized, richBlockCode)].flatMap((part) =>
    part.type === 'text' ? [...splitWinUICode(part.body)] : [part]);
  const result = (parts.some((part) => part.type === 'block') || !isLegacyCodeBlock(normalized))
    ? parts
    : ([{ type: 'block', body: normalized.replace(/\n$/, ''), lang: codeLanguage(normalized) }] satisfies CodeBlock[]);
  return splitRichCodeCache.set(text, result);
}

function* inlineCodeSpans(text: string) {
  function* dollarCodeSpans(start: number, end: number) {
    for (const segment of mathSegments(text.slice(start, end))) {
      if (segment.type === 'inline') {
        yield { start: start + segment.start, end: start + segment.end, body: segment.body };
      }
    }
  }

  let end = 0;
  for (const match of text.matchAll(inlineCode)) {
    yield* dollarCodeSpans(end, match.index);
    end = match.index + match[0].length;
    yield { start: match.index, end, body: match[3] === undefined ? match[2] : decodeCodeHtml(match[3]) };
  }
  yield* dollarCodeSpans(end, text.length);
}

function* inlineParts(text: string): Generator<InlinePart> {
  let end = 0;
  for (const code of inlineCodeSpans(text)) {
    if (code.start > end) yield { type: 'text', body: text.slice(end, code.start) };
    yield { type: 'inline', body: code.body };
    end = code.end;
  }
  if (end < text.length) yield { type: 'text', body: text.slice(end) };
}

function* richParts(text: string): Generator<InlinePart | CodeBlock> {
  for (const part of splitRichCode(text)) {
    if (part.type === 'text') yield* inlineParts(part.body);
    else yield part;
  }
}

export function hasMathSyntax(text: string): boolean {
  const cached = hasMathCache.get(text);
  if (cached !== undefined) return cached;
  if (!/[$\\]/.test(text)) return hasMathCache.set(text, false);
  for (const part of richParts(text.replace(/\r\n?/g, '\n'))) {
    if (part.type === 'text') {
      for (const segment of mathSegments(part.body)) {
        if (segment.type === 'math') return hasMathCache.set(text, true);
      }
    }
  }
  return hasMathCache.set(text, false);
}

function parseInlineEmphasis(text: string): NativeInlinePart[] {
  if (!text.includes('*')) return [...inlineParts(text)];

  // Preserve offsets while hiding asterisks inside code from the emphasis matcher.
  let masked = '';
  let endOfCode = 0;
  for (const code of inlineCodeSpans(text)) {
    masked += text.slice(endOfCode, code.start) + ' '.repeat(code.end - code.start);
    endOfCode = code.end;
  }
  masked += text.slice(endOfCode);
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
  if (nativeInlineCache.has(text)) return nativeInlineCache.get(text) ?? null;
  const normalized = text.replace(/\r\n?/g, '\n');
  if (/<pre\b|^ {0,3}(?:`{3,}|~{3,})/im.test(normalized) || isLikelyCodeBlock(normalized)
    || normalized.split('\n').some((line) => tableRow.test(line)) || hasMathSyntax(normalized)) {
    return nativeInlineCache.set(text, null);
  }
  return nativeInlineCache.set(text, parseInlineEmphasis(normalized));
}

function isLegacyCodeBlock(text: string): boolean {
  const start = text.trimStart();
  return /^(?:<!doctype\b|<\?php\b|<(?:html|form|table|script)\b)/i.test(start)
    || /^(?:SELECT\s+|import\s+|def\s+|(?:async\s+)?function\s+)/.test(start)
    || /^select\s+(?:\*|\d|[^\n]+?\bfrom\b)/.test(start);
}

const xamlStart = /^(?:<(?:(?:Page|StackPanel|Grid|Button|TextBlock|Application|ResourceDictionary|DataTemplate|Style|ListView|Flyout|Frame|ProgressBar|Window)\b|[\w.:-]+\b[^>]*(?:\bx:(?:Name|Bind|Key|DataType|Class)\b|\bStaticResource\b))|x:(?:Name|Bind|Key|DataType|Class)\s*=|\{StaticResource\s+\w+\})/;
const xamlContinuation = /^(?:<\/?[\w.:-]+(?=[\s/>])|<!--|-->|\/?>$|(?:[\w.:-]+)\s*=\s*["'])/;
const csharpStart = /^(?:(?:global\s+)?using\s+(?:static\s+)?[\w.]+(?:\s*=\s*[\w.]+)?\s*;|namespace\s+[\w.]+[ \t]*(?:[;{]|$)|(?:(?:public|private|protected|internal|static|sealed|partial|override|async)\s+)+(?:[\w.<>?,[\]]+\s+)*\w+\s*\(|(?:(?:public|private|protected|internal|static|sealed|partial)\s+)*(?:class|struct|interface)\s+\w+|void\s+\w+\s*\(|(?:var|[A-Z]\w*)\s+\w+\s*=\s*new\s+[A-Z]\w*)/;
const csharpContinuation = /^(?:[{}]|\/\/|\/\*|\*|#(?:if|else|endif)\b|(?:if|else|for|foreach|switch|return|await|throw|try|catch|finally)\b|[\w.]+(?:<[^>]+>)?(?:\s+\w+)?\s*(?:[+?-]?=(?!=)|\())/;
const xamlFileLabel = /^([ \t]*(?:[\w./-]+\.xaml(?:\.cs)?|XAML|C#)[ \t]*[：:][ \t]*)(?=\S)/i;

function winUICodeLanguage(line: string) {
  const start = line.trimStart().replace(xamlFileLabel, '');
  if (xamlStart.test(start)) return 'XAML';
  if (csharpStart.test(start)) return 'C#';
}

function* splitWinUICode(text: string): Generator<CodeBlock | Extract<InlinePart, { type: 'text' }>> {
  const lines = text.split('\n');
  let proseStart = 0;
  for (let i = 0; i < lines.length; i++) {
    const lang = winUICodeLanguage(lines[i]);
    if (!lang) continue;
    const label = xamlFileLabel.exec(lines[i])?.[0];
    const prose = lines.slice(proseStart, i).join('\n');
    if (prose || label) yield { type: 'text', body: [prose, label].filter(Boolean).join('\n') };

    let end = i + 1;
    for (let j = end; j < lines.length; j++) {
      const next = lines[j].trimStart();
      if (!next.trim()) continue;
      if (xamlFileLabel.test(next)) break;
      const continuation = lang === 'XAML' ? xamlContinuation : csharpContinuation;
      if (winUICodeLanguage(next) !== lang && !continuation.test(next)) break;
      end = j + 1;
    }
    yield { type: 'block', body: lines.slice(i, end).join('\n').slice(label?.length ?? 0), lang };
    proseStart = end;
    i = end - 1;
  }
  const tail = lines.slice(proseStart).join('\n');
  if (tail) yield { type: 'text', body: tail };
}

export function isLikelyCodeBlock(text: string): boolean {
  return isLegacyCodeBlock(text) || text.split(/\r?\n/).some(winUICodeLanguage);
}

export function codeLanguage(text: string): string | undefined {
  const start = text.trimStart();
  const winUI = winUICodeLanguage(start.split('\n', 1)[0]);
  if (winUI) return winUI;
  if (/^<\?php\b/i.test(start)) return 'PHP';
  if (/^</.test(start)) return 'HTML';
  if (/^select\s/i.test(start)) return 'SQL';
  if (/^def\s/.test(start)) return 'Python';
  if (/^(?:async\s+)?function\s/.test(start)) return 'JavaScript';
}

export function hasRichSyntax(text: string): boolean {
  return isLikelyCodeBlock(text) || /\*\*|`|<(?:pre|code)\b|^ {0,3}~{3,}|(?:^|\s)\*[^*\n]+\*/im.test(text)
    || text.split(/\r?\n/).some((line) => sectionHeading.test(line.trimStart()) || tableRow.test(line))
    || hasMathSyntax(text) || hasInlineCode(text);
}

export function hasInlineCode(text: string): boolean {
  return !inlineCodeSpans(text).next().done;
}

const wordSet = (words: string) => new Set(words.split(' '));
const codeKeywords = wordSet(
  'abstract alignas alignof and as assert async auto await begin bool boolean break byte case catch char class const constexpr continue declare def default delete do done double elif else end enum except export extends extern false fi final finally float for foreach from function goto if implements import in instanceof int interface is lambda let long match namespace new none not null nullptr of or package pass private protected public raise readonly return short signed sizeof static struct super switch synchronized template then this throw throws true try type typedef typeof undefined union unsigned using var virtual void volatile when while with yield',
);
const sqlKeywords = wordSet(
  'alter between by commit create distinct drop exists group having inner insert into join left like limit offset on order outer primary references right rollback select set table truncate update values where xor',
);
const typeWords = wordSet('any bigint decimal number numeric object string symbol unknown varchar');
const csharpKeywords = wordSet('base checked decimal delegate event explicit fixed get implicit init internal lock object operator out override params partial ref sbyte sealed set stackalloc string uint ulong unchecked unsafe ushort');
const syntaxColors = {
  keyword: ['#CF222E', '#FF7B72'],
  string: ['#0A3069', '#A5D6FF'],
  comment: ['#57606A', '#9BA7B4'],
  number: ['#0550AE', '#79C0FF'],
  tag: ['#116329', '#7EE787'],
  attribute: ['#8250DF', '#D2A8FF'],
  function: ['#6639BA', '#D2A8FF'],
  type: ['#953800', '#FFA657'],
  operator: ['#CF222E', '#FF7B72'],
} as const;
type SyntaxKind = keyof typeof syntaxColors;
type CodeToken = { text: string; kind?: SyntaxKind };

const LIGHT_CODE_PALETTE = Object.freeze({
  ink: '#24292F',
  surface: '#F6F8FA',
  border: '#D0D7DE',
  secondary: '#57606A',
});
const DARK_CODE_PALETTE = Object.freeze({
  ink: '#E6EDF3',
  surface: '#161B22',
  border: '#30363D',
  secondary: '#ADB9C6',
});

export function codePalette(isDark: boolean) {
  return isDark ? DARK_CODE_PALETTE : LIGHT_CODE_PALETTE;
}

export function syntaxColor(kind: SyntaxKind, isDark: boolean) {
  return syntaxColors[kind][isDark ? 1 : 0];
}

function appendToken(tokens: CodeToken[], text: string, kind?: SyntaxKind) {
  if (!text) return;
  const previous = tokens[tokens.length - 1];
  if (previous && previous.kind === kind) previous.text += text;
  else tokens.push({ text, kind });
}

function highlightTag(tokens: CodeToken[], tag: string) {
  const name = /^<[!?/]?[\w:.-]+/.exec(tag)![0];
  appendToken(tokens, name, 'tag');
  let end = name.length;
  for (const match of tag.slice(end).matchAll(/"[^"]*"|'[^']*'|=|[^\s=/?>]+|\/?>|\?>/g)) {
    const start = name.length + match.index;
    const value = match[0];
    appendToken(tokens, tag.slice(end, start));
    appendToken(tokens, value, /^["']/.test(value) ? 'string' : value === '=' ? 'operator' : value.endsWith('>') ? 'tag' : 'attribute');
    end = start + value.length;
  }
  appendToken(tokens, tag.slice(end));
}

type HighlightSpec = {
  enabledRules: [SyntaxKind | 'word', string, boolean?][];
  pattern: RegExp;
  markup: boolean;
  css: boolean;
  python: boolean;
  sql: boolean;
  json: boolean;
  generic: boolean;
  csharp: boolean;
};

const highlightSpecCache = new Map<string, HighlightSpec>();

function getHighlightSpec(lang: string): HighlightSpec {
  const cached = highlightSpecCache.get(lang);
  if (cached) return cached;
  const markup = /^(?:html|xaml|xml|axml|svg|xhtml|vue)$/.test(lang);
  const css = /^(?:css|scss|less)$/.test(lang);
  const python = /^(?:py|python|python3)$/.test(lang);
  const shell = /^(?:sh|shell|bash|zsh|shellscript)$/.test(lang);
  const sql = /^(?:sql|mysql|postgresql|sqlite|tsql)$/.test(lang);
  const json = /^(?:json|jsonc)$/.test(lang);
  const csharp = /^(?:csharp|cs|c#)$/.test(lang);
  const c = csharp || /^(?:c|c\+\+|cpp|cxx|h|hpp)$/.test(lang);
  const generic = !lang || /^(?:text|plain|plaintext)$/.test(lang);
  const rules: [SyntaxKind | 'word', string, boolean?][] = [
    ['tag', '<[!?/]?[a-zA-Z][\\w:.-]*(?:\\s' + tagAttributes + ')?[/?]?>', markup || generic],
    ['comment', /<!--[\s\S]*?(?:-->|$)/.source, markup || generic],
    ['comment', /\/\*[\s\S]*?(?:\*\/|$)/.source, !markup && !python && !shell && lang !== 'json'],
    ['comment', /\/\/[^\n]*/.source, !markup && !python && !shell && !css && !sql && lang !== 'json'],
    ['keyword', /^[ \t]*#[ \t]*(?:include|define|ifn?def|if|else|elif|endif|pragma|undef|error)\b/.source, c || generic],
    ['comment', /--[^\n]*/.source, sql || generic],
    ['comment', /#[^\n]*/.source, python || shell || sql || generic || lang === 'php'],
    ['string', /"""[\s\S]*?"""|'''[\s\S]*?'''/.source, python || generic],
    ['string', /"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60/.source],
    ['number', /#[\da-fA-F]{3,8}\b/.source, css],
    ['number', /\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?)|\.\d+/.source],
    ['word', '[$A-Za-z_][\\w$]*' + (css ? '(?:-[\\w-]+)*' : '')],
    ['operator', /[+\-*/%&|^~!=<>?:]+/.source],
  ];
  const enabledRules = rules.filter(([, , enabled]) => enabled !== false);
  const spec: HighlightSpec = {
    enabledRules,
    pattern: new RegExp(enabledRules.map(([, source]) => '(' + source + ')').join('|'), 'gm'),
    markup, css, python, sql, json, generic, csharp,
  };
  highlightSpecCache.set(lang, spec);
  return spec;
}

export function highlightCode(code: string, language?: string): CodeToken[] {
  const lang = language?.trim().toLowerCase() ?? '';
  const cacheKey = `${lang}\0${code}`;
  const cached = highlightCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const { enabledRules, pattern, markup, css, python, sql, json, generic, csharp } = getHighlightSpec(lang);
  const tokens: CodeToken[] = [];
  const nextCharacter = /\s*(.)/y;
  let end = 0;
  for (const match of code.matchAll(pattern)) {
    const value = match[0];
    const [rule] = enabledRules[match.findIndex((group, index) => index > 0 && group !== undefined) - 1];
    appendToken(tokens, code.slice(end, match.index));
    end = match.index + value.length;
    if (rule === 'tag') {
      highlightTag(tokens, value);
      continue;
    }
    const followedBy = (character: string) => {
      nextCharacter.lastIndex = end;
      return nextCharacter.exec(code)?.[1] === character;
    };
    let kind: SyntaxKind | undefined = rule === 'word' ? undefined : rule;
    if (rule === 'string' && json && followedBy(':')) kind = 'attribute';
    if (rule === 'word' && !markup) {
      const keyword = sql || generic || python ? value.toLowerCase() : value;
      if (!css && (codeKeywords.has(keyword) || (csharp && csharpKeywords.has(keyword))
        || ((sql || generic) && sqlKeywords.has(keyword)))) kind = 'keyword';
      else if (css && followedBy(':')) kind = 'attribute';
      else if (followedBy('(')) kind = 'function';
      else if (!css && (typeWords.has(keyword) || /^[A-Z][a-z]/.test(value))) kind = 'type';
    }
    appendToken(tokens, value, kind);
  }
  appendToken(tokens, code.slice(end));
  return highlightCache.set(cacheKey, tokens);
}

export type CodeSegment = { text: string; kind?: SyntaxKind; backgroundColor?: string };
export type CodeSnippetMark = { start: number; end: number; backgroundColor: string };

export function splitCodeIntoHighlightedLines(
  code: string,
  lang?: string,
  marks?: readonly CodeSnippetMark[],
): CodeSegment[][] {
  const tokens = highlightCode(code, lang);
  const orderedMarks = marks?.length ? [...marks].sort((a, b) => a.start - b.start) : [];
  const lines: CodeSegment[][] = [[]];
  const pushSegment = (text: string, kind?: SyntaxKind, backgroundColor?: string) => {
    if (!text) return;
    const parts = text.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) lines.push([]);
      const chunk = parts[i];
      if (!chunk) continue;
      const line = lines[lines.length - 1];
      const prev = line[line.length - 1];
      if (prev && prev.kind === kind && prev.backgroundColor === backgroundColor) {
        prev.text += chunk;
      } else {
        line.push({ text: chunk, kind, backgroundColor });
      }
    }
  };

  let offset = 0;
  let markIndex = 0;
  for (const { text, kind } of tokens) {
    const end = offset + text.length;
    while (markIndex < orderedMarks.length && orderedMarks[markIndex].end <= offset) {
      markIndex++;
    }
    let cursor = offset;
    let scan = markIndex;
    while (scan < orderedMarks.length && orderedMarks[scan].start < end) {
      const mark = orderedMarks[scan];
      if (mark.start > cursor) {
        pushSegment(code.slice(cursor, mark.start), kind);
      }
      const stop = Math.min(end, mark.end);
      pushSegment(code.slice(Math.max(cursor, mark.start), stop), kind, mark.backgroundColor);
      cursor = stop;
      if (mark.end <= end) {
        scan++;
        markIndex = scan;
      } else {
        break;
      }
    }
    if (cursor < end) {
      pushSegment(code.slice(cursor, end), kind);
    }
    offset = end;
  }
  return lines;
}

function codeMarkup(body: string, lang?: string) {
  const code = highlightCode(body, lang).map(({ text, kind }) => {
    const escaped = escapeHtml(text);
    return kind ? '<span class="tp-syntax-' + kind + '">' + escaped + '</span>' : escaped;
  }).join('');
  return '<div class="tp-code-block">' +
    (lang ? '<div class="tp-code-lang">' + escapeHtml(lang.trim()) + '</div>' : '') +
    '<pre><code>' + code + '</code></pre></div>';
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
  const cacheKey = `${mode}\0${content}`;
  const cached = mathMarkupCache.get(cacheKey);
  if (cached !== undefined) return cached;

  if (mode === 'formula') {
    const tex = content.trim();
    for (const [open, close] of Object.entries({ ...closingDelimiter, $: '$' })) {
      if (tex.length >= open.length + close.length && tex.startsWith(open) && tex.endsWith(close)) {
        return mathMarkupCache.set(cacheKey, renderTex(tex.slice(open.length, -close.length), true));
      }
    }
    return mathMarkupCache.set(cacheKey, renderTex(tex, true));
  }

  const text = content.replace(/\r\n?/g, '\n');
  // Preserve trusted markup while Markdown escapes and formats the surrounding text.
  let prefix = '\u0001';
  while (text.includes(prefix)) prefix += '\u0001';
  const tokens: string[] = [];
  const store = (html: string) => prefix + (tokens.push(html) - 1) + '\u0002';
  const renderInline = (plain: string) => {
    let output = '';
    let end = 0;
    for (const segment of mathSegments(plain)) {
      if (segment.type !== 'math') continue;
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
  const rendered = renderMarkdown(output).replace(new RegExp(prefix + '(\\d+)\\u0002', 'g'), (_, index: string) => tokens[Number(index)]);
  return mathMarkupCache.set(cacheKey, rendered);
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
  .tpaper-math pre { margin: 0; padding: 10px 12px; overflow-x: auto; white-space: pre-wrap; overflow-wrap: break-word; word-break: break-word; tab-size: 4; font: 400 12px/18px ui-monospace, Menlo, Consolas, monospace; }
  .tpaper-math :not(pre) > code { font: 400 13px ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--tp-subtle, #F1F5F9); border-radius: 4px; padding: 1px 3px; }
  .tpaper-math pre code { font: inherit; }
  .tp-code-block { color: var(--tp-code-ink, #24292F); background: var(--tp-code-surface, #F6F8FA); border: 1px solid var(--tp-code-border, #D0D7DE); border-radius: 8px; }
  .tp-code-lang { padding: 4px 10px; border-bottom: 1px solid var(--tp-code-border, #D0D7DE); color: var(--tp-code-secondary, #57606A); font: 600 11px/15px system-ui, sans-serif; }
  ${Object.entries(syntaxColors).map(([name, [light]]) => `.tp-syntax-${name} { color: var(--tp-syntax-${name}, ${light}); }`).join('\n  ')}
  .tp-section-badge { display: inline-block; margin-right: 4px; padding: 0 5px; border-radius: 4px; background: var(--tp-tint, #EFF6FF); color: var(--tp-accent, #1E3A5F); font-weight: 700; }
  .tp-table { overflow-x: auto; }
  .tp-table table { border-collapse: collapse; white-space: normal; }
  .tp-table :is(th,td) { padding: 5px 9px; border: 1px solid var(--tp-border, #E2E8F0); }
  .tp-table th { background: var(--tp-subtle, #F8FAFC); }
  .tpaper-math--rich .katex {
    font-size: 1.04em;
    max-width: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    display: inline-block;
    vertical-align: bottom;
  }
  .tpaper-math--rich .katex-display { margin: 8px 0; }
  .tpaper-math--formula .katex-display { margin: 0; }
  .tpaper-math .katex-display { max-width: 100%; white-space: normal; }
  .tpaper-math .katex-display > .katex {
    display: inline-block; width: max-content; max-width: none; overflow: visible; vertical-align: baseline;
  }
  .tpaper-math .katex-display[data-overflow] { text-align: left; overflow-x: auto; overflow-y: hidden; }
`;

const buildCodeCssVariables = (isDark: boolean) => Object.freeze(Object.fromEntries([
  ...Object.entries(codePalette(isDark)).map(([name, color]) => ['--tp-code-' + name, color]),
  ...Object.entries(syntaxColors).map(([name, colors]) => ['--tp-syntax-' + name, colors[isDark ? 1 : 0]]),
]));
const LIGHT_CODE_CSS_VARS = buildCodeCssVariables(false);
const DARK_CODE_CSS_VARS = buildCodeCssVariables(true);

export function codeCssVariables(isDark: boolean) {
  return isDark ? DARK_CODE_CSS_VARS : LIGHT_CODE_CSS_VARS;
}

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
    // Scroll long expressions inside their own boxes. Only document-level
    // overflow should widen the native WebView.
    const w = Math.ceil(root.scrollWidth);
    const internalScroll = Array.from(root.querySelectorAll('.katex, .tp-table')).some(
      (block) => block.clientWidth > 0 && block.scrollWidth > block.clientWidth + 1
    ) || root.querySelector('.katex-display[data-overflow]') !== null;
    window.ReactNativeWebView?.postMessage(JSON.stringify({ height: h + 4, width: w, internalScroll }));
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
  content, mode, textColor, fontSize, lineHeight, fontWeight = 'normal', fontStyle = 'normal', fontFamily = 'system-ui, sans-serif',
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
    font: ${fontStyle} ${fontWeight} ${fontSize}px/${lineHeight}px ${fontFamily};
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
