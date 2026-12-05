import { ArrowRight, Check, ChevronDown, ChevronUp, FileCheck2, ScanLine } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, useReducedMotion } from 'react-native-reanimated';

import type { JobState } from '@/api/tpaper';
import { MetallicPillButton } from '@/components/atmosphere/MetallicPillButton';
import { ProgressLine } from '@/components/motion/ProgressLine';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

const layout = LinearTransition.springify().damping(18);
const reveal = FadeIn.duration(180);
const hide = FadeOut.duration(140);
const transcribeStages = ['读取试卷', '识别考点与答案', '生成交互题目', '校验试卷', '试卷就绪'];
const mockStages = ['分析资料', '规划蓝图', '生成模拟题', '校验模拟卷', '模拟卷就绪'];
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
  job: Pick<JobState, 'status' | 'progressPercent' | 'mode' | 'liveActivity'> | null;
  isMock?: boolean;
  paused?: boolean;
  onStart?: () => void;
};

export function PipelineProgressCard({ job, isMock = false, paused = false, onStart }: PipelineProgressCardProps) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const mockMode = isMock || job?.mode === 'mock-material' || job?.mode === 'mock-paper';
  const stages = mockMode ? mockStages : transcribeStages;
  const status = job?.status ?? 'uploaded';
  const ready = status === 'ready';
  const failed = status === 'failed';
  const stage = failed ? 0 : stageByStatus[status];
  const percent = ready ? 100 : Math.min(100, Math.max(0, job?.progressPercent ?? 0));
  const reduced = useReducedMotion();
  const stageLabel = stages[stage];
  const title = ready
    ? (mockMode ? '模拟卷已就绪' : '试卷已就绪')
    : failed
      ? (mockMode ? '模拟卷生成失败' : '试卷生成失败')
      : paused ? '进度查询已暂停' : stageLabel;
  const StatusIcon = ready ? FileCheck2 : ScanLine;
  const DetailsIcon = expanded ? ChevronUp : ChevronDown;
  const statusColor = ready ? colors.green : failed ? colors.red : paused ? colors.orange : colors.blueAccent;

  return (
    <Animated.View layout={reduced ? undefined : layout} style={{ gap: 10 }}>
      <View className="flex-row items-center gap-2.5">
        <View className="size-8 items-center justify-center rounded-full bg-blue-soft">
          <StatusIcon color={statusColor} size={19} />
        </View>
        <Text accessibilityRole="header" className="min-w-0 flex-1 text-[15px] leading-5 font-bold">{title}</Text>
        {!ready && !failed && (
          <Text className="text-xs font-semibold text-text-secondary tabular-nums">{Math.round(percent)}%</Text>
        )}
      </View>
      {!ready && !failed && (
        <>
          <ProgressLine value={percent} total={100} label="试卷生成进度" height={3} color={statusColor} />
          {!paused && !!job?.liveActivity && (
            <Text className="text-xs text-text-secondary" numberOfLines={1}>{job.liveActivity}</Text>
          )}
          {paused && <Text className="text-sm leading-5 text-text-secondary">{stageLabel}</Text>}
          <Button variant="ghost" size="sm" className="self-start px-0"
            aria-expanded={expanded} onPress={() => setExpanded(!expanded)}>
            <Text>{expanded ? '收起生成步骤' : '查看生成步骤'}</Text>
            <DetailsIcon color={colors.textSecondary} size={16} />
          </Button>
          {expanded && (
            <Animated.View entering={reduced ? undefined : reveal} exiting={reduced ? undefined : hide} style={{ gap: 2 }}>
              {stages.map((label, index) => {
                const done = index < stage;
                const current = index === stage;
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
            </Animated.View>
          )}
        </>
      )}
      {ready && onStart && (
        <MetallicPillButton onPress={onStart} label="开始答题" icon={<ArrowRight color={colors.onNavy} size={16} />} />
      )}
    </Animated.View>
  );
}
