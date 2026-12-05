import { Camera, ClipboardPaste, FileUp, Sparkles } from 'lucide-react-native';
import { ScrollView, View } from 'react-native';

import { LuminousCard } from '@/components/atmosphere/LuminousCard';
import { DragSheet } from '@/components/motion/DragSheet';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import type { WorkbenchAction } from '@/context/WorkbenchActionContext';
import { useTheme } from '@/theme/ThemeProvider';

export type QuickAction = Extract<WorkbenchAction, 'camera' | 'file' | 'paste'> | 'mock-sheet';

const actions = [
  { key: 'mock-sheet', label: '生成模拟卷', Icon: Sparkles, fill: 'bg-blue-surface', color: 'blueText' },
  { key: 'camera', label: '拍照识题', Icon: Camera, fill: 'bg-blue-soft', color: 'blueText' },
  { key: 'file', label: '导入文件', Icon: FileUp, fill: 'bg-violet-soft', color: 'violet' },
  { key: 'paste', label: '粘贴文本', Icon: ClipboardPaste, fill: 'bg-green-soft', color: 'greenText' },
] as const;

export function QuickActionSheet({ visible, onClose, onDismiss, onAction }: {
  visible: boolean;
  onClose: () => void;
  onDismiss: () => void;
  onAction: (action: QuickAction) => void;
}) {
  const { colors } = useTheme();
  return (
    <DragSheet visible={visible} onClose={onClose} onDismiss={onDismiss} title="快捷开始" height={340}>
      <ScrollView className="flex-1" contentContainerClassName="gap-2.5 px-4 pt-6 pb-3" keyboardShouldPersistTaps="handled">
        <LuminousCard mascot="spark" className="min-h-[58px] justify-center p-3">
          <Text className="text-sm font-semibold">用资料或真题开启练习</Text>
        </LuminousCard>
        {[actions.slice(0, 2), actions.slice(2)].map((row) => (
          <View key={row[0].key} className="flex-row gap-2.5">
            {row.map(({ key, label, Icon, fill, color }) => (
              <Button
                key={key}
                variant={key === 'mock-sheet' ? 'navy' : 'outline'}
                className="min-h-[57px] flex-1 justify-start rounded-2xl px-2"
                onPress={() => onAction(key)}>
                <View className={'size-8 items-center justify-center rounded-full ' + (key === 'mock-sheet' ? 'bg-navy-mid' : fill)}>
                  <Icon size={17} color={key === 'mock-sheet' ? colors.onNavy : colors[color]} />
                </View>
                <Text>{label}</Text>
              </Button>
            ))}
          </View>
        ))}
      </ScrollView>
    </DragSheet>
  );
}
