import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { BASE_URL, clearPapersMemoryCache } from '@/api/tpaper';
import { authClient, hasExpoAuthDeps } from '@/lib/auth-client';
import { notifyProgressSynced, syncAllProgressWithCloud } from '@/lib/progress-sync';
import { clearUserExamRecords, saveCachedPapersCatalog } from '@/storage/exam-store';

type Session = NonNullable<ReturnType<typeof authClient.useSession>['data']>;
export type ProfileDetails = { name: string; school: string; grade: string };
type Profile = Partial<ProfileDetails> & {
  isAdmin?: boolean;
  role?: string;
  membershipTier?: string;
  membershipExpiresAt?: number | null;
  isPaidMember?: boolean;
  credits?: number;
  billingMode?: string;
  freeRemaining?: { uploads: number; mocks: number };
};
type Provider = 'emailOtp' | 'github' | 'google';
type Providers = Record<Provider, boolean>;

async function authedFetch(path: string, init?: RequestInit): Promise<Response> {
  if (!path.startsWith('/api/')) throw new Error('无效的 API 路径');
  const headers = new Headers(init?.headers);
  if (Platform.OS !== 'web') {
    const cookie = hasExpoAuthDeps && typeof authClient.getCookie === 'function' ? await authClient.getCookie() : '';
    if (cookie) headers.set('Cookie', cookie);
  }
  const controller = init?.signal ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), 12_000) : undefined;
  try {
    return await fetch(BASE_URL + path, {
      ...init, headers, signal: init?.signal ?? controller?.signal,
      credentials: Platform.OS === 'web' ? 'include' : 'omit',
    });
  } finally {
    clearTimeout(timer);
  }
}

const AuthContext = createContext<{
  session: Session | null;
  pending: boolean;
  profile: Profile | null;
  providers: Providers;
  refreshProfile: () => Promise<void>;
  updateProfile: (details: ProfileDetails, accountId?: string) => Promise<void>;
  signOut: () => Promise<void>;
  authedFetch: typeof authedFetch;
} | null>(null);

function isEnabled(payload: unknown, provider: Provider): boolean {
  if (Array.isArray(payload)) return payload.includes(provider);
  if (!payload || typeof payload !== 'object' || !(provider in payload)) return false;
  const value = (payload as Partial<Record<Provider, unknown>>)[provider];
  return value === true || (typeof value === 'object' && value !== null && 'enabled' in value && value.enabled === true);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data: session, isPending: pending } = authClient.useSession();
  const userId = session?.user.id;
  const [storedProfile, setProfile] = useState<{ userId: string; data: Profile } | null>(null);
  const [providers, setProviders] = useState<Providers>({ emailOtp: false, github: false, google: false });
  const request = useRef(0);
  const prevUserId = useRef<string | undefined | null>(null);
  const lastSyncAt = useRef(0);

  useEffect(() => {
    if (prevUserId.current === null) {
      prevUserId.current = userId;
      return;
    }
    if (prevUserId.current !== userId) {
      prevUserId.current = userId;
      clearPapersMemoryCache();
      void saveCachedPapersCatalog([]).catch(() => {});
    }
  }, [userId]);

  const refreshProfile = useCallback(async () => {
    const id = ++request.current;
    if (!userId) return;
    const response = await authedFetch('/api/me/profile');
    const result = await response.json();
    if (!response.ok || result.success === false) throw new Error('加载个人资料失败');
    if (request.current === id) setProfile({ userId, data: result.profile ?? result });
  }, [userId]);

  useEffect(() => {
    void refreshProfile().catch(() => {});
    return () => { request.current += 1; };
  }, [refreshProfile]);

  useEffect(() => {
    if (!userId) return;
    lastSyncAt.current = Date.now();
    void syncAllProgressWithCloud(authedFetch, userId).catch(() => {});

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      const now = Date.now();
      if (now - lastSyncAt.current < 30_000) return;
      lastSyncAt.current = now;
      void syncAllProgressWithCloud(authedFetch, userId).catch(() => {});
    });
    return () => sub.remove();
  }, [userId]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(BASE_URL + '/api/auth/providers', { signal: controller.signal }).then(async (response) => {
      if (!response.ok) return;
      const json = await response.json();
      const values = json.providers ?? json;
      setProviders({
        emailOtp: isEnabled(values, 'emailOtp'),
        github: isEnabled(values, 'github'),
        google: isEnabled(values, 'google'),
      });
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  const updateProfile = useCallback(async (details: ProfileDetails, accountId = userId) => {
    const init = {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(details),
    };
    let response = await authedFetch('/api/me/profile', { ...init, method: 'PATCH' });
    if (response.status === 405) response = await authedFetch('/api/me/profile', { ...init, method: 'PUT' });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success === false) throw new Error('保存个人资料失败');
    if (accountId) {
      request.current += 1;
      setProfile({ userId: accountId, data: payload?.profile ?? details });
    }
  }, [userId]);

  const signOut = useCallback(async () => {
    const signingOutUserId = userId;
    const result = await authClient.signOut();
    if (result.error) throw new Error('退出登录失败');
    request.current += 1;
    clearPapersMemoryCache();
    void saveCachedPapersCatalog([]).catch(() => {});
    if (signingOutUserId) {
      await clearUserExamRecords(signingOutUserId).catch(() => {});
      notifyProgressSynced();
    }
    setProfile(null);
  }, [userId]);

  const profile = useMemo(() => (storedProfile?.userId === userId ? storedProfile?.data ?? null : null), [storedProfile, userId]);
  const value = useMemo(() => ({
    session: session ?? null,
    pending,
    profile,
    providers,
    refreshProfile,
    updateProfile,
    signOut,
    authedFetch,
  }), [pending, profile, providers, refreshProfile, session, signOut, updateProfile]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('Missing AuthProvider');
  return auth;
}
