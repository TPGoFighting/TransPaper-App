import { router } from 'expo-router';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';

import type { PaperPassage, Question, StudyAnnotationColor, SubjectiveGrade } from '@/api/tpaper';
import { DragSheet } from '@/components/motion/DragSheet';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import type { PaperLanguage } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';
import type { ThemeColors } from '@/theme/tokens';
import { scaleFontSize } from '@/theme/typography';

import { formatReferenceAnswer, parseExplanationSections, type ExplanationTone } from './explanation-layout';
import { MathRichText } from './MathContent';
import { hasInlineCode, parseNativeInline, splitRichCode } from './math-html';
import { keepSlashTermsTogether, PassageCard } from './PassageCard';
import { VisualBlock } from './VisualBlock';

type Props = {
  visible: boolean;
  onClose: () => void;
  question: Question;
  language: PaperLanguage;
  passage?: PaperPassage | string;
  grade?: SubjectiveGrade;
  score?: number;
  paperId?: string;
  paperTitle?: string;
};

function formatProse(text: string) {
  return parseNativeInline(text) === null || hasInlineCode(text) ? text : keepSlashTermsTogether(text);
}

const HANDWRITTEN_FONT = Platform.select({
  ios: 'Kaiti SC',
  android: 'serif',
  default: 'serif',
});

function annotationPalette(color: StudyAnnotationColor, colors: ThemeColors) {
  switch (color) {
    case 'orange':
      return { accent: colors.orange, fill: colors.orangeSoft, border: colors.orangeBorder, tag: colors.orangeText };
    case 'blue':
      return { accent: colors.blueAccent, fill: colors.blueSoft, border: colors.blueBorder, tag: colors.blueText };
    case 'red':
      return { accent: colors.red, fill: colors.redSoft, border: colors.redBorder, tag: colors.redText };
  }
}

function sectionPalette(tone: ExplanationTone, colors: ThemeColors) {
  switch (tone) {
    case 'blue':
      return { accent: colors.blueAccent, fill: colors.blueSoft, title: colors.blueText };
    case 'orange':
      return { accent: colors.orange, fill: colors.orangeSoft, title: colors.orangeText };
    case 'red':
      return { accent: colors.red, fill: colors.redSoft, title: colors.redText };
    case 'green':
      return { accent: colors.green, fill: colors.greenSoft, title: colors.greenText };
    case 'neutral':
      return { accent: colors.border, fill: colors.surfaceSubtle, title: colors.ink };
  }
}

