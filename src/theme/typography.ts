export type FontPreset = 'system' | 'serif' | 'compact' | 'mono';

export const FONT_SCALE_MIN = 0.85;
export const FONT_SCALE_MAX = 1.25;
export const FONT_SCALE_STEP = 0.05;
export const DEFAULT_FONT_SCALE = 1;
export const DEFAULT_FONT_PRESET: FontPreset = 'system';
export const FONT_SCALE_STEPS = [0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25] as const;

export const FONT_PRESET_OPTIONS: readonly {
  key: FontPreset;
  label: string;
  sample: string;
}[] = [
  { key: 'system', label: '系统默认', sample: '清晰现代' },
  { key: 'serif', label: '书卷宋体', sample: '纸质阅读感' },
  { key: 'compact', label: '紧凑无衬线', sample: '高密度刷题' },
  { key: 'mono', label: '等宽字体', sample: '公式与代码' },
];

export function isFontPreset(value: unknown): value is FontPreset {
  return value === 'system' || value === 'serif' || value === 'compact' || value === 'mono';
}

export function clampFontScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FONT_SCALE;
  const clamped = Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, value));
  const stepped = Math.round(clamped / FONT_SCALE_STEP) * FONT_SCALE_STEP;
  return Number(stepped.toFixed(2));
}

export function scaleFontSize(base: number, scale: number): number {
  return Math.round(base * clampFontScale(scale) * 2) / 2;
}

export function resolveAppFontFamily(preset: FontPreset, os: string): string | undefined {
  switch (preset) {
    case 'system':
      return undefined;
    case 'serif':
      return os === 'ios'
        ? 'Songti SC'
        : os === 'web'
          ? '"Songti SC", "Noto Serif SC", Georgia, serif'
          : 'serif';
    case 'compact':
      return os === 'android'
        ? 'sans-serif-condensed'
        : os === 'ios'
          ? 'PingFang SC'
          : 'system-ui, sans-serif';
    case 'mono':
      return os === 'ios'
        ? 'Menlo'
        : os === 'web'
          ? 'ui-monospace, "JetBrains Mono", monospace'
          : 'monospace';
  }
}

export function resolveWebFontFamily(preset: FontPreset): string {
  switch (preset) {
    case 'system':
      return 'system-ui, sans-serif';
    case 'serif':
      return '"Songti SC", "Noto Serif SC", Georgia, serif';
    case 'compact':
      return '"PingFang SC", "Roboto Condensed", system-ui, sans-serif';
    case 'mono':
      return 'ui-monospace, "JetBrains Mono", monospace';
  }
}

const TAILWIND_FONT_SIZE_MAP: Readonly<Record<string, { fontSize: number; lineHeight?: number }>> = {
  'text-xs': { fontSize: 11.5, lineHeight: 16 },
  'text-sm': { fontSize: 13, lineHeight: 19 },
  'text-base': { fontSize: 14.5, lineHeight: 21 },
  'text-lg': { fontSize: 16.5, lineHeight: 24 },
  'text-xl': { fontSize: 18.5, lineHeight: 26 },
  'text-2xl': { fontSize: 22, lineHeight: 30 },
};

export function extractTailwindFontSize(className?: string): { fontSize: number; lineHeight?: number } | undefined {
  if (!className) return undefined;
  let matched: { fontSize: number; lineHeight?: number } | undefined;
  for (const token of className.split(/\s+/)) {
    if (!token) continue;
    const named = TAILWIND_FONT_SIZE_MAP[token];
    if (named) {
      matched = named;
      continue;
    }
    const arbitrary = /^text-\[(\d+(?:\.\d+)?)px\]$/.exec(token);
    if (arbitrary) {
      const size = Number(arbitrary[1]);
      if (Number.isFinite(size) && size > 0) {
        matched = { fontSize: size };
      }
    }
  }
  return matched;
}
