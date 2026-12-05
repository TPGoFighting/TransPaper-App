import Animated, { FadeIn, ReduceMotion, useReducedMotion } from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

const barCount = 16;
const barWidth = 2.5;
const baseline = 5;
const reveal = FadeIn.duration(220).reduceMotion(ReduceMotion.System);

export function MicroSparkline({ values, highlightLast = 5, mode = 'tail', height = 32 }: {
  values: number[];
  highlightLast?: number;
  mode?: 'tail' | 'peak';
  height?: number;
}) {
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  const series = Array.from({ length: barCount }, (_, i) => {
    const start = Math.floor(i * values.length / barCount);
    const end = Math.floor((i + 1) * values.length / barCount);
    // Align a short activity series to the highlighted end, without repeating data.
    if (values.length < barCount) {
      const offset = mode === 'tail' ? barCount - values.length : Math.floor((barCount - values.length) / 2);
      return values[i - offset] ?? 0;
    }
    return values.slice(start, end).reduce((sum, value) => sum + value, 0);
  });
  const maximum = Math.max(...series);
  const allZero = maximum === 0;
  const peak = series.indexOf(maximum);
  const mist = isDark ? '#223652' : '#E2E9F2';
  const highlight = isDark ? colors.blueAccent : '#12243B';

  return (
    <Animated.View entering={reduced ? undefined : reveal} pointerEvents="none" accessible={false} aria-hidden>
      <Svg width="100%" height={height}>
        {series.map((value, i) => {
          const barHeight = allZero ? baseline : baseline + Math.max(0, height - baseline) * value / maximum;
          const highlighted = value > 0 && (mode === 'peak' ? Math.abs(i - peak) < 3 : i >= barCount - highlightLast);
          return <Rect key={i} x={(i + 0.5) * 100 / barCount + '%'} y={height - barHeight}
            width={barWidth} height={barHeight} rx={barWidth / 2} transform="translate(-1.25 0)"
            fill={highlighted ? highlight : value > 0 ? colors.blueBorder : mist} />;
        })}
      </Svg>
    </Animated.View>
  );
}
