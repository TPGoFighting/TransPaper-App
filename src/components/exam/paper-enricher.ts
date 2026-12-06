import type { Question, QuestionOption, SamplePaper } from '../../api/tpaper';

type Figure = NonNullable<SamplePaper['figures']>[string];
type SourceQuestion = Partial<Question> & {
  figure?: string;
  stemFigure?: string;
  answerFigure?: string;
  tables?: boolean;
  refTable1?: boolean;
};
type PaperData = {
  isBilingual?: boolean;
  titleEn?: string;
  figures?: Record<string, Figure>;
  passages?: SamplePaper['passages'];
  questions?: SourceQuestion[];
};
type Token = { raw: string; value?: string };

const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const han = /\p{Script=Han}/u;
const english = /[a-z]{2}/i;
const fence = /^ {0,3}```[^\n]*\n[\s\S]*?^ {0,3}```[ \t]*(?=\n|$)/gm;

// A template interpolation is scanned as JavaScript until its matching brace.
// This also skips strings, comments and nested templates inside the expression.
function stringEnd(source: string, start: number): number {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    const char = source[i++];
    if (char === '\\') i++;
    else if (char === quote) return i;
    else if (quote === '`' && char === '$' && source[i] === '{') {
      const parts = scan(source, i + 1);
      let depth = 1;
      for (const part of parts) {
        if (part.raw === '}') depth--;
        if (part.raw === '{') depth++;
        if (!depth) {
          i = part.end;
          break;
        }
      }
      if (depth) return source.length;
    }
  }
  return source.length;
}

function decodeLiteral(raw: string) {
  return raw.slice(1, -1).replace(/\\(?:u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2})|(\r\n|[\s\S]))/gi,
    (_, codePoint: string, unicode: string, hex: string, escaped: string) => {
      if (codePoint || unicode || hex) {
        const value = parseInt(codePoint || unicode || hex, 16);
        return value <= 0x10ffff ? String.fromCodePoint(value) : '\ufffd';
      }
      const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' };
      return /[\r\n]/.test(escaped) ? '' : escapes[escaped] ?? escaped;
    });
}

