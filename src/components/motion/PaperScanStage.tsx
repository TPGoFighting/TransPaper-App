import { useMemo, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import type { JobState } from '@/api/tpaper';
import { MascotView } from '@/components/MascotView';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

const poses = {
  uploaded: 'think',
  parsing: 'think',
  understanding: 'notes',
  designing: 'notes',
  generating: 'notes',
  verifying: 'focus',
  repairing: 'focus',
  ready: 'like',
  failed: 'think',
} as const;

const paperHeight = 106;
const haloSize = 88;

export function PaperScanStage({ status, ready }: { status: JobState['status']; ready: boolean }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reduced = useReducedMotion();
  const scanning = !ready && status !== 'failed';
  const pose = ready ? 'like' : poses[status];
  const scan = useSharedValue(0);
  const lines = useSharedValue(0.9);
  const float = useSharedValue(0);
  const turn = useSharedValue(0);
  const poseScale = useSharedValue(1);
  const ringScale = useSharedValue(1);

  useEffect(() => {
    if (!scanning || reduced) return;

    scan.set(withRepeat(withTiming(1, { duration: 2400, easing: Easing.linear }), -1));
    lines.set(0.45);
    lines.set(withRepeat(withTiming(0.9, { duration: 950, easing: Easing.inOut(Easing.sin) }), -1, true));
    float.set(-3);
    float.set(withRepeat(withTiming(3, { duration: 1450, easing: Easing.inOut(Easing.sin) }), -1, true));
    turn.set(withRepeat(withTiming(360, { duration: 18_000, easing: Easing.linear }), -1));

    return () => {
      cancelAnimation(scan);
      cancelAnimation(lines);
      cancelAnimation(float);
      cancelAnimation(turn);
      scan.set(0);
      lines.set(0.9);
      float.set(0);
      turn.set(0);
    };
  }, [float, lines, reduced, scan, scanning, turn]);

  useEffect(() => {
    if (!reduced) {
      poseScale.set(0.96);
      poseScale.set(withSpring(1, { duration: 350, dampingRatio: 0.72 }));
    } else {
      poseScale.set(1);
    }
    return () => cancelAnimation(poseScale);
  }, [pose, poseScale, reduced]);

  useEffect(() => {
    if (ready && !reduced) {
      ringScale.set(0.87);
      ringScale.set(withSpring(1, { duration: 400, dampingRatio: 0.68 }));
    } else {
      ringScale.set(1);
    }
    return () => cancelAnimation(ringScale);
  }, [ready, reduced, ringScale]);

  const shimmer = useAnimatedStyle(() => ({ opacity: lines.get() }));
  const beam = useAnimatedStyle(() => ({
    transform: [{ translateY: reduced ? paperHeight * 0.47 : scan.get() * (paperHeight + 18) - 18 }],
  }));
  const mascot = useAnimatedStyle(() => ({
    transform: [{ translateY: float.get() }, { scale: poseScale.get() }],
  }));
  const halo = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.get()}deg` }, { scale: ringScale.get() }],
  }));

  return (
    <View style={styles.stage} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.paper}>
        <Animated.View style={[styles.paperLines, shimmer]}>
          <Svg width={96} height={paperHeight} viewBox="0 0 96 106">
            <Rect x={14} y={16} width={37} height={6} rx={3} fill={colors.blueBorder} />
            <Path d="M16 34h64 M16 45h53 M16 56h60 M16 72h64 M16 83h43"
              stroke={colors.border} strokeWidth={3} strokeLinecap="round" />
          </Svg>
        </Animated.View>
        {scanning && <Animated.View style={[styles.beam, beam]}><View style={styles.beamLine} /></Animated.View>}
      </View>
      <View style={styles.mascotFrame}>
        <Animated.View style={[StyleSheet.absoluteFill, halo]}>
          <Svg width={haloSize} height={haloSize}>
            <Circle cx={44} cy={44} r={41} fill="none" stroke={ready ? colors.green : colors.blueBorder}
              strokeWidth={ready ? 2.5 : 1.5} strokeDasharray={ready ? undefined : '5 5'} />
          </Svg>
        </Animated.View>
        <Animated.View collapsable={false} style={[styles.mascotWrap, mascot]}><MascotView pose={pose} size={66} /></Animated.View>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  stage: {
    minHeight: 130, flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
    gap: 20, backgroundColor: colors.blueSoft, borderRadius: 14,
  },
  paper: {
    height: paperHeight, backgroundColor: colors.surface, borderRadius: 10,
    borderColor: colors.blueBorder, borderWidth: 1, overflow: 'hidden',
  },
  paperLines: { width: 96, height: paperHeight },
  beam: {
    position: 'absolute', top: 0, left: 0, right: 0,
    height: 18, justifyContent: 'center', backgroundColor: colors.blueSurface,
  },
  beamLine: { height: 2, backgroundColor: colors.blueAccent },
  mascotFrame: { width: haloSize, height: haloSize, alignItems: 'center', justifyContent: 'center' },
  mascotWrap: { width: 66, height: 66, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
});
