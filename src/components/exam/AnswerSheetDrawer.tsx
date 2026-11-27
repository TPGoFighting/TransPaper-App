import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { DragSheet } from '@/components/motion/DragSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

export type AnswerStatus = 'unanswered' | 'answered' | 'correct' | 'wrong';

type Props = {
  visible: boolean;
  currentIndex: number;
  tiles: readonly { id: number; starred: boolean; status: AnswerStatus }[];
  onClose: () => void;
  onSelect: (index: number) => void;
};

const labels = { unanswered: '未答', answered: '已答', correct: '正确', wrong: '错误' };

export function AnswerSheetDrawer({ visible, currentIndex, tiles, onClose, onSelect }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const tileSize = Math.floor((width - 40 - 4 * 10) / 5);
  const gridWidth = 5 * tileSize + 4 * 10;

  return (
    <DragSheet visible={visible} title="答题卡" onClose={onClose}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.legend}>
          <View style={styles.legendItem}><View style={[styles.swatch, styles.answered]} /><Text style={styles.legendLabel}>已答</Text></View>
          <View style={styles.legendItem}><View style={styles.marker} /><Text style={styles.legendLabel}>标记</Text></View>
          <View style={styles.legendItem}><View style={[styles.swatch, styles.unanswered]} /><Text style={styles.legendLabel}>未答</Text></View>
        </View>
        <View style={[styles.grid, { width: gridWidth }]}>
          {tiles.map(({ id, starred, status }, index) => (
            <PressableScale
              key={id}
              accessibilityLabel={`第 ${index + 1} 题，${labels[status]}${starred ? '，已收藏' : ''}`}
              accessibilityState={{ selected: index === currentIndex }}
              onPress={() => {
                onSelect(index);
                onClose();
              }}
              style={[styles.tile, styles[status], index === currentIndex && styles.current, { width: tileSize, height: tileSize }]}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.number}>{index + 1}</Text>
              {starred && <View style={[styles.marker, styles.star]} />}
            </PressableScale>
          ))}
        </View>
      </ScrollView>
    </DragSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: 12, gap: 12 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendLabel: { color: colors.textSecondary, fontSize: 12 },
  swatch: { width: 10, height: 10, borderWidth: 1, borderRadius: 3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignSelf: 'center' },
  tile: {
    minWidth: 0, minHeight: 0, borderRadius: 10, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  unanswered: { backgroundColor: colors.surface, borderColor: colors.border },
  answered: { backgroundColor: colors.blueSoft, borderColor: colors.border },
  correct: { backgroundColor: colors.greenSoft, borderColor: colors.greenBorder },
  wrong: { backgroundColor: colors.redSoft, borderColor: colors.redBorder },
  current: { borderColor: colors.blueBorder, borderWidth: 2 },
  number: { fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  marker: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.yellow },
  star: { position: 'absolute', top: 5, right: 5 },
});
