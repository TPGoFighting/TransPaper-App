import { router } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useMemo, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import type { ThemeColors } from '@/theme/tokens';

export function useAccountStyles() {
  const { colors } = useTheme();
  return useMemo(() => createStyles(colors), [colors]);
}

export function AccountScreen({ title, children, action, tab = false }: {
  title: string; children: ReactNode; action?: ReactNode; tab?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useAccountStyles();
  return (
    <View style={styles.screen}>
      {tab && <WhiteGridBackground />}
      <SafeAreaView edges={tab ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right']} style={styles.fill}>
        <View style={styles.toolbar}>
          {!tab && (
            <PressableScale accessibilityLabel="返回" onPress={() => {
              if (router.canGoBack()) router.back();
              else router.replace('/me');
            }} style={styles.iconButton}>
              <ArrowLeft size={22} color={colors.ink} />
            </PressableScale>
          )}
          <Text accessibilityRole="header" style={styles.screenTitle}>{title}</Text>
          {action}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

export function ActionButton({ label, onPress, disabled, secondary = false }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  const styles = useAccountStyles();
  return (
    <PressableScale disabled={disabled} onPress={onPress} style={[styles.button, secondary && styles.secondaryButton]}>
      <Text style={secondary ? styles.actionText : styles.primaryText}>{label}</Text>
    </PressableScale>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const { colors, isDark } = useTheme();
  const styles = useAccountStyles();
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
        keyboardAppearance={isDark ? 'dark' : 'light'}
        {...props}
        style={[styles.input, props.multiline && styles.multiline, props.style]}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  fill: { flex: 1 },
  toolbar: { width: '100%', maxWidth: 640, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 10 },
  iconButton: { width: 48, alignItems: 'center', justifyContent: 'center', marginLeft: -10 },
  screenTitle: { flex: 1, color: colors.ink, fontSize: 27, fontWeight: '800' },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 24 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 16, gap: 12 },
  group: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, overflow: 'hidden' },
  heading: { color: colors.ink, fontSize: 17, fontWeight: '800' },
  body: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
  label: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  error: { color: colors.red, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  listRow: { minHeight: 54, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  button: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  secondaryButton: { backgroundColor: colors.blueSoft },
  primaryText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  actionText: { color: colors.blueAccent, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  field: { gap: 5 },
  fieldLabel: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  input: { minHeight: 48, color: colors.ink, backgroundColor: colors.surfaceSubtle, borderColor: colors.border, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  multiline: { minHeight: 108, textAlignVertical: 'top' },
  pill: { minHeight: 38, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 999, backgroundColor: colors.surfaceSubtle },
  pillActive: { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder, borderWidth: 1 },
});
