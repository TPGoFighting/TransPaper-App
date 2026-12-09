import type { SFSymbol, SymbolWeight } from 'expo-symbols';
import type { LucideIcon } from 'lucide-react-native';
import type { StyleProp, ViewStyle } from 'react-native';

export type AppIconProps = {
  sf: SFSymbol;
  fallback: LucideIcon;
  size?: number;
  color: string;
  weight?: SymbolWeight;
  strokeWidth?: number;
  style?: StyleProp<ViewStyle>;
};

export function AppIcon({
  fallback: Fallback,
  size = 20,
  color,
  strokeWidth = 1.9,
}: AppIconProps) {
  return <Fallback size={size} color={color} strokeWidth={strokeWidth} />;
}
