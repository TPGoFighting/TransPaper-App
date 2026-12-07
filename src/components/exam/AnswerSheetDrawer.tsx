import * as Haptics from 'expo-haptics';
import { Check, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { DragSheet } from '@/components/motion/DragSheet';
import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import { type ThemeColors } from '@/theme/tokens';

export type AnswerStatus = 'unanswered' | 'answered' | 'correct' | 'wrong';
type TileFilter = 'all' | 'unanswered' | 'wrong' | 'starred';

type Props = {
  visible: boolean;
  currentIndex: number;
  tiles: readonly { id: number; starred: boolean; status: AnswerStatus }[];
  onClose: () => void;
  onSelect: (index: number) => void;
  onSubmitExam?: () => void;
  submitLabel?: string;
};

type DrawerStyles = ReturnType<typeof createStyles>;

const labels = { unanswered: '未答', answered: '已答', correct: '正确', wrong: '错误' };
const filters: readonly { key: TileFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'unanswered', label: '未答' },
  { key: 'wrong', label: '错题' },
  { key: 'starred', label: '收藏' },
];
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
        current && (status === 'unanswered' || status === 'answered') && styles.currentTint,
        { width },
        pressed && styles.tilePressed,
      ]}>
      <Text
        numberOfLines={1}
        style={[
          styles.number,
          status === 'answered' && !current && styles.answeredNumber,
          current && (status === 'unanswered' || status === 'answered') && styles.currentNumber,
        ]}>
        {index + 1}
      </Text>
      {status === 'correct' && <Check size={12} color={colors.greenText} />}
      {status === 'wrong' && <X size={12} color={colors.redText} />}
      {starred && <View style={[styles.marker, styles.star]} />}
    </Pressable>
  );
});

export function AnswerSheetDrawer({ visible, currentIndex, tiles, onClose, onSelect, onSubmitExam, submitLabel }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width: windowWidth } = useWindowDimensions();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const initialWidth = Math.max(minimumTileWidth, Math.min(windowWidth, 640) - 48);
  const [grid, setGrid] = useState({ width: initialWidth, y: 0 });
  const [contentHeight, setContentHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [filter, setFilter] = useState<TileFilter>('all');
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

  const filteredTiles = useMemo(() => {
    const indexed = tiles.map((tile, index) => ({ ...tile, index }));
    if (filter === 'unanswered') return indexed.filter((tile) => tile.status === 'unanswered');
    if (filter === 'wrong') return indexed.filter((tile) => tile.status === 'wrong');
    if (filter === 'starred') return indexed.filter((tile) => tile.starred);
    return indexed;
  }, [filter, tiles]);

  const handleClose = useCallback(() => {
    setFilter('all');
    onClose();
  }, [onClose]);

  const handleSelect = useCallback((index: number) => {
    void Haptics.selectionAsync().catch(() => {});
    setFilter('all');
    onSelect(index);
    onClose();
  }, [onClose, onSelect]);

  useEffect(() => {
    if (!visible || filter !== 'all' || !grid.width || !viewportHeight || contentHeight <= viewportHeight) return;
    const frame = requestAnimationFrame(() => {
      const centered = rowOffset - Math.max(0, (viewportHeight - tileHeight) / 2);
      scroll.current?.scrollTo({ y: Math.max(0, Math.min(centered, contentHeight - viewportHeight)), animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [contentHeight, filter, grid.width, rowOffset, viewportHeight, visible]);

  return (
    <DragSheet visible={visible} title="答题卡" onClose={handleClose}>
      <View style={styles.sheetBody}>
        <ScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
          onContentSizeChange={(_width, height) => setContentHeight(height)}>
          <View style={styles.filterRow} accessibilityRole="tablist" accessibilityLabel="筛选题目">
            {filters.map(({ key, label }) => {
              const active = filter === key;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    if (filter !== key) {
                      void Haptics.selectionAsync().catch(() => {});
                      setFilter(key);
                    }
                  }}
                  style={({ pressed }) => [styles.filterChip, active && styles.filterChipActive, pressed && styles.tilePressed]}>
                  <Text style={[styles.filterLabel, active && styles.filterLabelActive]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.legend}>
            {(['unanswered', 'answered', 'correct', 'wrong'] as const).map((status) => {
              if ((status === 'correct' || status === 'wrong') && !statuses.has(status)) return null;
              return (
                <View key={status} style={styles.legendItem}>
                  <View style={[styles.swatch, styles[status]]}>
                    {status === 'correct' && <Check size={11} color={colors.greenText} />}
                    {status === 'wrong' && <X size={11} color={colors.redText} />}
                  </View>
                  <Text style={styles.legendLabel}>{labels[status]}</Text>
                </View>
              );
            })}
            {hasStarred && (
              <View style={styles.legendItem}>
                <View style={styles.marker} />
                <Text style={styles.legendLabel}>收藏</Text>
              </View>
            )}
          </View>
          {filteredTiles.length === 0 ? (
            <Text style={styles.emptyFilter}>暂无符合条件的题目</Text>
          ) : (
            <View
              style={styles.grid}
              onLayout={({ nativeEvent: { layout: { width, y } } }) => {
                setGrid((current) => current.width === width && current.y === y ? current : { width, y });
              }}>
              {filteredTiles.map(({ id, starred, status, index }) => (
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
          )}
        </ScrollView>
        {onSubmitExam && (
          <View style={styles.footer}>
            <PressableScale
              accessibilityRole="button"
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                handleClose();
                onSubmitExam();
              }}
              style={styles.submitButton}>
              <Text style={styles.submitText}>{submitLabel ?? '交卷'}</Text>
            </PressableScale>
          </View>
        )}
      </View>
    </DragSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  sheetBody: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingBottom: 20, gap: 14 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  filterChip: {
    minHeight: 32,
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: { backgroundColor: colors.blueSoft, borderColor: colors.blueAccent },
  filterLabel: { color: colors.textSecondary, fontSize: 12.5, fontWeight: '600' },
  filterLabelActive: { color: colors.blueText },
  emptyFilter: { color: colors.textSecondary, fontSize: 13.5, textAlign: 'center', paddingVertical: 28 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 14, rowGap: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendLabel: { color: colors.textSecondary, fontSize: 12 },
  swatch: { width: 15, height: 15, borderWidth: StyleSheet.hairlineWidth, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap, justifyContent: 'flex-start' },
  tile: {
    minWidth: minimumTileWidth,
    minHeight: tileHeight,
    height: tileHeight,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    overflow: 'hidden',
  },
  tilePressed: { opacity: 0.72, transform: [{ scale: 0.96 }] },
  unanswered: { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
  answered: { backgroundColor: colors.primary, borderColor: colors.primary },
  correct: { backgroundColor: colors.greenSoft, borderColor: colors.greenBorder },
  wrong: { backgroundColor: colors.redSoft, borderColor: colors.redBorder },
  current: { borderColor: colors.blueAccent, borderWidth: 2 },
  currentTint: { backgroundColor: colors.blueSoft },
  number: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  currentNumber: { color: colors.blueText, fontWeight: '700' },
  answeredNumber: { color: colors.onPrimary },
  marker: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.orange },
  star: { position: 'absolute', top: 5, right: 5 },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  submitButton: {
    minHeight: 46,
    borderRadius: 999,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    overflow: 'hidden',
  },
  submitText: { color: colors.onPrimary, fontSize: 14, fontWeight: '600' },
});
