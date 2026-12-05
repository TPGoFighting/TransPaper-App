import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { PaperSummary } from '@/api/tpaper';
import { PressableScale } from '@/components/motion/PressableScale';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';

type DeckPaper = Pick<PaperSummary, 'id' | 'title' | 'subject' | 'questionCount'>;
const placeholders = ['微积分', '大学物理', '操作系统', '数据结构', '英语真题'];
const rotations = ['-10deg', '-5deg', '0deg', '5deg', '10deg'];
const arc = [10, 3, 0, 3, 10];

export function FannedPaperDeck({ papers, scrollY, onSelect }: {
  papers: DeckPaper[];
  scrollY?: SharedValue<number>;
  onSelect?: (id: string) => void;
}) {
  const reduced = useReducedMotion();
  const { colors, isDark } = useTheme();
  const [hidden, setHidden] = useState(false);
  const items = papers.length ? papers.slice(0, 5)
    : placeholders.map((title) => ({ id: '', title, subject: '', questionCount: 0 }));
  const motion = useAnimatedStyle(() => {
    const fraction = reduced || !scrollY ? 0 : Math.max(0, Math.min(1, scrollY.get() / 90));
    return { opacity: 1 - fraction, transform: [{ translateY: 18 * fraction }] };
  });
  useAnimatedReaction(
    () => Boolean(onSelect) && !reduced && (scrollY?.get() ?? 0) >= 90,
    (next, previous) => { if (next !== previous) scheduleOnRN(setHidden, next); },
  );
  const interactive = Boolean(papers.length && onSelect) && !hidden;

  return (
    <Animated.View
      style={[styles.deck, motion]}
      pointerEvents={interactive ? 'box-none' : 'none'}
      importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!interactive}
      aria-hidden={!interactive}>
      {items.map(({ id, title, subject, questionCount }, index) => {
        const slot = items.length === 1 ? 2 : Math.round(index * 4 / (items.length - 1));
        const transform = [{ translateY: arc[slot] }, { rotate: rotations[slot] }];
        const faces = (
          <View className="h-full justify-start gap-0.5 rounded-2xl bg-surface px-2 pt-2.5"
            style={[styles.face, { borderColor: isDark ? colors.border : 'rgba(18, 36, 59, 0.08)' }]}>
            <Text className="text-xs font-semibold" numberOfLines={1}>{title}</Text>
            {!!(subject || questionCount > 0) && (
              <Text className="text-[10px] text-text-secondary" numberOfLines={1}>
                {[subject, questionCount > 0 && questionCount + ' 题'].filter(Boolean).join(' · ')}
              </Text>
            )}
          </View>
        );
        const layout = [styles.paper, { transform }];
        return id && onSelect ? (
          <View key={id} style={layout}>
            <PressableScale style={{ flex: 1, minWidth: 0 }} accessibilityLabel={title} onPress={() => onSelect(id)}>
              {faces}
            </PressableScale>
          </View>
        ) : <View key={id || title} style={layout}>{faces}</View>;
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  deck: { height: 65, marginTop: 10, marginBottom: -20, paddingHorizontal: 10, zIndex: 0, flexDirection: 'row', justifyContent: 'center' },
  paper: { width: '23%', maxWidth: 100, marginHorizontal: -4, height: 68 },
  face: { borderWidth: StyleSheet.hairlineWidth, shadowColor: '#25446B', shadowOpacity: 0.10, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
});
