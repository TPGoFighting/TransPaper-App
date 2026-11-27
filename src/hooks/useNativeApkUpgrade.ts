import * as Updates from 'expo-updates';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Share } from 'react-native';

import { BASE_URL } from '@/api/tpaper';

const CHECK_INTERVAL_MS = 60_000;
const semver = /^\d+\.\d+\.\d+$/;

export type NativeApkRelease = {
  latestVersion: string;
  runtimeVersion: string;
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
  const currentRuntime = Updates.runtimeVersion;
  const enabled = Platform.OS !== 'web' && !__DEV__;
  const [release, setRelease] = useState<NativeApkRelease | null>(null);
  const [dismissed, setDismissed] = useState(false);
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
        typeof latest.latestVersion !== 'string' || !latest.latestVersion ||
        typeof latest.apkUrl !== 'string' || !latest.apkUrl ||
        compareSemver(currentRuntime, latest.runtimeVersion) >= 0
      ) {
        setRelease(null);
        return false;
      }

      const notes: unknown[] = Array.isArray(latest.releaseNotes) ? latest.releaseNotes
        : typeof latest.releaseNotes === 'string' ? latest.releaseNotes.split(/\r?\n/) : [];
      setRelease({
        latestVersion: latest.latestVersion,
        runtimeVersion: latest.runtimeVersion,
        apkUrl: latest.apkUrl,
        releaseNotes: notes.filter((note): note is string => typeof note === 'string'),
      });
      if (manual) setDismissed(false);
      return true;
    } catch {
      return false;
    }
  }, [currentRuntime, enabled]);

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

  async function openDownload() {
    if (release) await Linking.openURL(release.apkUrl);
  }

  async function shareDownloadUrl() {
    if (release) await Share.share({ message: `TransPaper v${release.latestVersion} 安装包\n${release.apkUrl}` });
  }

  return {
    available: release !== null,
    visible: release !== null && !dismissed,
    release,
    openDownload,
    shareDownloadUrl,
    reopen: () => setDismissed(false),
    dismiss: () => setDismissed(true),
    refresh: () => check(true),
  };
}
