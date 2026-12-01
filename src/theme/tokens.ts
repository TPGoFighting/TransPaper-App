export const lightColors = {
  placeholder: '#64748B',
  inputBorder: '#59697E',
  inputFill: '#F8FAFC',
  blueText: '#1D4ED8',
  redText: '#B91C1C',
  orangeText: '#9A3412',
  yellowText: '#854D0E',
  greenText: '#047857',
  canvas: '#FFFFFF',
  surface: '#FFFFFF',
  primary: '#0F172A',
  onPrimary: '#FFFFFF',
  scrim: '#0F172A',
  overlay: 'rgba(15, 23, 42, 0.48)',
  violetSoft: '#F0EEFF',
  violet: '#6245AD',
  ink: '#0F172A',
  surfaceSubtle: '#F8FAFC',
  border: '#E2E8F0',
  textSecondary: '#475569',
  textMuted: '#94A3B8',
  blueSoft: '#EFF6FF',
  blueSurface: '#DBEAFE',
  blueBorder: '#93C5FD',
  blueAccent: '#2563EB',
  red: '#DC2626',
  redSoft: '#FEF2F2',
  redBorder: '#FECACA',
  orange: '#EA580C',
  orangeSoft: '#FFF7ED',
  orangeBorder: '#FED7AA',
  yellow: '#CA8A04',
  yellowSoft: '#FEFCE8',
  yellowBorder: '#FEF08A',
  green: '#059669',
  greenSoft: '#ECFDF5',
  greenBorder: '#A7F3D0',
  gridLine: 'rgba(15, 23, 42, 0.045)',
};

export type ThemeColors = typeof lightColors;

export const darkColors: ThemeColors = {
  placeholder: '#A8B6CA',
  inputBorder: '#8A9BB2',
  inputFill: '#1E293B',
  blueText: '#93C5FD',
  redText: '#FCA5A5',
  orangeText: '#FDBA74',
  yellowText: '#FDE047',
  greenText: '#6EE7B7',
  canvas: '#0B1120',
  surface: '#131C31',
  surfaceSubtle: '#1E293B',
  border: '#334155',
  ink: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#94A3B8',
  primary: '#93C5FD',
  onPrimary: '#0B1120',
  scrim: '#000000',
  overlay: 'rgba(0, 0, 0, 0.66)',
  violetSoft: '#292147',
  violet: '#C4B5FD',
  blueSoft: '#172848',
  blueSurface: '#233D63',
  blueBorder: '#365B89',
  blueAccent: '#60A5FA',
  red: '#FCA5A5',
  redSoft: '#371D26',
  redBorder: '#783841',
  orange: '#FDBA74',
  orangeSoft: '#362719',
  orangeBorder: '#734A29',
  yellow: '#FDE047',
  yellowSoft: '#332D17',
  yellowBorder: '#65541D',
  green: '#6EE7B7',
  greenSoft: '#14332F',
  greenBorder: '#286052',
  gridLine: 'rgba(148, 163, 184, 0.10)',
};

export const gridSize = 24;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export function getSubjectAccent(colors: ThemeColors, subject = ''): string {
  if (/物理|力学|电磁|光学/i.test(subject)) return colors.blueAccent;
  if (/数学|微积分|高数|线代|概率/i.test(subject)) return colors.ink;
  if (/web|前端|html|css|js|javascript|php|程序/i.test(subject)) return colors.green;
  if (/操作系统|计算机|os|网络|架构/i.test(subject)) return colors.orange;
  if (/概论|政治|思政|历史|马/i.test(subject)) return colors.yellow;
  return colors.textSecondary;
}
