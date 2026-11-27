import * as Updates from 'expo-updates';
import { createContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import type { NativeApkRelease } from '@/hooks/useNativeApkUpgrade';

export const OtaCheckContext = createContext<{
  checkForUpdate: () => Promise<boolean>;
  apkRelease: NativeApkRelease | null;
  reopenApk: () => void;
} | null>(null);

const CHECK_INTERVAL_MS = 60_000;

export type OtaStatus = 'idle' | 'available' | 'downloading' | 'ready' | 'error';

export function useOtaUpdate(suppressed: boolean) {
  const {
    isUpdateAvailable, isUpdatePending, isDownloading,
    downloadProgress, downloadError, isStartupProcedureRunning,
  } = Updates.useUpdates();
  const enabled = Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled;
  const [available, setAvailable] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [manual, setManual] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const lastCheckAt = useRef(-Infinity);
  const checking = useRef(false);
  const confirming = useRef(false);
  const dismissedForSession = useRef(false);
  const [downloaded, setDownloaded] = useState(false);

  const suppressedRef = useRef(suppressed);
  useLayoutEffect(() => { suppressedRef.current = suppressed; }, [suppressed]);

  useEffect(() => {
    if (!enabled || dismissed || fetching || isStartupProcedureRunning || isDownloading || isUpdatePending) return;

    let disposed = false;
    let appState = AppState.currentState;

    async function checkForUpdate() {
      const now = Date.now();
      if (checking.current || confirming.current || now - lastCheckAt.current < CHECK_INTERVAL_MS) return;

      checking.current = true;
      lastCheckAt.current = now;
      try {
        const update = await Updates.checkForUpdateAsync();
        if (!disposed) setAvailable(update.isAvailable || update.isRollBackToEmbedded);
      } catch {
        // A failed background check can be retried on the next eligible foreground.
      } finally {
        checking.current = false;
      }
    }

    if (!appState || appState === 'active') void checkForUpdate();
    const subscription = AppState.addEventListener('change', (nextState) => {
      const becameActive = nextState === 'active' && appState !== 'active';
      appState = nextState;
      if (becameActive) void checkForUpdate();
    });

    return () => {
      disposed = true;
      subscription.remove();
    };
  }, [dismissed, enabled, fetching, isDownloading, isStartupProcedureRunning, isUpdatePending]);

  const nativeError = downloadError && !isDownloading && !isUpdatePending
    ? '下载失败，请检查网络后重试。'
    : '';
  const visibleError = errorMessage || nativeError;
  let status: OtaStatus = 'idle';
  if (enabled && !dismissed) {
    if (fetching) status = 'downloading';
    else if (errorMessage) status = 'error';
    else if (isUpdatePending || downloaded) status = 'ready';
    else if (isDownloading) status = 'downloading';
    else if (nativeError) status = 'error';
    else if (available || isUpdateAvailable) status = 'available';
  }

  async function checkManually() {
    if (!enabled) throw new Error('当前构建不支持在线更新');
    if (confirming.current || checking.current || isStartupProcedureRunning) throw new Error('正在检查更新，请稍后再试');
    if (!isUpdatePending && !downloaded && !available && !isUpdateAvailable) {
      checking.current = true;
      lastCheckAt.current = Date.now();
      try {
        const result = await Updates.checkForUpdateAsync();
        if (!result.isAvailable && !result.isRollBackToEmbedded) return false;
        setAvailable(true);
      } finally {
        checking.current = false;
      }
    }
    dismissedForSession.current = false;
    setDismissed(false);
    setManual(true);
    return true;
  }

  async function onConfirm() {
    if (suppressedRef.current || confirming.current || dismissedForSession.current) return;
    if (status !== 'available' && status !== 'ready' && status !== 'error') return;

    confirming.current = true;
    setErrorMessage('');
    let canRestart = isUpdatePending || downloaded;
    try {
      if (!canRestart) {
        setFetching(true);
        const result = await Updates.fetchUpdateAsync();
        if (!result.isNew && !result.isRollBackToEmbedded) {
          setErrorMessage('未能下载新版本，请重试或稍后更新。');
          return;
        }
        setDownloaded(true);
        canRestart = true;
      }
      if (!dismissedForSession.current && !suppressedRef.current) await Updates.reloadAsync();
    } catch {
      setErrorMessage(canRestart
        ? '新版本已下载，重启失败。请重试或稍后重启。'
        : '下载失败，请检查网络后重试。');
    } finally {
      confirming.current = false;
      setFetching(false);
    }
  }

  function onDismiss() {
    dismissedForSession.current = true;
    setDismissed(true);
    setManual(false);
  }

  return {
    status: suppressed ? 'idle' as const : status,
    manual,
    checkManually,
    progress: downloadProgress ?? 0,
    errorMessage: status === 'error' ? visibleError : '',
    onConfirm,
    onDismiss,
  };
}
// TransPaper interactive OTA prompt
