import { useMemo } from 'react';
import { Image, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { PressableScale } from '@/components/motion/PressableScale';
import { useToast } from '@/components/motion/ToastHost';
import type { NativeApkRelease } from '@/hooks/useNativeApkUpgrade';
import { useTheme } from '@/theme/ThemeProvider';
import { radii, type ThemeColors } from '@/theme/tokens';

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
  const reduced = useReducedMotion();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const notes = useMemo(() => [...new Set(release.releaseNotes
    .map((note) => note.replace(emoji, '').trim().replace(/^[-*•]\s*/, ''))
    .filter(Boolean))], [release.releaseNotes]);
  const version = `v${release.latestVersion}`;

  return (
    <Modal transparent animationType={reduced ? 'none' : 'fade'} statusBarTranslucent visible={visible} onRequestClose={onDismiss}>
      <ScrollView style={styles.backdrop} contentContainerStyle={styles.center}>
        <View accessibilityViewIsModal style={styles.card}>
          <View style={styles.brand}>
            <Image source={require('@/assets/brand/tp-logo.png')} style={styles.logo} resizeMode="contain" />
            <Text style={styles.brandName}>TransPaper</Text>
            <Text style={styles.badge}>{version} 完整安装包</Text>
          </View>
          <Text accessibilityRole="header" style={styles.title}>发现全新版本 {version}</Text>
          <Text style={styles.description}>此版本包含新的系统功能，需要下载并安装完整 APK 才能使用。</Text>
          {notes.length > 0 && (
            <View style={styles.notes}>
              {notes.map((note) => (
                <View key={note} style={styles.note}>
                  <View style={styles.bullet} />
                  <Text style={[styles.description, styles.noteText]}>{note}</Text>
                </View>
              ))}
            </View>
          )}
          <PressableScale onPress={() => void onDownload().catch(() => showToast('无法打开下载链接', 'error'))}
            style={[styles.button, styles.primary]}>
            <Text style={styles.primaryText}>立即下载 {version} 安装包</Text>
          </PressableScale>
          <PressableScale onPress={() => void onShare().catch(() => showToast('无法分享下载链接', 'error'))} style={styles.button}>
            <Text style={styles.secondaryText}>分享下载链接</Text>
          </PressableScale>
          <PressableScale onPress={onDismiss} style={styles.button}>
            <Text style={styles.secondaryText}>稍后再说</Text>
          </PressableScale>
        </View>
      </ScrollView>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  center: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 48 },
  card: { width: '100%', maxWidth: 380, gap: 12, padding: 22, borderRadius: radii.xl, backgroundColor: colors.surface },
  brand: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  logo: { width: 32, height: 32 },
  brandName: { flexShrink: 1, color: colors.ink, fontWeight: '700', fontSize: 15 },
  badge: {
    borderRadius: radii.pill, backgroundColor: colors.blueSoft, color: colors.blueAccent,
    paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: '700',
  },
  title: { color: colors.ink, fontSize: 23, fontWeight: '800' },
  description: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
  notes: { gap: 4 },
  note: { flexDirection: 'row', gap: 8 },
  bullet: { width: 4, height: 4, marginTop: 9, borderRadius: 2, backgroundColor: colors.textSecondary },
  noteText: { flex: 1 },
  button: { minHeight: 44, padding: 10, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
  primary: { minHeight: 48, backgroundColor: colors.primary, marginTop: 4 },
  primaryText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  secondaryText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
});
