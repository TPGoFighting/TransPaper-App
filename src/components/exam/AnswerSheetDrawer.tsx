import { Check, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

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
const gap = 8;
const tileHeight = 44;
const minimumTileWidth = 44;

export function AnswerSheetDrawer({ visible, currentIndex, tiles, onClose, onSelect }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [grid, setGrid] = useState({ width: 0, y: 0 });
  const [contentHeight, setContentHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const columns = Math.max(1, Math.floor((grid.width + gap) / (minimumTileWidth + gap)));
  const tileWidth = Math.max(minimumTileWidth, Math.floor((grid.width - (columns - 1) * gap) / columns));
  const rowOffset = grid.y + Math.floor(currentIndex / columns) * (tileHeight + gap);
  const statuses = new Set(tiles.map(({ status }) => status));

  useEffect(() => {
    if (!visible || !grid.width || !viewportHeight || contentHeight <= viewportHeight) return;
    const frame = requestAnimationFrame(() => {
      const centered = rowOffset - Math.max(0, (viewportHeight - tileHeight) / 2);
      scroll.current?.scrollTo({ y: Math.max(0, Math.min(centered, contentHeight - viewportHeight)), animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [contentHeight, grid.width, rowOffset, viewportHeight, visible]);

  return (
    <DragSheet visible={visible} title="答题卡" onClose={onClose}>
      <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
        onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
        onContentSizeChange={(_width, height) => setContentHeight(height)}>
        <View style={styles.legend}>
          {(['unanswered', 'answered', 'correct', 'wrong'] as const).map((status) => {
            if ((status === 'correct' || status === 'wrong') && !statuses.has(status)) return null;
            return (
              <View key={status} style={styles.legendItem}>
                <View style={[styles.swatch, styles[status]]}>
                  {status === 'correct' && <Check size={12} color={colors.greenText} />}
                  {status === 'wrong' && <X size={12} color={colors.redText} />}
                </View>
                <Text style={styles.legendLabel}>{labels[status]}</Text>
              </View>
            );
          })}
          {tiles.some(({ starred }) => starred) && (
            <View style={styles.legendItem}><View style={styles.marker} /><Text style={styles.legendLabel}>标记</Text></View>
          )}
        </View>
        <View style={styles.grid} onLayout={({ nativeEvent: { layout: { width, y } } }) => {
          setGrid((current) => current.width === width && current.y === y ? current : { width, y });
        }}>
          {grid.width > 0 && tiles.map(({ id, starred, status }, index) => (
            <PressableScale
              key={id}
              accessibilityLabel={`第 ${index + 1} 题，${labels[status]}${starred ? '，已收藏' : ''}`}
              accessibilityState={{ selected: index === currentIndex }}
              onPress={() => {
                onSelect(index);
                onClose();
              }}
              style={[styles.tile, styles[status], index === currentIndex && styles.current, { width: tileWidth }]}>
              <Text numberOfLines={1} adjustsFontSizeToFit
                style={[styles.number, status === 'answered' && styles.answeredNumber]}>{index + 1}</Text>
              {status === 'correct' && <Check size={12} color={colors.greenText} />}
              {status === 'wrong' && <X size={12} color={colors.redText} />}
              {starred && <View style={[styles.marker, styles.star]} />}
            </PressableScale>
          ))}
        </View>
      </ScrollView>
    </DragSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: { paddingHorizontal: 24, paddingBottom: 20, gap: 12 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 14, rowGap: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendLabel: { color: colors.textSecondary, fontSize: 12 },
  swatch: { width: 16, height: 16, borderWidth: 1, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap, justifyContent: 'flex-start' },
  tile: {
    minWidth: minimumTileWidth, minHeight: tileHeight, height: tileHeight, borderRadius: 12, borderWidth: 1,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, overflow: 'hidden',
  },
  unanswered: { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
  answered: { backgroundColor: colors.primary, borderColor: colors.primary },
  correct: { backgroundColor: colors.greenSoft, borderColor: colors.greenBorder },
  wrong: { backgroundColor: colors.redSoft, borderColor: colors.redBorder },
  current: { borderColor: colors.blueAccent, borderWidth: 2 },
  number: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  answeredNumber: { color: colors.onPrimary },
  marker: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.yellow },
  star: { position: 'absolute', top: 5, right: 5 },
});
