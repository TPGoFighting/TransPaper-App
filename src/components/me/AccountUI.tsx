import { router } from 'expo-router';
import type { SFSymbol, SymbolWeight } from 'expo-symbols';
import { ChevronLeft, type LucideIcon } from 'lucide-react-native';
import { type ComponentProps, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/apple/AppIcon';
import { GlassSurface } from '@/components/apple/GlassSurface';
import { PressableScale } from '@/components/motion/PressableScale';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/utils';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/tokens';

export function NeutralIconBadge({
  sf,
  fallback,
  iconColor,
  size = 16,
  weight = 'medium',
  dimmed = false,
}: {
  sf: SFSymbol;
  fallback: LucideIcon;
  iconColor?: string;
  size?: number;
  weight?: SymbolWeight;
  dimmed?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.iconBadge,
        {
          backgroundColor: colors.surfaceSubtle,
          borderColor: colors.border,
          opacity: dimmed ? 0.45 : 1,
        },
      ]}>
      <AppIcon sf={sf} fallback={fallback} size={size} color={iconColor ?? colors.ink} weight={weight} strokeWidth={1.85} />
    </View>
  );
}

export function AccountScreen({ title, children, action, tab = false, keyboardAvoiding = false, grouped = true }: {
  title: string; children: ReactNode; action?: ReactNode; tab?: boolean; keyboardAvoiding?: boolean; grouped?: boolean;
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const screenBg = grouped ? colors.groupedCanvas : colors.canvas;
  return (
    <View style={{ flex: 1, backgroundColor: screenBg }}>
      <SafeAreaView edges={tab ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right']} style={{ flex: 1 }}>
        <View className={cn('min-h-[56px] w-full max-w-[640px] flex-row items-center gap-3 self-center px-6 py-2', tab && 'min-h-[60px] px-6 pt-3 pb-1')}>
          {!tab && (
            <PressableScale
              accessibilityLabel="返回"
              style={styles.backTouch}
              onPress={() => {
                if (router.canGoBack()) router.back();
                else router.replace('/me');
              }}>
              <GlassSurface
                glassStyle="regular"
                interactive
                fallbackColor={colors.surface}
                fallbackBorderColor={colors.border}
                style={[
                  styles.backButton,
                  Platform.OS !== 'android' && {
                    shadowColor: colors.scrim,
                    shadowOpacity: isDark ? 0.22 : 0.05,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 2 },
                  },
                ]}>
                <AppIcon sf="chevron.left" fallback={ChevronLeft} size={20} weight="semibold" color={colors.ink} />
              </GlassSurface>
            </PressableScale>
          )}
          <Text accessibilityRole="header" style={tab ? typography.display : typography.screenTitle}
            className="min-w-0 flex-1" numberOfLines={1}>{title}</Text>
          {action}
        </View>
        <AccountScrollView keyboardAvoiding={keyboardAvoiding} bottomPadding={tab ? 120 + insets.bottom : 28}
          contentContainerClassName={cn(
            'w-full max-w-[640px] gap-5 self-center px-6 pb-6 pt-3', tab && 'gap-5 px-6 pt-2',
          )}>
          {children}
        </AccountScrollView>
      </SafeAreaView>
    </View>
  );
}

export function GroupedSection({
  title,
  right,
  children,
  className,
  contentPadding = false,
}: {
  title?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  contentPadding?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View className="gap-2">
      {(title || right) && (
        <View className="flex-row items-center justify-between gap-2 px-1">
          {title ? (
            <Text accessibilityRole="header" className="text-[13px] font-medium text-text-secondary">
              {title}
            </Text>
          ) : <View />}
          {right}
        </View>
      )}
      <View
        className={cn(contentPadding ? 'p-4' : 'px-4', className)}
        style={{
          backgroundColor: colors.surface,
          borderRadius: 20,
          borderCurve: 'continuous',
          overflow: 'hidden',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
        }}>
        {children}
      </View>
    </View>
  );
}

export function AccountScrollView({ children, contentContainerClassName, keyboardAvoiding = true, bottomPadding }: {
  children: ReactNode; contentContainerClassName: string; keyboardAvoiding?: boolean; bottomPadding?: number;
}) {
  const scrollView = (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerClassName={contentContainerClassName}
      contentContainerStyle={bottomPadding === undefined ? undefined : { paddingBottom: bottomPadding }}>
      {children}
    </ScrollView>
  );
  if (!keyboardAvoiding) return scrollView;
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
      {scrollView}
    </KeyboardAvoidingView>
  );
}

export function AccountSection({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader><CardTitle className="font-semibold">{title}</CardTitle></CardHeader>
      <CardContent className="gap-2.5">{children}</CardContent>
    </Card>
  );
}

export function ActionButton({ label, onPress, disabled, secondary = false, icon, className }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; icon?: ReactNode; className?: string;
}) {
  const { colors } = useTheme();
  return (
    <Button
      disabled={disabled}
      onPress={onPress}
      variant={secondary ? 'outline' : 'default'}
      style={
        secondary
          ? {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
              borderWidth: StyleSheet.hairlineWidth,
            }
          : { backgroundColor: colors.primary }
      }
      className={cn('rounded-full', secondary ? 'min-h-[44px]' : 'min-h-[48px]', 'py-1.5', className)}>
      {icon}
      <Text style={{ color: secondary ? colors.ink : colors.onPrimary }} className="text-center font-semibold">
        {label}
      </Text>
    </Button>
  );
}

export function Field({ label, errorMessage, className, multiline, style, ...props }:
  Omit<ComponentProps<typeof Input>, 'error'> & { label: string; errorMessage?: string }) {
  const { isDark } = useTheme();
  return (
    <View className="gap-1.5">
      <Text className="text-[13px] leading-[18px] font-medium text-text-secondary">{label}</Text>
      <Input
        accessibilityLabel={label}
        keyboardAppearance={isDark ? 'dark' : 'light'}
        {...props}
        error={!!errorMessage}
        multiline={multiline}
        className={cn('bg-surface-subtle', multiline ? 'min-h-24' : 'min-h-[44px]', className)}
        style={[multiline && { textAlignVertical: 'top' }, style]}
      />
      {errorMessage ? <Text accessibilityRole="alert" className="text-sm text-red-text">{errorMessage}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  backTouch: { width: 44, height: 44, minWidth: 44, minHeight: 44, borderRadius: 22 },
  backButton: {
    width: 44, height: 44, borderRadius: 22,
    overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
  },
});
