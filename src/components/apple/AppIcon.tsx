import { SymbolView, type SFSymbol, type SymbolWeight } from 'expo-symbols';
import type { LucideIcon } from 'lucide-react-native';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';

type AppIconProps = {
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
  fallback: Fallback,
  size = 20,
  color,
  weight = 'medium',
  strokeWidth = 1.9,
  style,
}: AppIconProps) {
  if (Platform.OS === 'ios') {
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

  return <Fallback size={size} color={color} strokeWidth={strokeWidth} />;
}