export function ExplanationSheet({ visible, onClose, question, language, passage, grade, score, paperId, paperTitle }: Props) {
  const { colors, fontScale, appFontFamily } = useTheme();
  if (!visible) return null;

  const {
    annotations, answerUnconfirmed, answerVisualHtml,
    explanation, explEn, explZh, passageHighlights, points,
  } = question;
  const reference = formatReferenceAnswer(question);
  const english = explEn?.trim();
  const chinese = explZh?.trim();
  const original = explanation?.trim();
  const analysis = language === 'en' ? english || original || chinese
    : language === 'zh' ? chinese || original || english
    : [...new Set([english || original, chinese || original].filter(Boolean))].join('\n\n');
  const sections = parseExplanationSections(analysis ?? '');
  const structuredSections = sections.some((section) => Boolean(section.title));
  const paragraphs = analysis && parseNativeInline(analysis) !== null
    ? analysis.split(/\r?\n(?:[^\S\r\n]*\r?\n)+/)
    : [analysis];
  const proseStyle = {
    color: colors.ink,
    fontSize: scaleFontSize(13.5, fontScale),
    lineHeight: scaleFontSize(21.5, fontScale),
    ...(appFontFamily ? { fontFamily: appFontFamily } : undefined),
  };
  const handwrittenStyle = [
    proseStyle,
    {
      fontFamily: HANDWRITTEN_FONT,
      fontStyle: 'italic' as const,
      fontSize: scaleFontSize(14, fontScale),
    },
  ];
  const referenceIsCode = splitRichCode(reference).some((part) => part.type === 'block');
  const compactReference = answerUnconfirmed || (!referenceIsCode && reference.length <= 32 && !reference.includes('\n') && parseNativeInline(reference) !== null);

  return (
    <DragSheet visible={visible} onClose={onClose} title="答案解析" allowExpand={true} showCloseButton={true}>
      <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={styles.content}>
        {(answerUnconfirmed || !!reference) && (
          <Card className={compactReference
            ? 'flex-row items-center justify-between gap-2 border-orange-border bg-orange-soft px-3 py-2.5'
            : 'gap-2 border-orange-border bg-orange-soft px-3 py-2.5'}>
            <CardTitle className="shrink-0 text-sm">参考答案</CardTitle>
            {answerUnconfirmed ? <Text className="shrink text-right text-sm text-text-secondary">待核对（原卷缺少作答依据）</Text>
              : referenceIsCode ? <MathRichText interactive style={proseStyle} text={reference} />
              : <MathRichText interactive
                style={[proseStyle, compactReference && styles.reference, { color: colors.orangeText }]}
                text={formatProse(reference)} />}
          </Card>
        )}
        {(grade || score !== undefined) && (
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle>{grade ? 'AI 批改' : '答题得分'}</CardTitle>
              <Badge variant={(score ?? grade?.score ?? 0) >= points ? 'green' : 'red'}>
                <Text>{score ?? grade?.score} / {points} 分</Text>
              </Badge>
            </CardHeader>
            {grade && (
              <CardContent className="gap-3">
                {!!grade.feedback && <MathRichText interactive style={proseStyle} text={formatProse(grade.feedback)} />}
                {!!grade.missingPoints.length && (
                  <View className="gap-1">
                    <Text className="font-semibold">遗漏知识点</Text>
                    {grade.missingPoints.map((point, index) => (
                      <MathRichText key={index} interactive style={proseStyle} text={formatProse(point)} />
                    ))}
                  </View>
                )}
              </CardContent>
            )}
          </Card>
        )}
        {!!annotations?.length && (
          <View style={styles.annotationsGroup}>
            {annotations.map((note, index) => {
              const palette = annotationPalette(note.color, colors);
              const prefix = /^\s*(?:【([^】\n]+)】|\*\*([^*\n]+)\*\*|([^：:\n]+)[：:])\s*[：:]?\s*/.exec(note.text);
              const body = prefix && (prefix[1] ?? prefix[2] ?? prefix[3]).trim() === note.label.trim()
                ? note.text.slice(prefix[0].length)
                : note.text;
              const containsCode = hasInlineCode(body) || splitRichCode(body).some((part) => part.type === 'block');
              return (
                <View
                  key={`${note.color}-${index}`}
                  style={[
                    styles.annotationCard,
                    { backgroundColor: palette.fill, borderColor: palette.border, borderLeftColor: palette.accent },
                  ]}>
                  <View style={[styles.annotationTag, { backgroundColor: colors.canvas }]}>
                    <Text style={[styles.annotationTagText, { color: palette.tag }]}>{note.label}</Text>
                  </View>
                  {!!body && <MathRichText interactive style={containsCode ? proseStyle : handwrittenStyle} text={formatProse(body)} />}
                </View>
              );
            })}
          </View>
        )}
        {!!analysis && (
          <Card className="gap-2 p-3">
            <CardHeader><CardTitle className="text-sm">题目解析</CardTitle></CardHeader>
            <CardContent className="gap-2.5">
              {structuredSections
                ? sections.map((section, index) => {
                    const palette = sectionPalette(section.tone, colors);
                    return (
                      <View
                        key={`${section.title ?? 'section'}-${index}`}
                        style={[
                          styles.sectionBlock,
                          { borderLeftColor: palette.accent, backgroundColor: section.tone === 'neutral' ? 'transparent' : colors.surfaceSubtle },
                        ]}>
                        {!!section.title && (
                          <View style={[styles.sectionPill, { backgroundColor: palette.fill }]}>
                            <Text style={[styles.sectionTitle, { color: palette.title }]}>{section.title}</Text>
                          </View>
                        )}
                        {!!section.body && (
                          <MathRichText interactive style={proseStyle} text={formatProse(section.body)} />
                        )}
                      </View>
                    );
                  })
                : paragraphs.map((paragraph, index) => paragraph && (
                    <MathRichText key={index} interactive style={proseStyle} text={formatProse(paragraph)} />
                  ))}
            </CardContent>
          </Card>
        )}
        {!answerUnconfirmed && answerVisualHtml?.map((html, index) => <VisualBlock key={index} html={html} />)}
        {passage !== undefined && !!passageHighlights?.length && (
          <PassageCard passage={passage} highlights={passageHighlights} mode="annotated" language={language} />
        )}
        <View style={styles.reportRow}>
          <Button
            variant="ghost"
            size="sm"
            className="self-center rounded-full px-3"
            onPress={() => {
              onClose();
              router.push({
                pathname: '/feedback',
                params: {
                  ...(paperId ? { paperId } : {}),
                  ...(paperTitle ? { paperTitle } : {}),
                  questionId: String(question.id),
                },
              });
            }}>
            <Text className="text-xs text-text-secondary">题目纠错</Text>
          </Button>
        </View>
      </ScrollView>
    </DragSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 20, gap: 12 },
  annotationsGroup: { gap: 8 },
  annotationCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 3.5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 5,
  },
  annotationTag: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  annotationTagText: { fontSize: 11.5, fontWeight: '700' },
  sectionBlock: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingLeft: 10,
    paddingRight: 8,
    paddingVertical: 8,
    gap: 5,
  },
  sectionPill: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  sectionTitle: { fontSize: 12, fontWeight: '700' },
  reference: { flexShrink: 1, textAlign: 'right', fontWeight: '700' },
  reportRow: { paddingTop: 4, alignItems: 'center' },
});
