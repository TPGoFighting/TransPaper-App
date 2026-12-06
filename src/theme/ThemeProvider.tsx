import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, useColorScheme } from 'react-native';
import { Uniwind } from 'uniwind';

import { darkColors, lightColors, type ThemeColors } from './tokens';
import {
  clampFontScale, DEFAULT_FONT_PRESET, DEFAULT_FONT_SCALE, isFontPreset,
  resolveAppFontFamily, resolveWebFontFamily, type FontPreset,
} from './typography';

type ThemeMode = 'light' | 'dark' | 'system';
const key = '@tpaper/theme-mode';
const fontScaleKey = '@tpaper/font-scale';
const fontPresetKey = '@tpaper/font-preset';

const ThemeContext = createContext<{
  mode: ThemeMode;
  isDark: boolean;
  colors: ThemeColors;
  setMode: (mode: ThemeMode) => Promise<void>;
  fontScale: number;
  setFontScale: (scale: number) => Promise<void>;
  fontPreset: FontPreset;
  setFontPreset: (preset: FontPreset) => Promise<void>;
  appFontFamily: string | undefined;
  webFontFamily: string;
} | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode | null>(null);
  const [fontScale, setFontScaleState] = useState<number>(DEFAULT_FONT_SCALE);
  const [fontPreset, setFontPresetState] = useState<FontPreset>(DEFAULT_FONT_PRESET);
  const system = useColorScheme();

  useEffect(() => {
    let active = true;
    void Promise.all([
      AsyncStorage.getItem(key).catch(() => null),
      AsyncStorage.getItem(fontScaleKey).catch(() => null),
      AsyncStorage.getItem(fontPresetKey).catch(() => null),
    ]).then(([savedMode, savedScale, savedPreset]) => {
      if (!active) return;
      const initialMode = savedMode === 'light' || savedMode === 'dark' ? savedMode : 'system';
      Uniwind.setTheme(initialMode);
      setModeState(initialMode);
      if (savedScale !== null) {
        const parsed = Number(savedScale);
        if (Number.isFinite(parsed)) setFontScaleState(clampFontScale(parsed));
      }
      if (isFontPreset(savedPreset)) {
        setFontPresetState(savedPreset);
      }
    });
    return () => { active = false; };
  }, []);

  const setMode = useCallback(async (next: ThemeMode) => {
    Uniwind.setTheme(next);
    setModeState(next);
    await AsyncStorage.setItem(key, next);
  }, []);

  const setFontScale = useCallback(async (next: number) => {
    const normalized = clampFontScale(next);
    setFontScaleState(normalized);
    await AsyncStorage.setItem(fontScaleKey, String(normalized));
  }, []);

  const setFontPreset = useCallback(async (next: FontPreset) => {
    setFontPresetState(next);
    await AsyncStorage.setItem(fontPresetKey, next);
  }, []);

  const isDark = mode === 'dark' || (mode === 'system' && system === 'dark');
  const appFontFamily = useMemo(() => resolveAppFontFamily(fontPreset, Platform.OS), [fontPreset]);
  const webFontFamily = useMemo(() => resolveWebFontFamily(fontPreset), [fontPreset]);

  const value = useMemo(() => mode === null ? null : ({
    mode,
    isDark,
    colors: isDark ? darkColors : lightColors,
    setMode,
    fontScale,
    setFontScale,
    fontPreset,
    setFontPreset,
    appFontFamily,
    webFontFamily,
  }), [appFontFamily, fontPreset, fontScale, isDark, mode, setFontPreset, setFontScale, setMode, webFontFamily]);

  if (value === null) return null;

  return (
    <ThemeContext.Provider value={value}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('Missing ThemeProvider');
  return theme;
}
