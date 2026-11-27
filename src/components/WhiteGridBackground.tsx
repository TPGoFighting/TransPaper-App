import { StyleSheet } from 'react-native';
import Svg, { Defs, Path, Pattern, Rect } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';
import { gridSize } from '@/theme/tokens';

export function WhiteGridBackground() {
  const { colors } = useTheme();
  return (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Pattern id="paper-grid" width={gridSize} height={gridSize} patternUnits="userSpaceOnUse">
          <Path d={`M 0.5 ${gridSize} V 0.5 H ${gridSize}`} stroke={colors.gridLine} strokeWidth={1} fill="none" />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill={colors.canvas} />
      <Rect width="100%" height="100%" fill="url(#paper-grid)" />
    </Svg>
  );
}
