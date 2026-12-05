import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import type { PaperPassage, Question, SubjectiveGrade } from '@/api/tpaper';
import { DragSheet } from '@/components/motion/DragSheet';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import type { PaperLanguage } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

import { MathRichText } from './MathContent';
import { isLikelyCodeBlock, parseNativeInline } from './math-html';
import { keepSlashTermsTogether, PassageCard } from './PassageCard';
import { CodeCard, VisualBlock } from './VisualBlock';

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
  return parseNativeInline(text) === null ? text : keepSlashTermsTogether(text);
}

export function ExplanationSheet({ visible, onClose, question, language, passage, grade, score, paperId, paperTitle }: Props) {
  const { colors } = useTheme();
  if (!visible) return null;

  const { answerUnconfirmed, answerVisualHtml, blanks, correctAnswer, explanation, explEn, explZh, passageHighlights, points } = question;
  const reference = answerUnconfirmed ? '' : [correctAnswer].flat().join('、') || blanks?.map(
    (blank, index) => `${blank.label?.trim() || `第 ${index + 1} 空`}：${blank.display || blank.accepted?.join(' / ') || ''}`,
  ).join('\n') || '';
  const english = explEn?.trim();
  const chinese = explZh?.trim();
  const original = explanation?.trim();
  const analysis = language === 'en' ? english || original || chinese
    : language === 'zh' ? chinese || original || english
    : [...new Set([english || original, chinese || original].filter(Boolean))].join('\n\n');
  const paragraphs = analysis && parseNativeInline(analysis) !== null && !isLikelyCodeBlock(analysis)
    ? analysis.split(/\r?\n(?:[^\S\r\n]*\r?\n)+/)
    : [analysis];
  const proseStyle = [styles.prose, { color: colors.ink }];
  const referenceIsCode = isLikelyCodeBlock(reference);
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
              : referenceIsCode ? <CodeCard code={reference} />
              : <MathRichText interactive
                style={[proseStyle, compactReference && styles.reference, { color: colors.orangeText }]}
                text={formatProse(reference)} />}
          </Card>
        )}
        {!!analysis && (
          <Card className="gap-2 p-3">
            <CardHeader><CardTitle className="text-sm">题目解析</CardTitle></CardHeader>
            <CardContent className="gap-2">
              {paragraphs.map((paragraph, index) => paragraph && (
                <MathRichText key={index} interactive style={proseStyle} text={formatProse(paragraph)} />
              ))}
            </CardContent>
          </Card>
        )}
        {!answerUnconfirmed && answerVisualHtml?.map((html, index) => <VisualBlock key={index} html={html} />)}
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
  content: { paddingHorizontal: 24, paddingBottom: 20, gap: 12 },
  prose: { fontSize: 15, lineHeight: 23 },
  reference: { flexShrink: 1, textAlign: 'right', fontWeight: '700' },
  reportRow: { paddingTop: 4, alignItems: 'center' },
});
