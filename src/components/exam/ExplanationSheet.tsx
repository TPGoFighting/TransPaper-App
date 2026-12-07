import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import type { PaperPassage, Question, StudyAnnotationColor, SubjectiveGrade } from '@/api/tpaper';
import { DragSheet } from '@/components/motion/DragSheet';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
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

function annotationHairline(color: StudyAnnotationColor, colors: ThemeColors) {
  if (color === 'red') return colors.red;
  return colors.ink;
}

function sectionHairline(tone: ExplanationTone, colors: ThemeColors) {
  if (tone === 'red') return colors.red;
  if (tone === 'green') return colors.green;
  return colors.border;
}

export function ExplanationSheet({ visible, onClose, question, language, passage, grade, score, paperId, paperTitle }: Props) {
  const { colors, fontScale, appFontFamily } = useTheme();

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
    fontSize: scaleFontSize(14, fontScale),
    lineHeight: scaleFontSize(22, fontScale),
    ...(appFontFamily ? { fontFamily: appFontFamily } : undefined),
  };

  const referenceIsCode = splitRichCode(reference).some((part) => part.type === 'block');
  const compactReference = answerUnconfirmed || (!referenceIsCode && reference.length <= 32 && !reference.includes('\n') && parseNativeInline(reference) !== null);
  const hasAnswerBlock = answerUnconfirmed || !!reference;
  const hasGradeBlock = Boolean(grade || score !== undefined);
  const effectiveScore = score ?? grade?.score ?? 0;

  return (
    <DragSheet visible={visible} onClose={onClose} title="答案解析" allowExpand showCloseButton>
      <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={styles.content}>
        {hasAnswerBlock && (
          <View
            style={[
              styles.answerBlock,
              compactReference && styles.answerBlockCompact,
              {
                backgroundColor: colors.surfaceSubtle,
                borderLeftColor: colors.ink,
              },
            ]}>
            <Text style={[styles.sectionEyebrow, { color: colors.textSecondary }]}>参考答案</Text>
            {answerUnconfirmed ? (
              <Text className="shrink text-right text-sm text-text-secondary">待核对（原卷缺少作答依据）</Text>
            ) : referenceIsCode ? (
              <MathRichText interactive style={proseStyle} text={reference} />
            ) : (
              <MathRichText
                interactive
                style={[
                  proseStyle,
                  styles.referenceValue,
                  compactReference && styles.referenceCompact,
                  { color: colors.ink },
                ]}
                text={formatProse(reference)}
              />
            )}
          </View>
        )}

        {hasGradeBlock && (
          <View style={[styles.blockSection, { borderTopColor: colors.border }]}>
            <View style={styles.gradeHeader}>
              <Text style={[styles.sectionHeading, { color: colors.ink }]}>{grade ? 'AI 批改' : '答题得分'}</Text>
              <Badge variant={effectiveScore >= points ? 'green' : 'red'} className="rounded-full">
                <Text className="tabular-nums">{score ?? grade?.score} / {points} 分</Text>
              </Badge>
            </View>
            {grade && (
              <View style={styles.gradeBody}>
                {!!grade.feedback && <MathRichText interactive style={proseStyle} text={formatProse(grade.feedback)} />}
                {!!grade.missingPoints.length && (
                  <View style={[styles.hairlineSection, { borderLeftColor: colors.red }]}>
                    <Text style={[styles.subHeading, { color: colors.ink }]}>遗漏知识点</Text>
                    {grade.missingPoints.map((point, index) => (
                      <MathRichText key={index} interactive style={proseStyle} text={formatProse(point)} />
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {!!annotations?.length && (
          <View style={styles.annotationsGroup}>
            {annotations.map((note, index) => {
              const hairline = annotationHairline(note.color, colors);
              const prefix = /^\s*(?:【([^】\n]+)】|\*\*([^*\n]+)\*\*|([^：:\n]+)[：:])\s*[：:]?\s*/.exec(note.text);
              const body = prefix && (prefix[1] ?? prefix[2] ?? prefix[3]).trim() === note.label.trim()
                ? note.text.slice(prefix[0].length)
                : note.text;
              return (
                <View
                  key={`${note.color}-${index}`}
                  style={[
                    styles.hairlineSection,
                    styles.annotationBlock,
                    { backgroundColor: colors.surfaceSubtle, borderLeftColor: hairline },
                  ]}>
                  <Text style={[styles.annotationLabel, { color: note.color === 'red' ? colors.redText : colors.textSecondary }]}>
                    {note.label}
                  </Text>
                  {!!body && <MathRichText interactive style={proseStyle} text={formatProse(body)} />}
                </View>
              );
            })}
          </View>
        )}

        {!!analysis && (
          <View style={[styles.blockSection, (hasAnswerBlock || hasGradeBlock || !!annotations?.length) && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 16 }]}>
            <Text style={[styles.sectionEyebrow, { color: colors.textSecondary }]}>题目解析</Text>
            <View style={styles.analysisBody}>
              {structuredSections
                ? sections.map((section, index) => {
                    const hairline = sectionHairline(section.tone, colors);
                    return (
                      <View
                        key={`${section.title ?? 'section'}-${index}`}
                        style={[styles.hairlineSection, { borderLeftColor: hairline }]}>
                        {!!section.title && (
                          <Text style={[styles.subHeading, { color: section.tone === 'red' ? colors.redText : colors.ink }]}>
                            {section.title}
                          </Text>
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
            </View>
          </View>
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
              void Haptics.selectionAsync().catch(() => {});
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
  content: { paddingHorizontal: 24, paddingTop: 6, paddingBottom: 28, gap: 18 },
  answerBlock: {
    borderLeftWidth: 2,
    borderRadius: 12,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  answerBlockCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionEyebrow: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  subHeading: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  referenceValue: {
    fontWeight: '700',
  },
  referenceCompact: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 16,
  },
  blockSection: {
    gap: 10,
  },
  gradeHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  gradeBody: {
    gap: 12,
  },
  annotationsGroup: {
    gap: 10,
  },
  annotationBlock: {
    borderRadius: 10,
    borderCurve: 'continuous',
    paddingVertical: 10,
    paddingRight: 12,
  },
  annotationLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  analysisBody: {
    gap: 14,
  },
  hairlineSection: {
    borderLeftWidth: 2,
    paddingLeft: 12,
    gap: 5,
  },
  reportRow: { paddingTop: 4, alignItems: 'center' },
});
