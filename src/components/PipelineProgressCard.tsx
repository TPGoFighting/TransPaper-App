import { ArrowRight, Check, FileCheck2, ScanLine } from 'lucide-react-native';
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { JobState } from '@/api/tpaper';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

const stages = ['读取试卷', '识别考点与答案', '生成交互题目', '校验试卷', '试卷就绪'];
const stageByStatus: Record<Exclude<JobState['status'], 'failed'>, number> = {
  uploaded: 0,
  parsing: 0,
  understanding: 1,
  designing: 2,
  generating: 2,
  verifying: 3,
  repairing: 3,
  ready: 4,
};

type PipelineProgressCardProps = {
  job: Pick<JobState, 'status' | 'progressPercent' | 'liveActivity'> | null;
  paused?: boolean;
  onStart?: () => void;
  onReset: () => void;
};

export function PipelineProgressCard({ job, paused = false, onStart, onReset }: PipelineProgressCardProps) {
  const { colors } = useTheme();
  const status = job?.status ?? 'uploaded';
  const ready = status === 'ready';
  const failed = status === 'failed';
  const stage = failed ? 0 : stageByStatus[status];
  const percent = ready ? 100 : Math.min(100, Math.max(0, job?.progressPercent ?? 0));
  const reduced = useReducedMotion();
  const progress = useSharedValue(percent);

  useEffect(() => {
    progress.set(reduced ? percent : withTiming(percent, {
      duration: 250,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
      reduceMotion: ReduceMotion.System,
    }));
    return () => cancelAnimation(progress);
  }, [percent, progress, reduced]);

  const fill = useAnimatedStyle(() => {
    'worklet';
    return { width: `${progress.get()}%` };
  });
  const title = ready ? '试卷已就绪' : failed ? '试卷生成失败' : paused ? '进度查询已暂停' : '正在生成试卷';
  const StatusIcon = ready ? FileCheck2 : ScanLine;
  const statusColor = ready ? colors.green : failed ? colors.red : paused ? colors.orange : colors.blueAccent;

  return (
    <Card className="gap-3">
      <View className="flex-row items-center gap-2.5">
        <View className="size-[34px] items-center justify-center rounded-lg bg-blue-soft">
          <StatusIcon color={statusColor} size={19} />
        </View>
        <Text accessibilityRole="header" className="min-w-0 flex-1 text-base leading-6 font-bold">{title}</Text>
        <Badge variant={ready ? 'green' : failed ? 'red' : paused ? 'orange' : 'blue'} className="self-center">
          <Text style={{ fontVariant: ['tabular-nums'] }}>{Math.round(percent)}%</Text>
        </Badge>
      </View>
      <View
        className="relative h-1 overflow-hidden rounded-full bg-blue-surface"
        accessibilityRole="progressbar"
        accessibilityLabel="试卷生成进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}>
        <Animated.View style={[{
          position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3, backgroundColor: statusColor,
        }, fill]} />
      </View>
      {!!job?.liveActivity && !ready && (
        <Text accessibilityLiveRegion="polite" className="text-sm leading-5 text-text-secondary">{job.liveActivity}</Text>
      )}
      <View className="gap-0.5 rounded-xl bg-surface-subtle p-1.5">
        {stages.map((label, index) => {
          const done = ready || index < stage;
          const current = !ready && !failed && index === stage;
          return (
            <View
              key={label}
              accessible
              accessibilityLabel={`${label}，${done ? '已完成' : current ? (paused ? '已暂停' : '进行中') : '待开始'}`}
              className={current
                ? `min-h-8 flex-row items-center gap-2 rounded-lg px-2 py-0.5 ${paused ? 'bg-orange-soft' : 'bg-blue-soft'}`
                : 'min-h-8 flex-row items-center gap-2 px-2 py-0.5'}>
              <View className={done ? 'size-5 items-center justify-center rounded-full bg-green-soft' : 'size-5 items-center justify-center rounded-full border border-border bg-surface'}>
                {done ? <Check color={colors.green} size={12} /> : (
                  <Text className="text-[11px] font-semibold text-text-secondary tabular-nums">{index + 1}</Text>
                )}
              </View>
              <Text className={current ? 'min-w-0 flex-1 text-sm font-semibold' : 'min-w-0 flex-1 text-sm text-text-secondary'}>{label}</Text>
              {current && <Badge variant={paused ? 'orange' : 'blue'} className="self-center"><Text>{paused ? '已暂停' : '进行中'}</Text></Badge>}
            </View>
          );
        })}
      </View>
      {ready && onStart && (
        <View className="flex-row flex-wrap gap-2">
          <Button className="grow" onPress={onStart}>
            <Text>开始答题</Text>
            <ArrowRight color={colors.onPrimary} size={16} />
          </Button>
          <Button variant="outline" onPress={onReset}><Text>再转一份</Text></Button>
        </View>
      )}
    </Card>
  );
}
