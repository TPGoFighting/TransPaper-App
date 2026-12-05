import type { ComponentProps, ReactNode } from 'react';
import { View } from 'react-native';

import type { MockDifficulty, MockScale } from '@/api/tpaper';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

const DIFFICULTIES: readonly { key: MockDifficulty; label: string }[] = [
  { key: 'easy', label: '基础' },
  { key: 'standard', label: '标准' },
  { key: 'hard', label: '拔高' },
];

const SCALES: readonly { key: MockScale; label: string }[] = [
  { key: 'match', label: '与原卷一致' },
  { key: 'quiz', label: '10 题小测' },
  { key: 'standard', label: '20 题标准' },
];

export function MockChoice({ label, selected, disabled, onPress, icon }: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
  icon?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Button
      size="xs"
      variant={selected ? 'secondary' : 'ghost'}
      disabled={disabled}
      className={'min-h-[44px] min-w-0 flex-1 gap-1 rounded-full px-1 ' + (selected ? 'bg-blue-soft' : 'bg-surface-subtle')}
      style={selected ? { borderColor: colors.blueBorder + 'CC' } : undefined}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}>
      {icon}
      <Text className={selected ? 'text-xs font-medium text-blue-text' : 'text-xs font-medium text-text-secondary'} numberOfLines={2}>{label}</Text>
    </Button>
  );
}

export function MockConfigControls({
  difficulty,
  onDifficultyChange,
  scale,
  onScaleChange,
  allowMatch = true,
  disabled = false,
}: {
  difficulty: MockDifficulty;
  onDifficultyChange: (value: MockDifficulty) => void;
  scale: MockScale;
  onScaleChange: (value: MockScale) => void;
  allowMatch?: boolean;
  disabled?: boolean;
}) {
  const scaleOptions = allowMatch ? SCALES : SCALES.filter((item) => item.key !== 'match');
  const activeScale = !allowMatch && scale === 'match' ? 'standard' : scale;

  return (
    <View className="gap-1.5">
      <View className="flex-row gap-1.5" accessibilityRole="radiogroup" aria-label="难度">
        {DIFFICULTIES.map(({ key, label }) => (
          <MockChoice key={key} label={label} selected={key === difficulty} disabled={disabled} onPress={() => onDifficultyChange(key)} />
        ))}
      </View>
      <View className="flex-row gap-1.5" accessibilityRole="radiogroup" aria-label="题量规模">
        {scaleOptions.map(({ key, label }) => (
          <MockChoice key={key} label={label} selected={key === activeScale} disabled={disabled} onPress={() => onScaleChange(key)} />
        ))}
      </View>
    </View>
  );
}

export function MockFocusNoteInput(props: Pick<ComponentProps<typeof Input>,
  'value' | 'onChangeText' | 'editable' | 'autoFocus' | 'onFocus' | 'onBlur'
>) {
  return (
    <Input
      {...props}
      accessibilityLabel="补充要求"
      placeholder="补充要求（可选，如：重点考第三章）"
      maxLength={300}
      className="bg-surface-subtle py-1 text-xs"
    />
  );
}
