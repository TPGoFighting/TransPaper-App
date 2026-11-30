import { ChevronRight } from 'lucide-react-native';
import { Fragment, type ComponentProps } from 'react';
import { View } from 'react-native';

import type { PaperSummary } from '@/api/tpaper';
import { SubjectEmblem } from '@/components/illustrations/AcademicArtwork';
import { PressableScale } from '@/components/motion/PressableScale';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

type PaperCardProps = {
  paper: Pick<PaperSummary, 'title'> & Partial<Omit<PaperSummary, 'title'>>;
  onPress: () => void;
  progress?: { answered: number; wrong: number };
};

export function getPaperSchool(paper: Partial<Pick<PaperSummary, 'id' | 'school'>>) {
  return paper.school?.trim() || (paper.id?.startsWith('njupt-') ? '南京邮电大学' : '通用');
}

function getEmblem(paper: PaperCardProps['paper']): ComponentProps<typeof SubjectEmblem>['subject'] {
  const { subject = '', id = '' } = paper;
  if (id === 'physics-mechanics' || /高考物理|力学|mechanics/i.test(subject)) return 'mechanics';
  if (id === 'njupt-physics-exam' || /物理|physics/i.test(subject)) return 'physics';
  if (id === 'calculus-midterm' || /数学|微积分|mathematics|calculus/i.test(subject)) return 'calculus';
  if (id === 'os-exam-b' || /操作系统|operating systems?/i.test(subject)) return 'os';
  if (/英语|english/i.test(subject)) return 'english';
  return 'general';
}

export function PaperCard({ paper, onPress, progress }: PaperCardProps) {
  const { colors } = useTheme();
  const total = Math.max(0, paper.questionCount ?? 0);
  const answered = Math.min(Math.max(progress?.answered ?? 0, 0), total);
  const wrong = progress?.wrong ?? 0;
  const subject = paper.subject?.trim();
  const school = getPaperSchool(paper);
  const grade = paper.grade?.trim();
  const metadata = [...new Set([subject, school, grade === '通用' && school ? undefined : grade].filter(Boolean))];
  const stats = [
    [total, '题'],
    [paper.totalPoints, '分'],
    [paper.durationMinutes, '分钟'],
  ].filter(([value]) => typeof value === 'number' && value > 0)
    .map(([value, unit]) => `${value} ${unit}`).join(' · ');

  return (
    <PressableScale onPress={onPress}>
      <Card className="gap-2 p-3.5">
        <View className="flex-row items-center gap-2">
          <SubjectEmblem subject={getEmblem(paper)} size={30} />
          <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
            {metadata.map((label, index) => (
              <Fragment key={label}>
                {index > 0 && <Text className="text-xs leading-4 text-text-muted">·</Text>}
                <Text
                  className={label === subject && metadata.length > 1
                    ? 'max-w-[48%] shrink text-xs leading-4 text-text-secondary'
                    : 'shrink text-xs leading-4 text-text-secondary'}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              </Fragment>
            ))}
          </View>
          {paper.isSample !== undefined && (
            <Badge variant={paper.isSample ? 'blue' : 'outline'} className="shrink-0 self-center">
              <Text numberOfLines={1}>{paper.isSample ? '精选' : '自建'}</Text>
            </Badge>
          )}
        </View>

        <View className="flex-row items-center gap-2">
          <Text className="min-w-0 flex-1 text-[15px] leading-[22px] font-bold" numberOfLines={3}>{paper.title}</Text>
          <ChevronRight color={colors.textSecondary} size={16} />
        </View>

        {(!!stats || total > 0 || wrong > 0) && (
          <View className="flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1">
            {!!stats && <Text className="max-w-full text-xs leading-4 text-text-secondary tabular-nums">{stats}</Text>}
            {(total > 0 || wrong > 0) && (
              <View className="ml-auto flex-row items-center gap-1.5">
                {total > 0 && (
                  <Badge variant="blue" className="self-center border-transparent">
                    <Text accessibilityLabel={`已答 ${answered} / ${total} 题`} className="tabular-nums">{answered}/{total}</Text>
                  </Badge>
                )}
                {wrong > 0 && <Badge variant="red" className="self-center border-transparent"><Text>错 {wrong} 题</Text></Badge>}
              </View>
            )}
          </View>
        )}
        {total > 0 && (
          <View
            className="h-[3px] overflow-hidden rounded-full bg-blue-surface"
            accessibilityRole="progressbar"
            accessibilityLabel="答题进度"
            accessibilityValue={{ min: 0, max: total, now: answered }}>
            <View className="h-full rounded-full bg-blue-accent" style={{ width: `${answered / total * 100}%` }} />
          </View>
        )}
      </Card>
    </PressableScale>
  );
}
