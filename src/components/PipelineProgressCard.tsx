import * as Haptics from 'expo-haptics';
import { ArrowRight, Check, ChevronDown, ChevronUp, CircleAlert } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';

import type { JobState } from '@/api/tpaper';
import { ProgressLine } from '@/components/motion/ProgressLine';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

const reveal = FadeIn.duration(140);
const hide = FadeOut.duration(120);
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
  onMinimize?: () => void;
  onDismiss?: () => void;
};

export function PipelineProgressCard({
  job,
  isMock = false,
  paused = false,
  onStart,
  onMinimize,
  onDismiss,
}: PipelineProgressCardProps) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const mockMode = isMock || job?.mode === 'mock-material' || job?.mode === 'mock-paper';
  const stages = mockMode ? mockStages : transcribeStages;
  const status = job?.status ?? 'uploaded';
  const ready = status === 'ready';
  const failed = status === 'failed';
  const running = !ready && !failed && !paused;
  const stage = failed ? 0 : stageByStatus[status];
  const percent = ready ? 100 : Math.min(100, Math.max(0, job?.progressPercent ?? 0));
  const reduced = useReducedMotion();
  const stageLabel = stages[stage];
  const title = ready
    ? (mockMode ? '模拟卷已就绪' : '试卷已就绪')
    : failed
      ? (mockMode ? '模拟卷生成失败' : '试卷生成失败')
      : paused ? '进度查询已暂停' : stageLabel;
  const DetailsIcon = expanded ? ChevronUp : ChevronDown;
  return (
    <View style={styles.card}>
      <View className="flex-row items-center gap-2.5">
        {ready && <Check color={colors.ink} size={18} />}
        {failed && <CircleAlert color={colors.redText} size={18} />}
        <Text accessibilityRole="header" className="min-w-0 flex-1 text-[15px] leading-5 font-semibold">{title}</Text>
        {!ready && !failed && (
          <Text className="text-sm font-semibold text-ink tabular-nums">{Math.round(percent)}%</Text>
        )}
      </View>
      {!ready && !failed && (
        <>
          <ProgressLine value={percent} total={100} label="试卷生成进度" active={running}
            color={paused ? colors.textMuted : undefined} />
          <View className="flex-row flex-wrap items-center justify-between gap-1">
            <Button variant="ghost" size="sm" className="px-0"
              accessibilityState={{ expanded }} onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setExpanded(!expanded);
              }}>
              <Text className="text-xs text-text-secondary">生成步骤</Text>
              <DetailsIcon color={colors.textSecondary} size={14} />
            </Button>
            {!paused && (onMinimize || onDismiss) && (
              <View className="flex-row items-center gap-1">
                {onMinimize && (
                  <Button variant="ghost" size="xs" onPress={onMinimize} accessibilityLabel="后台进行中，最小化进度卡片">
                    <Text className="text-xs text-text-secondary">转到后台</Text>
                  </Button>
                )}
                {onDismiss && (
                  <Button variant="ghost" size="xs" onPress={onDismiss} accessibilityLabel="取消生成进度跟踪">
                    <Text className="text-xs text-text-secondary">取消</Text>
                  </Button>
                )}
              </View>
            )}
          </View>
          {expanded && (
            <Animated.View entering={reduced ? undefined : reveal} exiting={reduced ? undefined : hide} style={styles.steps}>
              {!paused && !!job?.liveActivity && <Text className="text-xs text-text-secondary">{job.liveActivity}</Text>}
              {stages.map((label, index) => {
                const done = index < stage;
                const current = index === stage;
                return (
                  <View
                    key={label}
                    accessible
                    accessibilityLabel={`${label}，${done ? '已完成' : current ? (paused ? '已暂停' : '进行中') : '待开始'}`}
                    style={current ? { backgroundColor: paused ? colors.orangeSoft : colors.blueSoft, borderRadius: 10 } : undefined}
                    className="min-h-8 flex-row items-center gap-2 rounded-lg px-2 py-0.5">
                    <View className="size-5 items-center justify-center">
                      {done ? <Check color={colors.greenText} size={12} /> : (
                        <Text
                          style={current ? { color: paused ? colors.orangeText : colors.blueText } : undefined}
                          className="text-[11px] font-semibold text-text-secondary tabular-nums">
                          {index + 1}
                        </Text>
                      )}
                    </View>
                    <Text
                      style={current ? { color: paused ? colors.orangeText : colors.blueText } : undefined}
                      className={current ? 'min-w-0 flex-1 text-sm font-semibold' : 'min-w-0 flex-1 text-sm text-text-secondary'}>
                      {label}
                    </Text>
                    {current && (
                      <Badge variant={paused ? 'orange' : 'blue'} className="self-center">
                        <Text>{paused ? '已暂停' : '进行中'}</Text>
                      </Badge>
                    )}
                  </View>
                );
              })}
            </Animated.View>
          )}
        </>
      )}
      {ready && onStart && (
        <Button onPress={onStart} size="lg">
          <Text>开始答题</Text>
          <ArrowRight color={colors.onPrimary} size={16} />
        </Button>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  steps: { gap: 4 },
});
