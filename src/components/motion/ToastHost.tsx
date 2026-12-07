import { usePathname } from 'expo-router';
import { CircleAlert, CircleCheck, Info } from 'lucide-react-native';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ReduceMotion, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/apple/AppIcon';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, type ThemeColors } from '@/theme/tokens';

import { EASE_OUT } from './worklets';

type ToastTone = 'info' | 'success' | 'error';
type ToastOptions = { placement?: 'top' | 'bottom'; bottomOffset?: number };
type Toast = { message: string; tone: ToastTone; options?: ToastOptions };
type ShowToast = (message: string, tone?: ToastTone, options?: ToastOptions) => void;

const ToastContext = createContext<{ showToast: ShowToast; reportTabBarHeight: (height: number) => void } | null>(null);
const entering = FadeIn.duration(140).easing(EASE_OUT).reduceMotion(ReduceMotion.System);
const exiting = FadeOut.duration(120).easing(EASE_OUT).reduceMotion(ReduceMotion.System);

const tones = {
  info: { Icon: Info, sf: 'info.circle' },
  success: { Icon: CircleCheck, sf: 'checkmark.circle' },
  error: { Icon: CircleAlert, sf: 'exclamationmark.circle' },
} as const;


type ToastListener = {
  showToast: ShowToast;
  reportTabBarHeight: (height: number) => void;
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const listenerRef = useRef<ToastListener | null>(null);
  const pendingTabHeight = useRef(0);

  const showToast = useCallback<ShowToast>((message, tone = 'info', options) => {
    listenerRef.current?.showToast(message, tone, options);
  }, []);
  const reportTabBarHeight = useCallback((height: number) => {
    pendingTabHeight.current = height;
    listenerRef.current?.reportTabBarHeight(height);
  }, []);
  const context = useMemo(() => ({ showToast, reportTabBarHeight }), [reportTabBarHeight, showToast]);

  const register = useCallback((listener: ToastListener | null) => {
    listenerRef.current = listener;
    if (pendingTabHeight.current) listener?.reportTabBarHeight(pendingTabHeight.current);
  }, []);

  return (
    <ToastContext.Provider value={context}>
      {children}
      <ToastViewport register={register} />
    </ToastContext.Provider>
  );
}

function ToastViewport({ register }: { register: (listener: ToastListener | null) => void }) {
  const pathname = usePathname();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [toast, setToast] = useState<Toast | null>(null);
  const [visible, setVisible] = useState(false);
  const [tabBarHeight, setTabBarHeight] = useState(0);
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());

  useEffect(() => {
    register({
      showToast: (message, tone = 'info', options) => {
        setToast({ message, tone, options });
        setVisible(true);
      },
      reportTabBarHeight: (height) => setTabBarHeight(height),
    });
    return () => register(null);
  }, [register]);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setVisible(false), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  const tone = tones[toast.tone];
  const onTab = pathname === '/' || pathname === '/library' || pathname === '/me';
  const aboveContent = keyboardVisible || pathname === '/auth' || pathname === '/feedback' || pathname.startsWith('/paper/');
  const placement = toast.options?.placement ?? (aboveContent ? 'top' : 'bottom');
  const bottomOffset = toast.options?.bottomOffset ?? (onTab ? tabBarHeight : 0);

  return (
    <View collapsable={false} pointerEvents="none" style={[styles.host, {
      left: insets.left + spacing.xl,
      right: insets.right + spacing.xl,
    }, placement === 'top'
      ? { top: insets.top + spacing.md }
      : { bottom: insets.bottom + bottomOffset + spacing.md }]}>
      {visible && (
        <Animated.View entering={reduced ? undefined : entering} exiting={reduced ? undefined : exiting}
          accessibilityLiveRegion="polite" style={styles.toast}>
          <AppIcon sf={tone.sf} fallback={tone.Icon} color={colors.ink} size={18} weight="semibold" />
          <Text style={styles.message}>{toast.message}</Text>
        </Animated.View>
      )}
    </View>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast 必须在 ToastProvider 内使用');
  return context;
}

const createStyles = (colors: ThemeColors, isDark: boolean) => StyleSheet.create({
  host: {
    position: 'absolute',
    alignItems: 'center',
    zIndex: 100,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    ...(Platform.OS !== 'android'
      ? { shadowColor: colors.scrim, shadowOpacity: isDark ? 0.34 : 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } }
      : { elevation: 4 }),
  },
  message: { flexShrink: 1, color: colors.ink, fontSize: 14, fontWeight: '500' },
});
