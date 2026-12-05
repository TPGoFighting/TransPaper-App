import { Check, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { DragSheet } from '@/components/motion/DragSheet';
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

type DrawerStyles = ReturnType<typeof createStyles>;

const labels = { unanswered: '未答', answered: '已答', correct: '正确', wrong: '错误' };
const gap = 8;
const tileHeight = 44;
const minimumTileWidth = 44;

const AnswerTile = memo(function AnswerTile({
  index,
  starred,
  status,
  current,
  width,
  colors,
  styles,
  onPressIndex,
}: {
  index: number;
  starred: boolean;
  status: AnswerStatus;
  current: boolean;
  width: number;
  colors: ThemeColors;
  styles: DrawerStyles;
  onPressIndex: (index: number) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`第 ${index + 1} 题，${labels[status]}${starred ? '，已收藏' : ''}`}
      accessibilityState={{ selected: current }}
      onPress={() => onPressIndex(index)}
      style={({ pressed }) => [
        styles.tile,
        styles[status],
        current && styles.current,
        { width },
        pressed && styles.tilePressed,
      ]}>
      <Text numberOfLines={1} style={[styles.number, status === 'answered' && styles.answeredNumber]}>{index + 1}</Text>
      {status === 'correct' && <Check size={12} color={colors.greenText} />}
      {status === 'wrong' && <X size={12} color={colors.redText} />}
      {starred && <View style={[styles.marker, styles.star]} />}
    </Pressable>
  );
});

export function AnswerSheetDrawer({ visible, currentIndex, tiles, onClose, onSelect }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width: windowWidth } = useWindowDimensions();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const initialWidth = Math.max(minimumTileWidth, Math.min(windowWidth, 640) - 48);
  const [grid, setGrid] = useState({ width: initialWidth, y: 0 });
  const [contentHeight, setContentHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const columns = Math.max(1, Math.floor((grid.width + gap) / (minimumTileWidth + gap)));
  const tileWidth = Math.max(minimumTileWidth, Math.floor((grid.width - (columns - 1) * gap) / columns));
  const rowOffset = grid.y + Math.floor(currentIndex / columns) * (tileHeight + gap);
  const { statuses, hasStarred } = useMemo(() => {
    const next = new Set<AnswerStatus>();
    let starredAny = false;
    for (const tile of tiles) {
      next.add(tile.status);
      if (tile.starred) starredAny = true;
    }
    return { statuses: next, hasStarred: starredAny };
  }, [tiles]);

  const handleSelect = useCallback((index: number) => {
    onSelect(index);
    onClose();
  }, [onClose, onSelect]);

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
          {hasStarred && (
            <View style={styles.legendItem}><View style={styles.marker} /><Text style={styles.legendLabel}>标记</Text></View>
          )}
        </View>
        <View style={styles.grid} onLayout={({ nativeEvent: { layout: { width, y } } }) => {
          setGrid((current) => current.width === width && current.y === y ? current : { width, y });
        }}>
          {tiles.map(({ id, starred, status }, index) => (
            <AnswerTile
              key={id}
              index={index}
              starred={starred}
              status={status}
              current={index === currentIndex}
              width={tileWidth}
              colors={colors}
              styles={styles}
              onPressIndex={handleSelect}
            />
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
  tilePressed: { opacity: 0.72, transform: [{ scale: 0.96 }] },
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
