import { ChevronRight } from 'lucide-react-native';
import { View } from 'react-native';

import type { PaperSummary } from '@/api/tpaper';
import { PressableScale } from '@/components/motion/PressableScale';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

type PaperCardProps = {
  paper: Pick<PaperSummary, 'title'> & Partial<Omit<PaperSummary, 'title'>>;
  onPress: () => void;
  progress?: { answered: number; wrong: number };
  showSource?: boolean;
};

export function getPaperSchool(paper: Partial<Pick<PaperSummary, 'id' | 'school'>>) {
  return paper.school?.trim() || (paper.id?.startsWith('njupt-') ? '南京邮电大学' : '通用');
}

export function PaperCard({ paper, onPress, progress, showSource = true }: PaperCardProps) {
  const { colors } = useTheme();
  const total = Math.max(0, paper.questionCount ?? 0);
  const answered = Math.min(Math.max(progress?.answered ?? 0, 0), total);
  const wrong = progress?.wrong ?? 0;
  const metadata = [...new Set([
    paper.subject?.trim(),
    getPaperSchool(paper),
    total > 0 && `${total} 题`,
    !!paper.totalPoints && paper.totalPoints > 0 && `${paper.totalPoints} 分`,
    !!paper.durationMinutes && paper.durationMinutes > 0 && `${paper.durationMinutes} 分钟`,
  ].filter(Boolean))].join(' · ');

  return (
    <PressableScale onPress={onPress}>
      <Card className="gap-1 p-3">
        <View className="flex-row items-center gap-2">
          <Text className="min-w-0 flex-1 text-[15px] leading-5 font-bold" numberOfLines={2}>{paper.title}</Text>
          {showSource && paper.isSample !== undefined && (
            <Badge variant={paper.isSample ? 'blue' : 'outline'} className="shrink-0 self-center">
              <Text numberOfLines={1}>{paper.isSample ? '样例' : '自建'}</Text>
            </Badge>
          )}
          <ChevronRight color={colors.textSecondary} size={16} />
        </View>

        <Text className="text-xs leading-4 text-text-secondary tabular-nums" numberOfLines={1}>{metadata}</Text>
        {answered > 0 && (
          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
            <Text className="text-xs font-semibold text-blue-text tabular-nums">已答 {answered}/{total}</Text>
            <View
              className="h-[3px] min-w-8 flex-1 overflow-hidden rounded-full bg-blue-surface"
              accessibilityRole="progressbar"
              accessibilityLabel="答题进度"
              accessibilityValue={{ min: 0, max: total, now: answered }}>
              <View className="h-full rounded-full bg-blue-accent" style={{ width: `${answered / total * 100}%` }} />
            </View>
            {wrong > 0 && <Badge variant="red" className="self-center border-transparent"><Text>错 {wrong} 题</Text></Badge>}
          </View>
        )}
      </Card>
    </PressableScale>
  );
}
