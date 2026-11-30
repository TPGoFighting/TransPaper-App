import { router } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useMemo, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type TextInputProps } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { WhiteGridBackground } from '@/components/WhiteGridBackground';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/utils';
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
  const { bottom } = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-canvas">
      <WhiteGridBackground />
      <SafeAreaView edges={tab ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right']} style={{ flex: 1 }}>
        <View className="min-h-14 w-full max-w-[640px] flex-row items-center gap-2 self-center px-5 py-2">
          {!tab && (
            <Button variant="ghost" size="icon" className="-ml-2" accessibilityLabel="返回" onPress={() => {
              if (router.canGoBack()) router.back();
              else router.replace('/me');
            }}>
              <ArrowLeft size={22} color={colors.ink} />
            </Button>
          )}
          <Text accessibilityRole="header" className={cn('min-w-0 flex-1 font-extrabold', tab ? 'text-3xl' : 'text-2xl')}>{title}</Text>
          {action}
        </View>
        {!tab && <View className="w-full max-w-[640px] self-center px-5"><Separator /></View>}
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerClassName="w-full max-w-[640px] gap-3.5 self-center px-5 pt-3"
          contentContainerStyle={{ paddingBottom: tab ? 96 + bottom : 24 }}>
          {children}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

export function AccountSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="gap-3">{children}</CardContent>
    </Card>
  );
}

export function ActionButton({ label, onPress, disabled, secondary = false }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return (
    <Button disabled={disabled} onPress={onPress} variant={secondary ? 'secondary' : 'default'} className="h-auto min-h-11 py-2">
      <Text className="text-center">{label}</Text>
    </Button>
  );
}

export function Field({ label, className, multiline, style, ...props }: TextInputProps & { label: string }) {
  const { isDark } = useTheme();
  return (
    <View className="gap-1.5">
      <Text className="text-sm font-semibold">{label}</Text>
      <Input
        accessibilityLabel={label}
        keyboardAppearance={isDark ? 'dark' : 'light'}
        {...props}
        multiline={multiline}
        className={cn('bg-surface-subtle', multiline ? 'min-h-28' : 'h-auto min-h-11 py-2', className)}
        style={[multiline && { textAlignVertical: 'top' }, style]}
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
