import { X, ZoomIn, ZoomOut } from 'lucide-react-native';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import type { ThemeColors } from '@/theme/tokens';
import { scaleFontSize } from '@/theme/typography';

import { AutoSizeWebView } from './AutoSizeWebView';
import {
  codeLanguage, codePalette, splitCodeIntoHighlightedLines, splitVisualCode, syntaxColor,
  type CodeSegment, type CodeSnippetMark,
} from './math-html';
import { sanitizeVisualHtml, VISUAL_CSS } from './visual-html';

export const VisualBlock = memo(function VisualBlock({ html }: { html: string }) {
  const parts = useMemo(() => splitVisualCode(html), [html]);
  if (parts.some((part) => part.type === 'block')) {
    return (
      <View style={visualStyles.flow}>
        {parts.map((part, index) => part.type === 'block'
          ? <CodeCard key={index} code={part.body} lang={part.lang} showAction={false} />
          : <VisualFragment key={index} html={part.body} />)}
      </View>
    );
  }
  return <VisualFragment html={html} />;
});

function VisualFragment({ html }: { html: string }) {
  const markup = useMemo(() => sanitizeVisualHtml(html), [html]);
  const [zoomed, setZoomed] = useState(false);
  // Standalone code often arrives wrapped in an otherwise empty figure container.
  if (!markup.replace(/<\/?(?:div|span|p)\b[^<>]*>/gi, '').trim()) return null;
  if (/<svg\b/i.test(markup)) {
    return (
      <>
        <Pressable accessibilityRole="button" accessibilityLabel="放大查看解析图" onPress={() => setZoomed(true)}>
          <View pointerEvents="none"><VisualSurface markup={markup} /></View>
        </Pressable>
        {zoomed && <SvgLightbox markup={markup} onClose={() => setZoomed(false)} />}
      </>
    );
  }
  return <VisualSurface markup={markup} />;
}

