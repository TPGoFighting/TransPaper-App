import type { PassageHighlight } from '../../api/tpaper';

type Excerpt = {
  text: string;
  marks: { start: number; end: number; color: PassageHighlight['color'] }[];
  notes: PassageHighlight[];
};

export function matchPassageHighlights(content: string, highlights: PassageHighlight[]): Excerpt[] {
  const paragraphs = [];
  let offset = 0;
  for (const part of content.split(/\r?\n(?:[^\S\r\n]*\r?\n)+/)) {
    const text = part.trim();
    if (!text) continue;
    const start = content.indexOf(text, offset);
    offset = start + text.length;
    const excerpt: Excerpt = { text, marks: [], notes: [] };
    paragraphs.push({ start, end: offset, excerpt });
  }

  const unmatched: Excerpt[] = [];
  for (const highlight of highlights) {
    const quote = highlight.quote.trim();
    const exact = quote ? content.indexOf(quote) : -1;
    // Match relaxed whitespace directly against the source to preserve its offsets.
    const relaxed = exact < 0 && quote
      ? new RegExp(quote.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'iu').exec(content)
      : null;
    const start = relaxed?.index ?? exact;
    const end = start + (relaxed?.[0].length ?? quote.length);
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
