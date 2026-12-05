import '../global.css';

import { Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ApkUpgradeModal } from '@/components/motion/ApkUpgradeModal';
import { OtaUpdateModal } from '@/components/motion/OtaUpdateModal';
import { ToastProvider } from '@/components/motion/ToastHost';
import { ActiveGenerationProvider, useActiveGeneration } from '@/context/ActiveGenerationContext';
import { AuthProvider } from '@/context/AuthProvider';
import { useNativeApkUpgrade } from '@/hooks/useNativeApkUpgrade';
import { OtaCheckContext, useOtaUpdate } from '@/hooks/useOtaUpdate';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';

if (Platform.OS !== 'web') void SplashScreen.preventAutoHideAsync().catch(() => {});

function OtaWatcher({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { generating, restoring } = useActiveGeneration();
  const suppressed = pathname.startsWith('/paper/') || generating || restoring;
  const update = useOtaUpdate(suppressed);
  const nativeApkUpgrade = useNativeApkUpgrade();
  const [manualApk, setManualApk] = useState(false);
  const nativeApkRef = useRef(nativeApkUpgrade);
  const updateRef = useRef(update);
  useLayoutEffect(() => {
    nativeApkRef.current = nativeApkUpgrade;
    updateRef.current = update;
  });
  const idleTab = pathname === '/' || pathname === '/library' || pathname === '/me';
  const settings = pathname === '/settings';
  const otaVisible = idleTab || (settings && (update.manual || (manualApk && nativeApkUpgrade.visible)));
  const apkVisible = !suppressed && update.status === 'idle' && nativeApkUpgrade.visible &&
    (idleTab || (settings && manualApk));

  const checkForUpdate = useCallback(async () => {
    if (await nativeApkRef.current.refresh()) {
      setManualApk(true);
      return true;
    }
    return updateRef.current.checkManually();
  }, []);

  const reopenApk = useCallback(() => {
    nativeApkRef.current.reopen();
    setManualApk(true);
  }, []);

  const apkRelease = nativeApkUpgrade.available ? nativeApkUpgrade.release : null;
  const contextValue = useMemo(
    () => ({ checkForUpdate, apkRelease, reopenApk }),
    [apkRelease, checkForUpdate, reopenApk],
  );

  return (
    <OtaCheckContext.Provider value={contextValue}>
      <OtaUpdateModal {...update} status={otaVisible ? update.status : 'idle'} />
      {nativeApkUpgrade.release && (
        <ApkUpgradeModal visible={apkVisible} release={nativeApkUpgrade.release}
          onDownload={nativeApkUpgrade.openDownload} onShare={nativeApkUpgrade.shareDownloadUrl}
          onDismiss={() => {
            nativeApkUpgrade.dismiss();
            setManualApk(false);
          }} />
      )}
      {children}
    </OtaCheckContext.Provider>
  );
}

const Navigation = memo(function Navigation() {
  const reduced = useReducedMotion();
  const { colors } = useTheme();
  useEffect(() => {
    if (Platform.OS !== 'web') void SplashScreen.hideAsync().catch(() => {});
  }, []);

  return (
    <Stack screenOptions={{ headerShown: false, animation: reduced ? 'fade' : 'default', contentStyle: { backgroundColor: colors.canvas } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="paper/[slug]" dangerouslySingular options={{ animation: reduced ? 'fade' : 'slide_from_right' }} />
    </Stack>
  );
});

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <ActiveGenerationProvider>
              <ToastProvider>
                <OtaWatcher>
                  <Navigation />
                </OtaWatcher>
              </ToastProvider>
            </ActiveGenerationProvider>
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
