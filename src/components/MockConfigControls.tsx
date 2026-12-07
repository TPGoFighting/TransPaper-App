import * as Haptics from 'expo-haptics';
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
  { key: 'material', label: '按资料规定' },
  { key: 'custom', label: '自定义' },
];

export { parseCustomQuestionCount } from '@/lib/paper-view';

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
      variant={selected ? 'secondary' : 'outline'}
      disabled={disabled}
      className="min-h-[44px] min-w-0 flex-1 gap-1 rounded-full px-1"
      style={selected
        ? { backgroundColor: colors.blueSoft, borderColor: colors.blueAccent, borderWidth: 1 }
        : { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        if (selected) return;
        void Haptics.selectionAsync().catch(() => {});
        onPress();
      }}>
      {icon}
      <Text
        style={{ color: selected ? colors.blueText : colors.textSecondary }}
        className={selected ? 'text-center text-xs font-semibold' : 'text-center text-xs font-medium'}
        numberOfLines={2}>
        {label}
      </Text>
    </Button>
  );
}

export function MockConfigControls({
  difficulty,
  onDifficultyChange,
  scale,
  onScaleChange,
  allowMatch = true,
  allowMaterial = false,
  customQuestionCount = '',
  onCustomQuestionCountChange,
  customSpec = '',
  onCustomSpecChange,
  disabled = false,
}: {
  difficulty: MockDifficulty;
  onDifficultyChange: (value: MockDifficulty) => void;
  scale: MockScale;
  onScaleChange: (value: MockScale) => void;
  allowMatch?: boolean;
  allowMaterial?: boolean;
  customQuestionCount?: string;
  onCustomQuestionCountChange?: (value: string) => void;
  customSpec?: string;
  onCustomSpecChange?: (value: string) => void;
  disabled?: boolean;
}) {
  const scaleOptions = SCALES.filter((item) => {
    if (item.key === 'match') return allowMatch;
    if (item.key === 'material') return allowMaterial;
    return true;
  });
  const activeScale = scaleOptions.some((item) => item.key === scale)
    ? scale
    : (scaleOptions[0]?.key ?? 'custom');

  return (
    <View className="gap-1.5">
      <View className="flex-row gap-1.5" accessibilityRole="radiogroup" aria-label="难度">
        {DIFFICULTIES.map(({ key, label }) => (
          <MockChoice key={key} label={label} selected={key === difficulty} disabled={disabled} onPress={() => onDifficultyChange(key)} />
        ))}
      </View>
      <View className="flex-row gap-1.5" accessibilityRole="radiogroup" aria-label="命题标准">
        {scaleOptions.map(({ key, label }) => (
          <MockChoice key={key} label={label} selected={key === activeScale} disabled={disabled} onPress={() => onScaleChange(key)} />
        ))}
      </View>
      {activeScale === 'custom' && (
        <View className="flex-row gap-1.5">
          <Input
            accessibilityLabel="自定义题数"
            placeholder="题数（选填）"
            value={customQuestionCount}
            onChangeText={onCustomQuestionCountChange}
            keyboardType="number-pad"
            maxLength={2}
            editable={!disabled}
            className="w-24 bg-surface-subtle py-1 text-center text-xs tabular-nums"
          />
          <Input
            accessibilityLabel="自定义出题标准"
            placeholder="自定义出题标准"
            value={customSpec}
            onChangeText={onCustomSpecChange}
            maxLength={300}
            editable={!disabled}
            className="min-w-0 flex-1 bg-surface-subtle py-1 text-xs"
          />
        </View>
      )}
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
      placeholder="补充要求（选填）"
      maxLength={300}
      className="bg-surface-subtle py-1 text-xs"
    />
  );
}
