import { CircleAlert, CircleCheck, Info } from 'lucide-react-native';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown, ReduceMotion, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme/ThemeProvider';
import { radii, spacing, type ThemeColors } from '@/theme/tokens';

import { EASE_OUT } from './worklets';

type ToastTone = 'info' | 'success' | 'error';
type Toast = { message: string; tone: ToastTone };
type ShowToast = (message: string, tone?: ToastTone) => void;

const ToastContext = createContext<{ showToast: ShowToast } | null>(null);
const entering = FadeInDown.duration(300).easing(EASE_OUT).reduceMotion(ReduceMotion.System);
const exiting = FadeOutDown.duration(240).easing(EASE_OUT).reduceMotion(ReduceMotion.System);


export function ToastProvider({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tones = {
    info: { Icon: Info, ink: colors.blueAccent, surface: colors.blueSoft, border: colors.blueBorder },
    success: { Icon: CircleCheck, ink: colors.green, surface: colors.greenSoft, border: colors.greenBorder },
    error: { Icon: CircleAlert, ink: colors.red, surface: colors.redSoft, border: colors.redBorder },
  };
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [toast, setToast] = useState<Toast | null>(null);
  const showToast = useCallback<ShowToast>((message, tone = 'info') => setToast({ message, tone }), []);
  const context = useMemo(() => ({ showToast }), [showToast]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const tone = toast ? tones[toast.tone] : null;

  return (
    <ToastContext.Provider value={context}>
      {children}
      <View pointerEvents="none" style={[styles.host, { bottom: insets.bottom + 76 }]}>
        {toast && tone && (
          <Animated.View entering={reduced ? undefined : entering} exiting={reduced ? undefined : exiting} accessibilityLiveRegion="polite"
            style={[styles.toast, { backgroundColor: tone.surface, borderColor: tone.border }]}
          >
            <tone.Icon color={tone.ink} size={20} />
            <Text style={styles.message}>{toast.message}</Text>
          </Animated.View>
        )}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast 必须在 ToastProvider 内使用');
  return context;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  host: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    alignItems: 'center',
    zIndex: 100,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  message: { flexShrink: 1, color: colors.ink, fontSize: 14 },
});