function SvgLightbox({ markup, onClose }: { markup: string; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const { top, right, bottom } = useSafeAreaInsets();
  const [webZoomed, setWebZoomed] = useState(false);
  const web = Platform.OS === 'web';
  const diagramWidth = Math.max(1, width - 24);
  const ZoomIcon = webZoomed ? ZoomOut : ZoomIn;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View accessibilityViewIsModal style={[visualStyles.backdrop, { paddingTop: top + 54, paddingBottom: bottom + 12 }]}>
        {Platform.OS === 'ios' ? (
          <ScrollView minimumZoomScale={1} maximumZoomScale={3} centerContent style={visualStyles.zoomArea}>
            <View pointerEvents="none" style={{ width: diagramWidth, alignSelf: 'center' }}>
              <VisualSurface markup={markup} />
            </View>
          </ScrollView>
        ) : web ? (
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex' }}>
            <div style={{ flex: 'none', width: diagramWidth * (webZoomed ? 3 : 1), margin: 'auto' }}>
              <VisualSurface markup={markup} />
            </div>
          </div>
        ) : <VisualSurface markup={markup} androidZoom />}
        <View style={[visualStyles.zoomControls, { top: top + 8, right: right + 12 }]}>
          {web && (
            <Pressable accessibilityRole="button" accessibilityLabel={webZoomed ? '还原解析图' : '放大解析图'}
              style={visualStyles.zoomButton} onPress={() => setWebZoomed((open) => !open)}>
              <ZoomIcon color="#FFFFFF" size={20} />
            </Pressable>
          )}
          <Pressable accessibilityRole="button" accessibilityLabel="关闭解析图"
            style={visualStyles.zoomButton} onPress={onClose}>
            <X color="#FFFFFF" size={22} />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function VisualSurface({ markup, androidZoom = false }: { markup: string; androidZoom?: boolean }) {
  const { colors, isDark } = useTheme();
  const cssVariables = {
    '--tp-visual-ink': colors.ink,
    '--tp-visual-secondary': colors.textSecondary,
    '--tp-visual-surface': colors.surface,
    '--tp-visual-border': colors.border,
    '--tp-visual-subtle': colors.surfaceSubtle,
  };
  const className = isDark ? 'tp-visual tp-visual--dark' : 'tp-visual';
  const paletteCss = Object.entries(cssVariables).map(([key, value]) => key + ': ' + value + ';').join(' ');
  if (Platform.OS === 'web') {
    return (
      <div style={{ ...cssVariables, minWidth: 0, fontSize: 14, lineHeight: 1.4 }}>
        <style>{VISUAL_CSS}</style>
        <div className={className} dangerouslySetInnerHTML={{ __html: markup }} />
      </div>
    );
  }
  return <NativeVisual key={markup} markup={markup} className={className} paletteCss={paletteCss} androidZoom={androidZoom} />;
}

function NativeVisual({ markup, className, paletteCss, androidZoom }: {
  markup: string; className: string; paletteCss: string; androidZoom: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  const source = useMemo(() => ({
    html: `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1${androidZoom ? ', minimum-scale=1, maximum-scale=3' : ''}">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-visual-size';">
<style>
  html, body { margin: 0; padding: 0; overflow: hidden; background: transparent; }
  body { font: ${14 * fontScale}px/1.4 system-ui, sans-serif; -webkit-text-size-adjust: 100%; }
  *, *::before, *::after { box-sizing: border-box; }
  :root { ${paletteCss} }
  ${VISUAL_CSS}
  ${androidZoom ? 'body { min-height: 100vh; display: flex; padding: 12px; } .tp-visual { width: 100%; margin: auto; }' : ''}
</style></head><body>
<div class="${className}">${markup}</div>
<script nonce="visual-size">
const root = document.querySelector('.tp-visual');
function report() {
  const h = Math.ceil(root.getBoundingClientRect().height) + 6;
  const w = Math.ceil(root.scrollWidth);
  window.ReactNativeWebView?.postMessage(JSON.stringify({ height: h, width: w }));
}
window.addEventListener('load', report);
window.addEventListener('resize', report);
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(report).observe(root);
report();
</script></body></html>`,
  }), [androidZoom, className, fontScale, markup, paletteCss]);

  if (androidZoom) {
    // Native ScrollView pinch zoom is iOS-only. Android's WebView zooms the
    // same sanitized SVG and pans it in both directions.
    return <WebView source={source} originWhitelist={['*']}
      onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
      javaScriptEnabled={false} setBuiltInZoomControls setDisplayZoomControls={false}
      style={visualStyles.zoomArea} />;
  }
  return (
    <AutoSizeWebView
      source={source}
      initialHeight={120}
      allowHorizontalScroll
      onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
    />
  );
}

const MONOSPACE_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' });

function renderCodeSegments(segments: readonly CodeSegment[], isDark: boolean, isWeb: boolean): ReactNode[] {
  return segments.map((segment, index) => {
    const color = segment.kind ? syntaxColor(segment.kind, isDark) : undefined;
    const backgroundColor = segment.backgroundColor;
    if (!color && !backgroundColor) return segment.text;
    const tokenStyle = { color, backgroundColor };
    return isWeb ? <span key={index} style={tokenStyle}>{segment.text}</span>
      : <Text key={index} style={tokenStyle}>{segment.text}</Text>;
  });
}

function WrappedCodeLines({
  lines, isDark, isWeb, styles, fontSize, lineHeight, palette,
}: {
  lines: readonly CodeSegment[][];
  isDark: boolean;
  isWeb: boolean;
  styles: ReturnType<typeof createStyles>;
  fontSize: number;
  lineHeight: number;
  palette: ReturnType<typeof codePalette>;
}) {
  const gutterWidth = lines.length >= 100 ? 30 : 22;
  if (isWeb) {
    return (
      <div
        dir="ltr"
        style={{
          display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 12px',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          color: palette.ink, fontSize, lineHeight: `${lineHeight}px`, tabSize: 4,
        }}
      >
        {lines.map((segments, index) => (
          <div key={index} style={{ display: 'flex', alignItems: 'flex-start', minWidth: 0 }}>
            <span style={{
              width: gutterWidth, flexShrink: 0, paddingRight: 8, textAlign: 'right',
              color: palette.secondary, opacity: 0.65, userSelect: 'none', fontVariantNumeric: 'tabular-nums',
            }}>
              {index + 1}
            </span>
            <span style={{ flex: 1, minWidth: 0, whiteSpace: 'pre-wrap', overflowWrap: 'break-word', wordBreak: 'break-word' }}>
              {segments.length ? renderCodeSegments(segments, isDark, true) : ' '}
            </span>
          </div>
        ))}
      </div>
    );
  }
  const fontMetrics = { fontSize, lineHeight };
  return (
    <View style={styles.codeLines}>
      {lines.map((segments, index) => (
        <View key={index} style={styles.codeLine}>
          <Text selectable={false} style={[styles.lineNumber, { width: gutterWidth, lineHeight }]}>
            {index + 1}
          </Text>
          <Text selectable style={[styles.codeLineText, fontMetrics]}>
            {segments.length ? renderCodeSegments(segments, isDark, false) : ' '}
          </Text>
        </View>
      ))}
    </View>
  );
}

export const CodeCard = memo(function CodeCard({ code, lang, showAction = true, compact = false, marks }: {
  code: string; lang?: string; showAction?: boolean; compact?: boolean; marks?: CodeSnippetMark[];
}) {
  const { colors, isDark, fontScale } = useTheme();
  const palette = useMemo(() => codePalette(isDark), [isDark]);
  const styles = useMemo(() => createStyles(palette, colors.blueAccent), [palette, colors.blueAccent]);
  const isWeb = Platform.OS === 'web';
  const [wrapped, setWrapped] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const language = lang?.trim() || (!compact && showAction ? codeLanguage(code) : undefined);
  const lines = useMemo(() => splitCodeIntoHighlightedLines(code, language, marks), [code, language, marks]);
  const flatSegments = useMemo(() => {
    const merged: CodeSegment[] = [];
    lines.forEach((line, index) => {
      if (index > 0) merged.push({ text: '\n' });
      for (const segment of line) merged.push(segment);
    });
    return merged;
  }, [lines]);
  const maxLineLength = useMemo(
    () => code.split('\n').reduce((max, line) => Math.max(max, line.length), 0),
    [code],
  );
  const codeFontSize = scaleFontSize(compact ? 12 : 12.5, fontScale);
  const codeLineHeight = Math.round(codeFontSize * 1.55);
  const fontMetrics = { fontSize: codeFontSize, lineHeight: codeLineHeight };
  const isMultiLine = lines.length >= 2;
  const canToggleWrap = !compact && maxLineLength > 34;
  const canFullscreen = !compact && (lines.length >= 4 || code.length >= 120);
  const showHeader = !compact && Boolean(language || showAction || canToggleWrap || canFullscreen);

  async function copyOrShare() {
    try {
      if (isWeb) {
        await navigator.clipboard.writeText(code);
        setFeedback('已复制');
      } else {
        await Share.share({ message: code });
      }
    } catch {
      setFeedback(isWeb ? '复制失败' : '分享失败');
    }
  }

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      {showHeader && (
        <View style={styles.codeHeader}>
          <Text numberOfLines={1} style={styles.language}>{language || '代码'}</Text>
          <View style={styles.headerActions}>
            {canToggleWrap && (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={wrapped ? '切换为横向滑动查看代码' : '切换为自动折行查看代码'}
                onPress={() => setWrapped((prev) => !prev)}
                style={styles.headerChip}
              >
                <Text style={styles.headerChipLabel}>{wrapped ? '横滑' : '折行'}</Text>
              </PressableScale>
            )}
            {canFullscreen && (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="全屏查看代码"
                onPress={() => setFullscreen(true)}
                style={styles.headerChip}
              >
                <Text style={styles.headerChipLabel}>全屏</Text>
              </PressableScale>
            )}
            {showAction && (
              <PressableScale onPress={() => void copyOrShare()} style={styles.codeAction}>
                <Text style={styles.actionLabel}>{isWeb ? '复制' : '分享'}</Text>
              </PressableScale>
            )}
          </View>
        </View>
      )}
      {compact ? (
        isWeb ? (
          <pre
            dir="ltr"
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              color: palette.ink,
              fontSize: codeFontSize,
              lineHeight: `${codeLineHeight}px`,
              padding: '7px 10px',
              margin: 0,
              maxWidth: '100%',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'break-word',
              wordBreak: 'break-word',
              tabSize: 4,
            }}
          >
            <code style={{ font: 'inherit' }}>{renderCodeSegments(flatSegments, isDark, true)}</code>
          </pre>
        ) : (
          <Text selectable={false} style={[styles.codeWrapped, styles.codeCompact, fontMetrics]}>
            {renderCodeSegments(flatSegments, isDark, false)}
          </Text>
        )
      ) : wrapped ? (
        isMultiLine ? (
          <WrappedCodeLines
            lines={lines}
            isDark={isDark}
            isWeb={isWeb}
            styles={styles}
            fontSize={codeFontSize}
            lineHeight={codeLineHeight}
            palette={palette}
          />
        ) : isWeb ? (
          <pre
            dir="ltr"
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              color: palette.ink,
              fontSize: codeFontSize,
              lineHeight: `${codeLineHeight}px`,
              padding: '10px 12px',
              margin: 0,
              maxWidth: '100%',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'break-word',
              wordBreak: 'break-word',
              tabSize: 4,
            }}
          >
            <code style={{ font: 'inherit' }}>{renderCodeSegments(flatSegments, isDark, true)}</code>
          </pre>
        ) : (
          <Text selectable style={[styles.codeWrapped, fontMetrics]}>
            {renderCodeSegments(flatSegments, isDark, false)}
          </Text>
        )
      ) : isWeb ? (
        <pre
          dir="ltr"
          style={{
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            color: palette.ink,
            fontSize: codeFontSize,
            lineHeight: `${codeLineHeight}px`,
            padding: '10px 12px',
            margin: 0,
            maxWidth: '100%',
            overflowX: 'auto',
            whiteSpace: 'pre',
            tabSize: 4,
          }}
        >
          <code style={{ font: 'inherit' }}>{renderCodeSegments(flatSegments, isDark, true)}</code>
        </pre>
      ) : (
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator directionalLockEnabled style={styles.codeScroll}>
          <Text selectable style={[styles.code, fontMetrics]}>{renderCodeSegments(flatSegments, isDark, false)}</Text>
        </ScrollView>
      )}
      {!!feedback && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{feedback}</Text>}
      {fullscreen && (
        <CodeLightbox
          code={code}
          language={language}
          lines={lines}
          flatSegments={flatSegments}
          initialWrapped={wrapped}
          initialFontSize={codeFontSize}
          isDark={isDark}
          isWeb={isWeb}
          palette={palette}
          styles={styles}
          accent={colors.blueAccent}
          onCopyOrShare={copyOrShare}
          onClose={() => setFullscreen(false)}
        />
      )}
    </View>
  );
});

