import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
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
  const [mode, setModeState] = useState<ThemeMode | null>(null);
  const system = useColorScheme();

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).catch(() => null).then((saved) => {
      if (!active) return;
      const initialMode = saved === 'light' || saved === 'dark' ? saved : 'system';
      Uniwind.setTheme(initialMode);
      setModeState(initialMode);
    });
    return () => { active = false; };
  }, []);

  async function setMode(next: ThemeMode) {
    Uniwind.setTheme(next);
    setModeState(next);
    await AsyncStorage.setItem(key, next);
  }

  if (mode === null) return null;
  const isDark = mode === 'dark' || (mode === 'system' && system === 'dark');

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
