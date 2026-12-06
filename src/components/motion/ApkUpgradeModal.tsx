import { Package, Share2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { AppIcon } from '@/components/apple/AppIcon';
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
type Action = { kind: 'download' | 'share'; pending: boolean };

export function ApkUpgradeModal({ visible, release, onDownload, onShare, onDismiss }: Props) {
  const { colors } = useTheme();
  const [action, setAction] = useState<Action | null>(null);
  const [dialog, setDialog] = useState({ visible, release });
  if (dialog.visible !== visible || dialog.release.latestVersion !== release.latestVersion) {
    setDialog({ visible, release });
    setAction(null);
  }
  const notes = useMemo(() => [...new Set(release.releaseNotes
    .map((note) => note.replace(emoji, '').trim().replace(/^[-*•]\s*/, ''))
    .filter(Boolean))], [release.releaseNotes]);
  const version = `v${release.latestVersion}`;

  async function runAction(kind: Action['kind']) {
    if (action?.pending) return;
    const attempt = { kind, pending: true };
    setAction(attempt);
    try {
      await (kind === 'download' ? onDownload() : onShare());
      setAction((current) => current === attempt ? null : current);
    } catch {
      setAction((current) => current === attempt ? { kind, pending: false } : current);
    }
  }

  return (
    <UpdateDialog visible={visible} onDismiss={onDismiss}>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className="size-12 items-center justify-center rounded-2xl bg-blue-soft" style={{ borderCurve: 'continuous' }}>
          <AppIcon sf="shippingbox.fill" fallback={Package} size={24} color={colors.blueAccent} />
        </View>
        <Badge variant="blue" className="self-center rounded-full"><Text>{version} · APK</Text></Badge>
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
        <Button size="lg" className="rounded-full" disabled={action?.pending} onPress={() => void runAction('download')}>
          <Text className="text-center">下载安装包</Text>
        </Button>
        {action?.kind === 'download' && !action.pending && (
          <Text accessibilityLiveRegion="polite" className="text-sm text-red-text">无法打开下载链接，请重试。</Text>
        )}
        <Button variant="outline" className="rounded-full" disabled={action?.pending} onPress={() => void runAction('share')}>
          <AppIcon sf="square.and.arrow.up" fallback={Share2} size={17} color={colors.textSecondary} />
          <Text>分享下载链接</Text>
        </Button>
        {action?.kind === 'share' && !action.pending && (
          <Text accessibilityLiveRegion="polite" className="text-sm text-red-text">无法分享下载链接，请重试。</Text>
        )}
        <Button variant="ghost" className="rounded-full" onPress={onDismiss}>
          <Text className="text-text-secondary">稍后再说</Text>
        </Button>
      </View>
    </UpdateDialog>
  );
}
