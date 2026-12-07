import * as Haptics from 'expo-haptics';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { Fragment, memo, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { PaperPassage, PassageHighlight } from '@/api/tpaper';
import { PressableScale } from '@/components/motion/PressableScale';
import type { PaperLanguage } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import { scaleFontSize } from '@/theme/typography';

import { MathRichText } from './MathContent';
import { splitRichCode } from './math-html';
import { matchPassageHighlights } from './passage-highlights';
import { CodeCard } from './VisualBlock';

type Props = {
  passage: PaperPassage | string;
  highlights?: PassageHighlight[];
  language?: PaperLanguage;
  mode: 'stem' | 'annotated';
  expanded?: boolean;
  onToggleExpand?: () => void;
  defaultExpanded?: boolean;
  compactCode?: boolean;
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
  passage, highlights, mode, language = 'bi', expanded, onToggleExpand, defaultExpanded = false, compactCode = true,
}: Props) {
  const { colors, isDark, fontScale, appFontFamily } = useTheme();
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const [fullOriginal, setFullOriginal] = useState(false);
  const isExpanded = expanded ?? internalExpanded;
  const handleToggle = () => {
    void Haptics.selectionAsync().catch(() => {});
    if (onToggleExpand) onToggleExpand();
    else setInternalExpanded((open) => !open);
  };
  const original = typeof passage === 'string' ? passage : passage.content;
  const chinese = typeof passage === 'string' ? undefined : passage.contentZh?.trim();
  const content = language === 'zh' && chinese ? chinese : original;
  const translation = language === 'bi' && chinese !== original.trim() ? chinese : undefined;
  const originalHasCode = splitRichCode(original).some((part) => part.type === 'block');
  const contentHasCode = content === original ? originalHasCode : splitRichCode(content).some((part) => part.type === 'block');
  const translationHasCode = translation !== undefined && splitRichCode(translation).some((part) => part.type === 'block');
  const excerpts = useMemo(() => mode === 'annotated'
    ? matchPassageHighlights(content, highlights ?? [], contentHasCode ? 2 : undefined)
    : [], [content, contentHasCode, highlights, mode]);
  const title = typeof passage === 'string' ? undefined : passage.title;
  const cardStyle = [styles.card, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }];
  const headingStyle = [styles.heading, { color: colors.ink, fontSize: scaleFontSize(13, fontScale) }];
  const textStyle = [
    styles.passage,
    {
      color: colors.ink,
      fontSize: scaleFontSize(13.5, fontScale),
      lineHeight: scaleFontSize(21, fontScale),
      ...(appFontFamily ? { fontFamily: appFontFamily } : undefined),
    },
  ];
  const noteStyle = {
    color: colors.ink,
    fontSize: scaleFontSize(13, fontScale),
    lineHeight: scaleFontSize(19.5, fontScale),
    ...(appFontFamily ? { fontFamily: appFontFamily } : undefined),
  };

  function renderReading(body: string, hasCode: boolean, secondary = false) {
    const style = [textStyle, secondary && { color: colors.textSecondary }];
    if (!hasCode) return <Text selectable style={style}>{keepSlashTermsTogether(body)}</Text>;
    return <MathRichText interactive style={style} text={body} />;
  }

  if (mode === 'stem') {
    const Chevron = isExpanded ? ChevronDown : ChevronRight;
    const bounded = compactCode && (defaultExpanded || contentHasCode || translationHasCode);
    const reading = (
      <View style={styles.readingBody}>
        {renderReading(content, contentHasCode)}
        {!!translation && renderReading(translation, translationHasCode, true)}
      </View>
    );
    return (
      <View style={cardStyle}>
        <PressableScale onPress={handleToggle} aria-expanded={isExpanded} style={styles.toggle}>
          <View style={styles.labels}>
            <Text style={headingStyle}>阅读原文</Text>
            {!!title && <Text style={[styles.title, { color: colors.textSecondary }]}>{title}</Text>}
          </View>
          <Chevron size={16} color={colors.textSecondary} accessible={false} />
        </PressableScale>
        {isExpanded && (
          <View style={[styles.reading, { borderColor: colors.border }]}>
            {bounded ? <ScrollView nestedScrollEnabled style={styles.codeViewport}>{reading}</ScrollView> : reading}
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={[...cardStyle, styles.annotated]}>
      <Text accessibilityRole="header" style={headingStyle}>原文批注</Text>
      {!contentHasCode && language === 'zh' && !!chinese && !excerpts.some(({ text }) => text && chinese.includes(text)) && (
        renderReading(content, false)
      )}
      {excerpts.map(({ text, marks, notes }, index) => {
        let cursor = 0;
        const orderedMarks = [...marks].sort((a, b) => a.start - b.start);
        const markedText = !contentHasCode && orderedMarks.map(({ start, end, color }, i) => {
          if (end <= cursor) return null;
          const before = text.slice(cursor, Math.max(start, cursor));
          const marked = text.slice(Math.max(start, cursor), end);
          cursor = end;
          const marker = markerColors[color ?? 'yellow'];
          return (
            <Fragment key={i}>
              {keepSlashTermsTogether(before)}
              <Text style={{
                backgroundColor: marker.fill + (isDark ? '38' : '99'),
                textDecorationLine: 'underline',
                textDecorationColor: isDark ? marker.darkLine : marker.lightLine,
              }}>{keepSlashTermsTogether(marked)}</Text>
            </Fragment>
          );
        });
        return (
          <View key={index} style={styles.excerpt}>
            {!!text && (contentHasCode ? (
              <CodeCard
                code={text}
                showAction={false}
                marks={orderedMarks.map(({ start, end, color }) => ({
                  start,
                  end,
                  backgroundColor: markerColors[color ?? 'yellow'].fill + (isDark ? '38' : '99'),
                }))}
              />
            ) : (
              <Text selectable style={textStyle}>{markedText}{keepSlashTermsTogether(text.slice(cursor))}</Text>
            ))}
            {notes.map(({ tag, note, color = 'yellow' }, i) => (
              <View key={i} style={styles.annotation}>
                <View style={[styles.dot, { backgroundColor: markerColors[color].fill, borderColor: markerColors[color].lightLine }]} />
                <View style={styles.annotationText}>
                  {!!tag && (
                    <Text style={[styles.tag, { color: colors.ink, backgroundColor: colors.surface, borderColor: colors.border }]}>
                      {tag}
                    </Text>
                  )}
                  <MathRichText interactive style={noteStyle} text={note} />
                </View>
              </View>
            ))}
          </View>
        );
      })}
      {contentHasCode && (
        <>
          <PressableScale
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              setFullOriginal((open) => !open);
            }}
            accessibilityRole="button"
            aria-expanded={fullOriginal}
            style={styles.fullOriginal}>
            <Text style={[headingStyle, { color: colors.ink }]}>{fullOriginal ? '收起完整原文' : '展开完整原文'}</Text>
            {fullOriginal ? <ChevronDown size={16} color={colors.textSecondary} /> : <ChevronRight size={16} color={colors.textSecondary} />}
          </PressableScale>
          {fullOriginal && (compactCode
            ? <ScrollView nestedScrollEnabled style={styles.codeViewport}>{renderReading(content, true)}</ScrollView>
            : renderReading(content, true))}
        </>
      )}
      {!!translation && (translationHasCode && compactCode
        ? <ScrollView nestedScrollEnabled style={styles.codeViewport}>{renderReading(translation, true, true)}</ScrollView>
        : renderReading(translation, translationHasCode, true))}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, borderCurve: 'continuous' },
  toggle: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  labels: { flex: 1 },
  heading: { fontSize: 13.5, fontWeight: '600', lineHeight: 18 },
  title: { fontSize: 12.5, lineHeight: 18 },
  reading: { borderTopWidth: StyleSheet.hairlineWidth, padding: 12 },
  readingBody: { gap: 8 },
  codeViewport: { maxHeight: 260, flexGrow: 0 },
  passage: {
    fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }),
    fontSize: 14,
    lineHeight: 21,
  },
  annotated: { padding: 12, gap: 10 },
  excerpt: { gap: 8 },
  annotation: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  annotationText: { flex: 1, minWidth: 0, gap: 4 },
  dot: { width: 7, height: 7, marginTop: 6, borderRadius: 3.5, borderWidth: StyleSheet.hairlineWidth },
  fullOriginal: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 4 },
  tag: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 2,
    fontSize: 11.5,
    fontWeight: '600',
  },
});
