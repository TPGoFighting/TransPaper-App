import { BookOpen, ChevronRight, Clock3, FileText, GraduationCap, School, Trophy } from 'lucide-react-native';
import { View } from 'react-native';

import type { PaperSummary } from '@/api/tpaper';
import { PressableScale } from '@/components/motion/PressableScale';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { getSubjectAccent } from '@/theme/tokens';

type PaperCardProps = {
  paper: Pick<PaperSummary, 'title'> & Partial<Omit<PaperSummary, 'title'>>;
  onPress: () => void;
  progress?: { answered: number; wrong: number };
};

export function getPaperSchool(paper: Partial<Pick<PaperSummary, 'id' | 'school'>>) {
  return paper.school?.trim() || (paper.id?.startsWith('njupt-') ? '南京邮电大学' : '通用');
}

export function PaperSubjectBadge({ subject }: { subject: string }) {
  const { colors } = useTheme();
  return (
    <Badge variant="secondary" className="max-w-full">
      <BookOpen color={getSubjectAccent(colors, subject)} size={13} />
      <Text className="shrink">{subject}</Text>
    </Badge>
  );
}

export function PaperCard({ paper, onPress, progress }: PaperCardProps) {
  const { colors } = useTheme();
  const total = Math.max(0, paper.questionCount ?? 0);
  const answered = Math.min(Math.max(progress?.answered ?? 0, 0), total);
  const wrong = progress?.wrong ?? 0;
  const stats = [
    { Icon: FileText, value: paper.questionCount, unit: '题' },
    { Icon: Trophy, value: paper.totalPoints, unit: '分' },
    { Icon: Clock3, value: paper.durationMinutes, unit: '分钟' },
  ].filter(({ value }) => typeof value === 'number' && value > 0);
  const showProgress = total > 0 || wrong > 0;

  return (
    <PressableScale onPress={onPress}>
      <Card className="gap-3 px-4">
        <View className="flex-row items-start gap-2">
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-2">
            {!!paper.subject?.trim() && <PaperSubjectBadge subject={paper.subject.trim()} />}
            <View className="max-w-full flex-row items-center gap-1">
              <School color={colors.textSecondary} size={13} />
              <Text className="shrink text-xs text-text-secondary">{getPaperSchool(paper)}</Text>
            </View>
            {!!paper.grade?.trim() && (
              <View className="max-w-full flex-row items-center gap-1">
                <GraduationCap color={colors.textSecondary} size={14} />
                <Text className="shrink text-xs text-text-secondary">{paper.grade.trim()}</Text>
              </View>
            )}
          </View>
          {paper.isSample !== undefined && (
            <Badge variant={paper.isSample ? 'blue' : 'outline'} className="max-w-[34%]">
              <Text className="shrink">{paper.isSample ? '精选样例' : '我的生成'}</Text>
            </Badge>
          )}
        </View>

        <View className="flex-row items-center gap-2">
          <Text className="min-w-0 flex-1 text-base leading-[21px] font-bold" numberOfLines={3}>
            {paper.title}
          </Text>
          <ChevronRight color={colors.textSecondary} size={17} />
        </View>

        {(stats.length > 0 || showProgress) && (
          <>
            <Separator />
            <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2">
              {stats.length > 0 && (
                <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
                  {stats.map(({ Icon, value, unit }) => (
                    <View key={unit} className="flex-row items-center gap-1">
                      <Icon color={colors.textSecondary} size={13} />
                      <Text className="text-xs text-text-secondary">{value} {unit}</Text>
                    </View>
                  ))}
                </View>
              )}
              {showProgress && (
                <View className="ml-auto flex-row flex-wrap items-center justify-end gap-1.5">
                  {total > 0 && (
                    <Badge variant="blue" className="border-transparent py-0.5">
                      <Text accessibilityLabel={`已答 ${answered} / ${total} 题`} style={{ fontVariant: ['tabular-nums'] }}>
                        {answered}/{total}
                      </Text>
                    </Badge>
                  )}
                  {wrong > 0 && <Badge variant="red" className="border-transparent py-0.5"><Text>错 {wrong} 题</Text></Badge>}
                </View>
              )}
            </View>
            {total > 0 && (
              <View
                className="h-1 overflow-hidden rounded-full bg-blue-surface"
                accessibilityRole="progressbar"
                accessibilityLabel="答题进度"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={answered}>
                <View className="h-full rounded-full bg-blue-accent" style={{ width: `${answered / total * 100}%` }} />
              </View>
            )}
          </>
        )}
      </Card>
    </PressableScale>
  );
}
