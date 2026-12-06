import type { Question } from '../../api/tpaper';

export type ExplanationTone = 'blue' | 'orange' | 'red' | 'green' | 'neutral';

export interface ExplanationSection {
  title?: string;
  tone: ExplanationTone;
  body: string;
}

function visibleOptionLength(text: string): number {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\\[a-zA-Z]+/g, 'x')
    .replace(/[$^{}\s]/g, '')
    .length;
}

export function shouldUseTwoColumnOptions(
  question: Question,
  isBilingual: boolean,
  lang: 'en' | 'zh' | 'bi',
): boolean {
  const options = question.options;
  if (!options || options.length < 2 || options.length > 6) return false;
  if (question.presentation?.optionColumns === 1) return false;
  if (isBilingual && lang === 'bi' && options.some((opt) => Boolean(opt.textZh?.trim()))) return false;
  const visibleOptions = options.map((option) => !isBilingual ? option.text
    : lang === 'zh' ? option.textZh || option.text : option.textEn || option.text);
  if (visibleOptions.some((text) => /[\r\n]|\x60{3}/.test(text ?? ''))) return false;
  const maxLen = Math.max(...visibleOptions.map((text) => visibleOptionLength(text ?? '')));
  if (question.presentation?.optionColumns === 2) return maxLen <= 16;
  return options.length <= 4 && maxLen <= 12;
}

export function formatReferenceAnswer({ answerUnconfirmed, correctAnswer, blanks, type }: Pick<
  Question, 'answerUnconfirmed' | 'correctAnswer' | 'blanks' | 'type'
>): string {
  if (answerUnconfirmed) return '';
  const parts = [correctAnswer].flat();
  const paragraphs = type !== 'single-choice' && type !== 'multiple-choice'
    && parts.some((part) => part.length > 16 || /[\r\n]|\x60{3}/.test(part));
  return parts.join(paragraphs ? '\n\n' : '、') || blanks?.map(
    (blank, index) => (blank.label?.trim() || '第 ' + (index + 1) + ' 空') + '：'
      + (blank.display || blank.accepted?.join(' / ') || ''),
  ).join('\n') || '';
}

function toneForHeading(title: string): ExplanationTone {
  if (/知识|考点|要素|条件|定理|依据/.test(title)) return 'blue';
  if (/思路|推理|解答|推导|过程|步骤|方法/.test(title)) return 'orange';
  if (/错误|陷阱|警示|易错|注意|提示|避坑/.test(title)) return 'red';
  if (/结论|答案|总结/.test(title)) return 'green';
  return 'neutral';
}

const SECTION_HEADER_PATTERN = /(?:^|\n)\s*【([^】\n]{1,18})】\s*/g;

export function parseExplanationSections(text: string): ExplanationSection[] {
  const source = text.trim();
  if (!source) return [];
  if (/^\s*```/.test(source)) return [{ tone: 'neutral', body: source }];

  const matches = [...source.matchAll(SECTION_HEADER_PATTERN)];
  if (!matches.length) return [{ tone: 'neutral', body: source }];

  const sections: ExplanationSection[] = [];
  const lead = source.slice(0, matches[0].index).trim();
  if (lead) {
    sections.push({ tone: 'neutral', body: lead });
  }
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const title = match[1].trim();
    const start = (match.index ?? 0) + match[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : source.length;
    const body = source.slice(start, end).trim();
    if (!body && !title) continue;
    sections.push({ title, tone: toneForHeading(title), body });
  }
  return sections.length ? sections : [{ tone: 'neutral', body: source }];
}
