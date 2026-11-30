import { Package, Share2 } from 'lucide-react-native';
import { useMemo } from 'react';
import { View } from 'react-native';

import { useToast } from '@/components/motion/ToastHost';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CardDescription, CardTitle } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import type { NativeApkRelease } from '@/hooks/useNativeApkUpgrade';
import { useTheme } from '@/theme/ThemeProvider';
import { UpdateDialog } from './OtaUpdateModal';

type Props = {
  visible: boolean;
  release: NativeApkRelease;
  onDownload: () => Promise<void>;
  onShare: () => Promise<void>;
  onDismiss: () => void;
};

const emoji = /[0-9#*]\uFE0F?\u20E3|[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Emoji_Modifier}\u200D\uFE0F\u{E0020}-\u{E007F}]/gu;

export function ApkUpgradeModal({ visible, release, onDownload, onShare, onDismiss }: Props) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const notes = useMemo(() => [...new Set(release.releaseNotes
    .map((note) => note.replace(emoji, '').trim().replace(/^[-*•]\s*/, ''))
    .filter(Boolean))], [release.releaseNotes]);
  const version = `v${release.latestVersion}`;

  return (
    <UpdateDialog visible={visible} onDismiss={onDismiss}>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className="size-12 items-center justify-center rounded-2xl bg-blue-soft">
          <Package size={24} color={colors.blueAccent} />
        </View>
        <Badge variant="blue" className="self-center"><Text>{version} · APK</Text></Badge>
      </View>
      <View className="gap-1">
        <CardTitle className="text-2xl font-bold">TransPaper 安装包</CardTitle>
        <CardDescription>下载后按系统提示完成安装。</CardDescription>
      </View>
      {notes.length > 0 && (
        <View className="gap-2 rounded-xl bg-surface-subtle p-3">
          <Text className="text-sm font-semibold">更新内容</Text>
          {notes.map((note) => (
            <View key={note} className="flex-row gap-2">
              <View className="mt-2 size-1 rounded-full bg-blue-accent" />
              <Text className="flex-1 text-sm leading-5 text-text-secondary">{note}</Text>
            </View>
          ))}
        </View>
      )}
      <View className="gap-2">
        <Button className="h-auto py-3" onPress={() => void onDownload().catch(() => showToast('无法打开下载链接', 'error'))}>
          <Text className="text-center">下载安装包</Text>
        </Button>
        <Button variant="outline" onPress={() => void onShare().catch(() => showToast('无法分享下载链接', 'error'))}>
          <Share2 size={17} color={colors.textSecondary} />
          <Text>分享下载链接</Text>
        </Button>
        <Button variant="ghost" onPress={onDismiss}>
          <Text className="text-text-secondary">稍后再说</Text>
        </Button>
      </View>
    </UpdateDialog>
  );
}
