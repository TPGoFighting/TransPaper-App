import { emailOTPClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { requireOptionalNativeModule } from 'expo';

import { BASE_URL } from '@/lib/config';

const hasSecureStore = Boolean(requireOptionalNativeModule('ExpoSecureStore'));
const hasExpoNetwork = Boolean(requireOptionalNativeModule('ExpoNetwork'));
export const hasExpoAuthDeps = hasSecureStore && hasExpoNetwork;
const memoryStore = new Map<string, string>();
const memoryStorage = {
  getItem: (key: string) => memoryStore.get(key) ?? null,
  setItem: (key: string, value: string) => { memoryStore.set(key, value); },
  getItemAsync: async (key: string) => memoryStorage.getItem(key),
  setItemAsync: async (key: string, value: string) => memoryStorage.setItem(key, value),
};
// eslint-disable-next-line @typescript-eslint/no-require-imports -- SecureStore is optional in older APKs.
const storage = hasSecureStore ? require('expo-secure-store') as typeof import('expo-secure-store') : memoryStorage;

// The Expo client registers its native network manager when the module loads.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Older APKs may lack ExpoNetwork.
const expoAuth = hasExpoAuthDeps ? require('@better-auth/expo/client') as typeof import('@better-auth/expo/client') : undefined;

export const authClient = createAuthClient({
  baseURL: BASE_URL,
  plugins: [
    emailOTPClient(),
    ...(expoAuth ? [expoAuth.expoClient({ scheme: 'tpaper', storagePrefix: 'tpaper', storage })] : []),
  ],
});