function* scan(source: string, start = 0): Generator<Token & { end: number }> {
  const word = /[\w$]+/y;
  const regex = /\/(?:\\.|\[(?:\\.|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[a-z]*/iy;
  let previous = '';
  for (let i = start; i < source.length;) {
    const char = source[i];
    const next = source[i + 1];
    if (/\s/.test(char)) {
      i++;
    } else if (char === '/' && (next === '/' || next === '*')) {
      const end = source.indexOf(next === '*' ? '*/' : '\n', i + 2);
      i = end < 0 ? source.length : end + (next === '*' ? 2 : 1);
    } else if (char === '"' || char === "'" || char === '`') {
      const end = stringEnd(source, i);
      const raw = source.slice(i, end);
      const value = raw.endsWith(char) && raw.length > 1 && (char !== '`' || !/(^|[^\\])\$\{/.test(raw))
        ? decodeLiteral(raw)
        : undefined;
      yield { raw, value, end };
      previous = raw;
      i = end;
    } else {
      regex.lastIndex = word.lastIndex = i;
      const literal = char === '/' && /^(?:|[=(:,!{[;?]|return|case|=>)$/.test(previous) ? regex.exec(source) : null;
      const raw = literal?.[0] ?? word.exec(source)?.[0] ?? char;
      i += raw.length;
      yield { raw, end: i };
      previous = raw;
    }
  }
}

function readFigures(tokens: Token[], start: number): [string, Figure][] {
  const figures: [string, Figure][] = [];
  let i = start + 1;
  while (tokens[i] && tokens[i].raw !== '}') {
    const key = tokens[i].value ?? tokens[i].raw;
    if (tokens[++i]?.raw !== ':') break;
    const value = tokens[++i];
    if (value?.raw === '{') {
      let svg: string | undefined;
      let caption: string | undefined;
      i++;
      while (tokens[i] && tokens[i].raw !== '}') {
        const field = tokens[i].value ?? tokens[i].raw;
        if (tokens[++i]?.raw !== ':') return figures;
        const value = tokens[++i]?.value;
        if (field === 'svg') svg = value;
        if (field === 'caption') caption = value;
        i++;
        if (tokens[i]?.raw === ',') i++;
        else if (tokens[i]?.raw !== '}') return figures;
      }
      i++;
      if (svg) figures.push([key, { svg, caption }]);
    } else {
      if (value?.value) figures.push([key, value.value]);
      i++;
    }
    if (tokens[i]?.raw === ',') i++;
    else if (tokens[i]?.raw !== '}') break;
  }
  return figures;
}

function escapeCaption(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function figureHtml(figure: Figure) {
  if (typeof figure === 'string' && !/^\s*<svg\b/i.test(figure)) return figure;
  const { svg, caption } = typeof figure === 'string' ? { svg: figure, caption: undefined } : figure;
  if (!svg) return;
  const label = caption ? '<div class="figure-caption">' + escapeCaption(caption) + '</div>' : '';
  return '<div class="figure-card"><div class="figure-svg">' + svg + '</div>' + label + '</div>';
}

function splitStem(text: string) {
  const source = text.replace(/\r\n?/g, '\n');
  const code = [...source.matchAll(fence)].map(([block]) => block);
  const prose = source.replace(fence, '').trim().split(/\n/);
  const startZh = prose.findIndex((line) => han.test(line.replace(/`[^`]*`/g, '')));
  if (startZh <= 0 || !/[a-z]{2,}(?:[ \t]+[a-z]{2,}){2}/i.test(prose.slice(0, startZh).join(' '))) return;
  const qEn = [prose.slice(0, startZh).join('\n').trim(), ...code].join('\n\n');
  const qZh = [prose.slice(startZh).join('\n').trim(), ...code].join('\n\n');
  return { qEn, qZh };
}

function localizeOptions(options?: QuestionOption[]) {
  return options?.map((option) => {
    if (option.textEn || option.textZh) return option;
    const text = option.text ?? '';
    const split = /^(.*?)\s*(?:[ \t]+\/[ \t]+|\r?\n)\s*(.+)$/s.exec(text);
    if (!split || !english.test(split[1]) || han.test(split[1]) || !han.test(split[2])) return option;
    return { ...option, textEn: split[1].trim(), textZh: split[2].trim() };
  });
}

export function hasPaperTranslations({ questions, passages }: Pick<SamplePaper, 'questions' | 'passages'>) {
  return questions.some(({ questionZh, qEn, qZh, options }) => Boolean(questionZh || (qEn && qZh)
    || options?.some(({ textZh }) => textZh)))
    || Object.values(passages ?? {}).some((passage) => typeof passage !== 'string' && Boolean(passage?.contentZh));
}

export function enrichPaperFromHtml(paper: SamplePaper, html?: string): SamplePaper {
  let data: PaperData | undefined;
  const figures = new Map<string, Figure>();
  let allTables: string | undefined;
  let table1: string | undefined;
  let figureInAnswer = false;
  for (const [, attributes, body] of (html ?? '').matchAll(scriptPattern)) {
    if (/\s+id\s*=\s*(?:"tpaper-data"|'tpaper-data'|tpaper-data(?=\s|$))/i.test(attributes)) {
      try {
        data = JSON.parse(body) as PaperData;
      } catch {
        // The API paper is still usable when embedded data is malformed.
      }
      continue;
    }

    const tokens = [...scan(body)];
    for (let i = 0; i < tokens.length; i++) {
      const { raw } = tokens[i];
      if (raw === 'const' && tokens[i + 2]?.raw === '=') {
        const name = tokens[i + 1]?.raw;
        const value = tokens[i + 3];
        if (name === 'FIGURES' && value?.raw === '{') {
          readFigures(tokens, i + 3).forEach(([key, figure]) => figures.set(key, figure));
        }
        if (name === 'TABLE1_HTML') table1 = value?.value;
        if (name === 'ALL_TABLES_HTML') allTables = value?.value;
      }
      if (!raw.startsWith('`')) continue;
      for (const match of raw.matchAll(/\$\{\s*figPart\s*\}/g)) {
        const preceding = raw.slice(0, match.index);
        const markers = [...preceding.matchAll(/\b(answer-pre|explanation-content|expl-body|q-text(?:-zh)?|question-text|question-stem)\b/g)];
        if (/^(?:answer-pre|explanation-content|expl-body)$/.test(markers.at(-1)?.[0] ?? '')) figureInAnswer = true;
      }
    }
  }
  for (const [key, figure] of Object.entries({ ...paper.figures, ...data?.figures })) {
    if (typeof figure === 'string' || typeof figure?.svg === 'string') figures.set(key, figure);
  }
  const visual = (id?: string) => {
    const figure = id && figures.get(id);
    return figure ? figureHtml(figure) : undefined;
  };
  const visuals = (values: (string | undefined)[]) => {
    const unique = [...new Set(values.filter((value): value is string => Boolean(value)))];
    return unique.length ? unique : undefined;
  };

  const source = Array.isArray(data?.questions) ? data.questions : [];
  const byId = new Map(source.filter((question) => question?.id != null).map((question) => [Number(question.id), question]));
  const questions = paper.questions?.length ? paper.questions : source.filter((question): question is Question =>
    Number.isFinite(question?.id) && typeof question.question === 'string'
    && typeof question.section === 'string' && typeof question.explanation === 'string'
    && Number.isFinite(question.points) && (typeof question.correctAnswer === 'string' || Array.isArray(question.correctAnswer))
    && (question.type === 'single-choice' || question.type === 'multiple-choice'
      || question.type === 'fill-blank' || question.type === 'long-answer'));
  const merged = questions.map((question, index) => {
    const extra = byId.get(Number(question.id)) ?? source[index];
    const original = question as SourceQuestion;
    const figure = visual(extra?.figure ?? original.figure);
    const stemVisualHtml = visuals([
      ...(question.stemVisualHtml ?? []), visual(extra?.stemFigure ?? original.stemFigure),
      figureInAnswer ? undefined : figure,
      (extra?.tables ?? original.tables) ? allTables : undefined,
      (extra?.refTable1 ?? original.refTable1) ? table1 : undefined,
    ]);
    const answerVisualHtml = visuals([
      ...(question.answerVisualHtml ?? []), visual(extra?.answerFigure ?? original.answerFigure), figureInAnswer ? figure : undefined,
    ]);
    const questionZh = extra?.questionZh ?? question.questionZh;
    let qEn = extra?.qEn ?? question.qEn;
    const qZh = extra?.qZh ?? question.qZh ?? (questionZh !== question.question ? questionZh : undefined);
    const code = extra?.code ?? question.code;
    let stem = question.question;
    const codeBody = typeof code === 'string' ? code : code?.body;
    if (codeBody && stem.trimEnd().endsWith(codeBody.trimEnd())) {
      stem = stem.trimEnd().slice(0, -codeBody.trimEnd().length).trimEnd();
    }
    const placeholder = /^[ \t]*\[Figure\s+\d+(?:\s*[：:]|\s+展示)[^\n]*\][ \t]*/im;
    if (stemVisualHtml?.some((part) => /<(?:svg|table)\b/i.test(part)) && (qEn || qZh)
      && ![qEn, qZh].some((text) => text && placeholder.test(text))) {
      stem = stem
        .replace(/^[ \t]*\[Figure\s+\d+\s+展示(?:内容|输出)\][ \t]*(?:\n(?![ \t]*\n)[^\n]*)*/gim, '')
        .replace(placeholder, '').trim();
    }
    if (questionZh && questionZh !== question.question) qEn ??= stem;

    const baseOptions = question.options ?? extra?.options;
    const options = baseOptions?.map((option, i) => {
      const translation = extra?.options?.find((item) => item.key === option.key) ?? extra?.options?.[i];
      const text = option.text ?? translation?.text ?? option.textEn ?? option.textZh ?? translation?.textEn ?? translation?.textZh ?? '';
      const textZh = translation?.textZh ?? option.textZh;
      return {
        ...option,
        text,
        textEn: translation?.textEn ?? option.textEn ?? (textZh && textZh !== text ? text : undefined),
        textZh,
      };
    });

    return {
      ...question, question: stem, questionZh, qEn, qZh, options, code, stemVisualHtml, answerVisualHtml,
      explEn: extra?.explEn ?? question.explEn,
      explZh: extra?.explZh ?? question.explZh,
      blanks: extra?.blanks ?? question.blanks,
      passageId: extra?.passageId ?? question.passageId,
      passageHighlights: extra?.passageHighlights ?? question.passageHighlights,
      presentation: extra?.presentation ?? question.presentation,
      annotations: extra?.annotations ?? question.annotations,
    };
  });
  const passages = data?.passages ? { ...paper.passages, ...data.passages } : paper.passages;
  for (const [id, passage] of Object.entries(data?.passages ?? {})) {
    const original = paper.passages?.[id];
    if (passages && typeof original === 'object' && original?.contentZh && typeof passage === 'object' && passage && !passage.contentZh) {
      passages[id] = { ...passage, contentZh: original.contentZh };
    }
  }
  const inline = merged.map((question) => question.qEn && question.qZh ? undefined : splitStem(question.question));
  // Legacy papers can store both translations directly in the question body.
  const translated = inline.length && inline.filter(Boolean).length * 2 >= inline.length
    ? merged.map((question, index) => ({
      ...question,
      qEn: question.qEn ?? inline[index]?.qEn,
      qZh: question.qZh ?? inline[index]?.qZh,
    }))
    : merged;
  const isBilingual = Boolean(paper.isBilingual || data?.isBilingual === true
    || hasPaperTranslations({ questions: translated, passages })
    || /data-bilingual\s*=\s*["']?true["']?/i.test(html ?? '')
    || /<body\b[^>]*\bdata-lang\s*=/i.test(html ?? ''));

  return {
    ...paper,
    titleEn: data?.titleEn ?? paper.titleEn,
    passages,
    isBilingual,
    questions: isBilingual ? merged.map((question, index) => ({
      ...question,
      qEn: question.qEn ?? inline[index]?.qEn,
      qZh: question.qZh ?? inline[index]?.qZh,
      options: localizeOptions(question.options),
    })) : merged,
  };
}
