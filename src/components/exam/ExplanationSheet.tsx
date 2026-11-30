import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import type { PaperPassage, Question, SubjectiveGrade } from '@/api/tpaper';
import { DragSheet } from '@/components/motion/DragSheet';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import type { PaperLanguage } from '@/storage/exam-store';
import { useTheme } from '@/theme/ThemeProvider';

import { MathRichText } from './MathContent';
import { isLikelyCodeBlock } from './math-html';
import { PassageCard } from './PassageCard';
import { CodeCard, VisualBlock } from './VisualBlock';

type Props = {
  visible: boolean;
  onClose: () => void;
  question: Question;
  language: PaperLanguage;
  passage?: PaperPassage | string;
  grade?: SubjectiveGrade;
  score?: number;
};

export function ExplanationSheet({ visible, onClose, question, language, passage, grade, score }: Props) {
  const { height: screenHeight } = useWindowDimensions();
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
  const proseStyle = [styles.prose, { color: colors.ink }];

  return (
    <DragSheet visible={visible} onClose={onClose} title="答案解析" height={Math.round(screenHeight * 0.67)}>
      <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={styles.content}>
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
                {!!grade.feedback && <MathRichText interactive style={proseStyle} text={grade.feedback} />}
                {!!grade.missingPoints.length && (
                  <View className="gap-1">
                    <Text className="font-semibold">遗漏知识点</Text>
                    {grade.missingPoints.map((point, index) => (
                      <MathRichText key={index} interactive style={proseStyle} text={point} />
                    ))}
                  </View>
                )}
              </CardContent>
            )}
          </Card>
        )}
        {(answerUnconfirmed || !!reference) && (
          <Card className="gap-2 border-orange-border bg-orange-soft">
            <CardHeader><CardTitle>参考答案</CardTitle></CardHeader>
            <CardContent>
              {answerUnconfirmed ? <Text className="text-text-secondary">待核对（原卷缺少作答依据）</Text>
                : isLikelyCodeBlock(reference) ? <CodeCard code={reference} />
                : <MathRichText interactive style={proseStyle} text={reference} />}
            </CardContent>
          </Card>
        )}
        {!answerUnconfirmed && answerVisualHtml?.map((html, index) => <VisualBlock key={index} html={html} />)}
        {passage !== undefined && !!passageHighlights?.length && (
          <PassageCard passage={passage} highlights={passageHighlights} mode="annotated" language={language} />
        )}
        {!!analysis && (
          <Card className="gap-2">
            <CardHeader><CardTitle>题目解析</CardTitle></CardHeader>
            <CardContent><MathRichText interactive style={proseStyle} text={analysis} /></CardContent>
          </Card>
        )}
      </ScrollView>
    </DragSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  prose: { fontSize: 15, lineHeight: 23 },
});
