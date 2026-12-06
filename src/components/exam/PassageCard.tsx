import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { Fragment, memo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import type { PaperPassage, PassageHighlight } from '@/api/tpaper';
import { PressableScale } from '@/components/motion/PressableScale';
import type { PaperLanguage } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { scaleFontSize } from '@/theme/typography';

import { matchPassageHighlights } from './passage-highlights';

type Props = {
  passage: PaperPassage | string;
  highlights?: PassageHighlight[];
  language?: PaperLanguage;
  mode: 'stem' | 'annotated';
  expanded?: boolean;
  onToggleExpand?: () => void;
};

const markerColors = {
  yellow: { fill: '#FEF08A', lightLine: '#A16207', darkLine: '#FDE047' },
  cyan: { fill: '#A5F3FC', lightLine: '#0E7490', darkLine: '#67E8F9' },
  pink: { fill: '#FBCFE8', lightLine: '#BE185D', darkLine: '#F9A8D4' },
  green: { fill: '#BBF7D0', lightLine: '#15803D', darkLine: '#86EFAC' },
};

export function keepSlashTermsTogether(text: string) {
  return text.replace(/\b[A-Za-z0-9_.+-]+(?:\/[A-Za-z0-9_.+-]+)+\b/g, (word) =>
    word.length <= 24 ? word.replaceAll('/', '\u2060/\u2060') : word);
}

export const PassageCard = memo(function PassageCard({
  passage, highlights, mode, language = 'bi', expanded, onToggleExpand,
}: Props) {
  const { colors, isDark, fontScale, appFontFamily } = useTheme();
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isExpanded = expanded ?? internalExpanded;
  const handleToggle = onToggleExpand ?? (() => setInternalExpanded((open) => !open));
  const original = typeof passage === 'string' ? passage : passage.content;
  const chinese = typeof passage === 'string' ? undefined : passage.contentZh?.trim();
  const content = language === 'zh' && chinese ? chinese : original;
  const translation = language === 'bi' && chinese !== original.trim() ? chinese : undefined;
  const title = typeof passage === 'string' ? undefined : passage.title;
  const cardStyle = [styles.card, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }];
  const headingStyle = [styles.heading, { color: colors.ink, fontSize: scaleFontSize(13, fontScale) }];
  const textStyle = [
    styles.passage,
    {
      color: colors.ink,
      fontSize: scaleFontSize(13, fontScale),
      lineHeight: scaleFontSize(20, fontScale),
      ...(appFontFamily ? { fontFamily: appFontFamily } : undefined),
    },
  ];

  if (mode === 'stem') {
    const Chevron = isExpanded ? ChevronDown : ChevronRight;
    return (
      <View style={cardStyle}>
        <PressableScale onPress={handleToggle} accessibilityState={{ expanded: isExpanded }}
          style={styles.toggle}>
          <View style={styles.labels}>
            <Text style={headingStyle}>阅读原文</Text>
            {!!title && <Text style={[styles.title, { color: colors.textSecondary }]}>{title}</Text>}
          </View>
          <Chevron size={16} color={colors.textSecondary} accessible={false} />
        </PressableScale>
        {isExpanded && (
          <View style={[styles.reading, { borderColor: colors.border }]}>
            <Text style={textStyle}>{keepSlashTermsTogether(content)}</Text>
            {!!translation && <Text style={[styles.passage, { color: colors.textSecondary }]}>{keepSlashTermsTogether(translation)}</Text>}
          </View>
        )}
      </View>
    );
  }

  const ink = isDark ? '#93C5FD' : '#1D4ED8';
  const excerpts = matchPassageHighlights(content, highlights ?? []);
  return (
    <View style={[...cardStyle, styles.annotated]}>
      <Text accessibilityRole="header" style={headingStyle}>原文批注</Text>
      {language === 'zh' && !!chinese && !excerpts.some(({ text }) => text && chinese.includes(text)) && (
        <Text style={textStyle}>{keepSlashTermsTogether(content)}</Text>
      )}
      {excerpts.map(({ text, marks, notes }, index) => {
        let cursor = 0;
        const markedText = marks.sort((a, b) => a.start - b.start).map(({ start, end, color }, i) => {
          if (end <= cursor) return null;
          const before = text.slice(cursor, Math.max(start, cursor));
          const marked = text.slice(Math.max(start, cursor), end);
          cursor = end;
          const marker = markerColors[color ?? 'yellow'];
          return (
            <Fragment key={i}>
              {keepSlashTermsTogether(before)}
              <Text style={{
                backgroundColor: marker.fill + (isDark ? '45' : 'B3'),
                textDecorationLine: 'underline',
                textDecorationColor: isDark ? marker.darkLine : marker.lightLine,
              }}>{keepSlashTermsTogether(marked)}</Text>
            </Fragment>
          );
        });
        return (
          <View key={index} style={styles.excerpt}>
            {!!text && <Text style={textStyle}>{markedText}{keepSlashTermsTogether(text.slice(cursor))}</Text>}
            {notes.map(({ tag, note }, i) => (
              <View key={i} style={[styles.annotation, { borderColor: colors.blueBorder }]}>
                {!!tag && (
                  <Text style={[styles.tag, { color: ink, backgroundColor: colors.blueSurface }]}>{tag}</Text>
                )}
                <Text style={[styles.note, { color: ink, fontSize: scaleFontSize(13, fontScale), lineHeight: scaleFontSize(19, fontScale) }]}>{keepSlashTermsTogether(note)}</Text>
              </View>
            ))}
          </View>
        );
      })}
      {!!translation && <Text style={[styles.passage, { color: colors.textSecondary }]}>{keepSlashTermsTogether(translation)}</Text>}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12 },
  toggle: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 6 },
  labels: { flex: 1 },
  heading: { fontSize: 14, fontWeight: '700', lineHeight: 18 },
  title: { fontSize: 13, lineHeight: 18 },
  reading: { borderTopWidth: 1, padding: 10, gap: 8 },
  passage: {
    fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }),
    fontSize: 14,
    lineHeight: 20,
  },
  annotated: { padding: 10, gap: 8 },
  excerpt: { gap: 6 },
  annotation: { borderLeftWidth: 2, paddingLeft: 8, gap: 4 },
  tag: {
    alignSelf: 'flex-start', borderRadius: 10, overflow: 'hidden',
    paddingHorizontal: 8, paddingVertical: 2, fontSize: 12, fontWeight: '600',
  },
  note: {
    fontFamily: Platform.select({ ios: 'Georgia', android: 'cursive', web: 'cursive', default: 'serif' }),
    fontStyle: 'italic',
    fontSize: 14,
    lineHeight: 20,
  },
});
