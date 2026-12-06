import type { PassageHighlight } from '../../api/tpaper';

type Excerpt = {
  text: string;
  marks: { start: number; end: number; color: PassageHighlight['color'] }[];
  notes: PassageHighlight[];
};

export function matchPassageHighlights(content: string, highlights: PassageHighlight[], contextLines?: number): Excerpt[] {
  const matches = highlights.map((highlight) => {
    const quote = highlight.quote.trim();
    const exact = quote ? content.indexOf(quote) : -1;
    // Match relaxed whitespace directly against the source to preserve its offsets.
    const relaxed = exact < 0 && quote
      ? new RegExp(quote.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'iu').exec(content)
      : null;
    const start = relaxed?.index ?? exact;
    return { highlight, quote, start, end: start + (relaxed?.[0].length ?? quote.length) };
  });
  const ranges: { start: number; end: number }[] = [];
  if (contextLines === undefined) {
    let offset = 0;
    for (const part of content.split(/\r?\n(?:[^\S\r\n]*\r?\n)+/)) {
      const text = part.trim();
      if (!text) continue;
      const start = content.indexOf(text, offset);
      offset = start + text.length;
      ranges.push({ start, end: offset });
    }
  } else {
    const lineStarts = [0, ...Array.from(content.matchAll(/\r?\n/g), (match) => match.index + match[0].length)];
    const lineAt = (offset: number) => lineStarts.findLastIndex((start) => start <= offset);
    for (const { start, end } of matches.filter((match) => match.start >= 0).sort((a, b) => a.start - b.start)) {
      const from = lineStarts[Math.max(0, lineAt(start) - contextLines)];
      const to = lineStarts[lineAt(end - 1) + contextLines + 1] ?? content.length;
      const last = ranges.at(-1);
      if (last && from <= last.end) last.end = Math.max(last.end, to);
      else ranges.push({ start: from, end: to });
    }
  }

  const paragraphs = ranges.map(({ start, end }) => {
    const excerpt: Excerpt = { text: content.slice(start, end).replace(/\r?\n$/, ''), marks: [], notes: [] };
    return { start, end: start + excerpt.text.length, excerpt };
  });
  const unmatched: Excerpt[] = [];
  for (const { highlight, quote, start, end } of matches) {
    let last: Excerpt | undefined;
    if (start >= 0) {
      for (const paragraph of paragraphs) {
        if (end <= paragraph.start || start >= paragraph.end) continue;
        last = paragraph.excerpt;
        last.marks.push({
          start: Math.max(start, paragraph.start) - paragraph.start,
          end: Math.min(end, paragraph.end) - paragraph.start,
          color: highlight.color,
        });
      }
    }
    if (last) {
      last.notes.push(highlight);
    } else {
      unmatched.push({
        text: quote,
        marks: quote ? [{ start: 0, end: quote.length, color: highlight.color }] : [],
        notes: [highlight],
      });
    }
  }
  return paragraphs.flatMap(({ excerpt }) => excerpt.marks.length ? [excerpt] : []).concat(unmatched);
}
