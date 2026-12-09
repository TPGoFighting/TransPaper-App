import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Share } from 'react-native';

import { BASE_URL } from '@/api/tpaper';

const CHECK_INTERVAL_MS = 60_000;
const semver = /^\d+\.\d+\.\d+$/;

export type NativeApkRelease = {
  latestVersion: string;
  runtimeVersion: string;
  minNativeRuntimeVersion?: string;
  apkUrl: string;
  releaseNotes: string[];
};

function compareSemver(a: string, b: string) {
  const right = b.split('.').map(Number);
  for (const [index, left] of a.split('.').map(Number).entries()) {
    if (left !== right[index]) return left - right[index];
  }
  return 0;
}

export function useNativeApkUpgrade() {
  const appVersion = Constants.expoConfig?.version ?? '1.5.1';
  const currentRuntime = Updates.runtimeVersion;
  const enabled = Platform.OS !== 'web' && !__DEV__;
  const [candidate, setCandidate] = useState<{ release: NativeApkRelease; needsUpgrade: boolean } | null>(null);
  const [promptRequested, setPromptRequested] = useState<boolean | null>(null);
  const lastCheckAt = useRef(-Infinity);
  const request = useRef<AbortController | null>(null);

  const check = useCallback(async (manual: boolean) => {
    if (!enabled || (!manual && Date.now() - lastCheckAt.current < CHECK_INTERVAL_MS)) return false;

    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    lastCheckAt.current = Date.now();
    try {
      const response = await fetch(`${BASE_URL}/api/app/latest`, { signal: controller.signal });
      if (!response.ok) return false;
      const latest = await response.json();
      if (controller.signal.aborted) return false;
      if (
        typeof currentRuntime !== 'string' || !semver.test(currentRuntime) ||
        typeof latest?.runtimeVersion !== 'string' || !semver.test(latest.runtimeVersion) ||
        typeof latest.latestVersion !== 'string' || !semver.test(latest.latestVersion) ||
        typeof latest.apkUrl !== 'string' || !latest.apkUrl
      ) {
        setCandidate(null);
        return false;
      }

      const minimum = latest.minNativeRuntimeVersion;
      const minNativeRuntimeVersion = typeof minimum === 'string' && semver.test(minimum) ? minimum : undefined;
      const requiresNative = minNativeRuntimeVersion !== undefined && compareSemver(currentRuntime, minNativeRuntimeVersion) < 0;
      if (!requiresNative && compareSemver(currentRuntime, latest.runtimeVersion) >= 0) {
        setCandidate(null);
        return false;
      }

      const effectiveVersion = requiresNative || !semver.test(appVersion) ? currentRuntime : appVersion;
      const needsUpgrade = requiresNative || compareSemver(effectiveVersion, latest.latestVersion) < 0;
      const notes: unknown[] = Array.isArray(latest.releaseNotes) ? latest.releaseNotes
        : typeof latest.releaseNotes === 'string' ? latest.releaseNotes.split(/\r?\n/) : [];
      setCandidate({
        needsUpgrade,
        release: {
          latestVersion: latest.latestVersion,
          runtimeVersion: latest.runtimeVersion,
          minNativeRuntimeVersion,
          apkUrl: latest.apkUrl,
          releaseNotes: notes.filter((note): note is string => typeof note === 'string'),
        },
      });
      // Manual checks can fall through to OTA. Only the APK entry opens an optional install.
      if (manual && needsUpgrade) setPromptRequested(null);
      return needsUpgrade;
    } catch {
      return false;
    }
  }, [appVersion, currentRuntime, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const initialCheck = setTimeout(() => void check(false), 0);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check(false);
    });
    return () => {
      clearTimeout(initialCheck);
      subscription.remove();
      request.current?.abort();
      lastCheckAt.current = -Infinity;
    };
  }, [check, enabled]);

  const release = candidate?.release ?? null;

  async function openDownload() {
    if (release) await Linking.openURL(release.apkUrl);
  }

  async function shareDownloadUrl() {
    if (release) await Share.share({ message: `TransPaper v${release.latestVersion} 安装包\n${release.apkUrl}` });
  }

  return {
    available: release !== null,
    visible: candidate !== null && (promptRequested ?? candidate.needsUpgrade),
    release,
    openDownload,
    shareDownloadUrl,
    reopen: () => setPromptRequested(true),
    dismiss: () => setPromptRequested(false),
    refresh: () => check(true),
  };
}
