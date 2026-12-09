import { SymbolView, type SFSymbol, type SymbolWeight } from 'expo-symbols';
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
  sf,
  size = 20,
  color,
  weight = 'medium',
  style,
}: AppIconProps) {
  return (
    <SymbolView
      name={sf}
      size={size}
      tintColor={color}
      weight={weight}
      type="hierarchical"
      resizeMode="scaleAspectFit"
      style={[{ width: size, height: size }, style]}
    />
  );
}