function CodeLightbox({
  language, lines, flatSegments, initialWrapped, initialFontSize, isDark, isWeb, palette, styles, accent, onCopyOrShare, onClose,
}: {
  code: string;
  language?: string;
  lines: readonly CodeSegment[][];
  flatSegments: readonly CodeSegment[];
  initialWrapped: boolean;
  initialFontSize: number;
  isDark: boolean;
  isWeb: boolean;
  palette: ReturnType<typeof codePalette>;
  styles: ReturnType<typeof createStyles>;
  accent: ThemeColors['blueAccent'];
  onCopyOrShare: () => Promise<void>;
  onClose: () => void;
}) {
  const { top, bottom } = useSafeAreaInsets();
  const [modalWrapped, setModalWrapped] = useState(initialWrapped);
  const [modalFontSize, setModalFontSize] = useState(() => Math.min(18, Math.max(11, Math.round(initialFontSize + 1))));
  const modalLineHeight = Math.round(modalFontSize * 1.6);

  return (
    <Modal visible transparent={false} animationType="fade" onRequestClose={onClose}>
      <View
        accessibilityViewIsModal
        style={[styles.modalRoot, { paddingTop: top, paddingBottom: bottom }]}
      >
        <View style={styles.modalHeader}>
          <Text numberOfLines={1} style={styles.modalTitle}>
            {(language || '代码') + ` · ${lines.length} 行`}
          </Text>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="缩小代码字号"
              onPress={() => setModalFontSize((size) => Math.max(11, size - 1))}
              style={styles.headerChip}
            >
              <Text style={styles.headerChipLabel}>A-</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="放大代码字号"
              onPress={() => setModalFontSize((size) => Math.min(18, size + 1))}
              style={styles.headerChip}
            >
              <Text style={styles.headerChipLabel}>A+</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={modalWrapped ? '切换为横向滑动查看代码' : '切换为自动折行查看代码'}
              onPress={() => setModalWrapped((prev) => !prev)}
              style={styles.headerChip}
            >
              <Text style={styles.headerChipLabel}>{modalWrapped ? '横滑' : '折行'}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isWeb ? '复制代码' : '分享代码'}
              onPress={() => void onCopyOrShare()}
              style={styles.headerChip}
            >
              <Text style={[styles.headerChipLabel, { color: accent }]}>{isWeb ? '复制' : '分享'}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭全屏代码"
              onPress={onClose}
              style={styles.modalClose}
            >
              <X color={palette.ink} size={20} />
            </Pressable>
          </View>
        </View>
        <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent}>
          {modalWrapped ? (
            lines.length >= 2 ? (
              <WrappedCodeLines
                lines={lines}
                isDark={isDark}
                isWeb={isWeb}
                styles={styles}
                fontSize={modalFontSize}
                lineHeight={modalLineHeight}
                palette={palette}
              />
            ) : (
              <Text selectable style={[styles.codeWrapped, { fontSize: modalFontSize, lineHeight: modalLineHeight }]}>
                {renderCodeSegments(flatSegments, isDark, false)}
              </Text>
            )
          ) : isWeb ? (
            <pre
              dir="ltr"
              style={{
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                color: palette.ink,
                fontSize: modalFontSize,
                lineHeight: `${modalLineHeight}px`,
                padding: '12px 14px',
                margin: 0,
                maxWidth: '100%',
                overflowX: 'auto',
                whiteSpace: 'pre',
                tabSize: 4,
              }}
            >
              <code style={{ font: 'inherit' }}>{renderCodeSegments(flatSegments, isDark, true)}</code>
            </pre>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator style={styles.codeScroll}>
              <Text selectable style={[styles.code, { fontSize: modalFontSize, lineHeight: modalLineHeight }]}>
                {renderCodeSegments(flatSegments, isDark, false)}
              </Text>
            </ScrollView>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const visualStyles = StyleSheet.create({
  flow: { minWidth: 0, gap: 6 },
  backdrop: { flex: 1, backgroundColor: 'rgba(9, 13, 22, 0.94)' },
  zoomArea: { flex: 1, backgroundColor: 'transparent' },
  zoomControls: { position: 'absolute', flexDirection: 'row', gap: 8 },
  zoomButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#303644' },
});
const codeTypography = { fontSize: 12, lineHeight: 18, paddingVertical: 10, paddingHorizontal: 12 } as const;
const createStyles = (colors: ReturnType<typeof codePalette>, accent: ThemeColors['blueAccent']) => StyleSheet.create({
  card: { minWidth: 0, maxWidth: '100%', borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.surface },
  cardCompact: { borderRadius: 8 },
  codeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, minHeight: 34, borderBottomWidth: 1, borderBottomColor: colors.border },
  language: { flexShrink: 1, color: colors.secondary, paddingVertical: 4, fontSize: 11, lineHeight: 15, fontWeight: '600' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerChip: { minHeight: 26, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  headerChipLabel: { color: colors.secondary, fontSize: 11, fontWeight: '600' },
  codeAction: { minHeight: 32, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: accent, fontSize: 12, fontWeight: '700' },
  codeScroll: { flexGrow: 0 },
  code: { ...codeTypography, flexShrink: 0, color: colors.ink, fontFamily: MONOSPACE_FONT, writingDirection: 'ltr', includeFontPadding: false },
  codeWrapped: { ...codeTypography, flexShrink: 1, color: colors.ink, fontFamily: MONOSPACE_FONT, writingDirection: 'ltr', includeFontPadding: false },
  codeCompact: { paddingVertical: 7, paddingHorizontal: 10 },
  codeLines: { paddingVertical: 9, paddingHorizontal: 10, gap: 2 },
  codeLine: { flexDirection: 'row', alignItems: 'flex-start', minWidth: 0 },
  lineNumber: {
    paddingRight: 8,
    textAlign: 'right',
    fontSize: 11,
    color: colors.secondary,
    opacity: 0.65,
    fontFamily: MONOSPACE_FONT,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  codeLineText: {
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
    color: colors.ink,
    fontFamily: MONOSPACE_FONT,
    writingDirection: 'ltr',
    includeFontPadding: false,
  },
  feedback: { paddingHorizontal: 10, paddingBottom: 6, fontSize: 12, color: colors.secondary },
  modalRoot: { flex: 1, backgroundColor: colors.surface },
  modalHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  modalTitle: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 13, fontWeight: '700' },
  modalClose: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  modalScroll: { flex: 1 },
  modalScrollContent: { flexGrow: 1, paddingBottom: 24 },
});
