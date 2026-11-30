import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { Uniwind } from 'uniwind';

import { darkColors, lightColors, type ThemeColors } from './tokens';

type ThemeMode = 'light' | 'dark' | 'system';
const key = '@tpaper/theme-mode';
const ThemeContext = createContext<{
  mode: ThemeMode;
  isDark: boolean;
  colors: ThemeColors;
  setMode: (mode: ThemeMode) => Promise<void>;
} | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('system');
  const changed = useRef(false);
  const system = useColorScheme();
  const isDark = mode === 'dark' || (mode === 'system' && system === 'dark');

  useLayoutEffect(() => {
    Uniwind.setTheme(mode);
  }, [mode]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).then((saved) => {
      if (active && !changed.current && (saved === 'light' || saved === 'dark' || saved === 'system')) {
        setModeState(saved);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function setMode(next: ThemeMode) {
    changed.current = true;
    setModeState(next);
    await AsyncStorage.setItem(key, next);
  }

  return (
    <ThemeContext.Provider value={{ mode, isDark, colors: isDark ? darkColors : lightColors, setMode }}>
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
