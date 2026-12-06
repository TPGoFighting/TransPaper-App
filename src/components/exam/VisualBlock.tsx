import { X, ZoomIn, ZoomOut } from 'lucide-react-native';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import type { ThemeColors } from '@/theme/tokens';

import { AutoSizeWebView } from './AutoSizeWebView';
import { codeLanguage, codePalette, highlightCode, splitVisualCode, syntaxColor } from './math-html';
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

type SnippetMark = { start: number; end: number; backgroundColor: string };

export const CodeCard = memo(function CodeCard({ code, lang, showAction = true, marks }: {
  code: string; lang?: string; showAction?: boolean; marks?: SnippetMark[];
}) {
  const { colors, isDark } = useTheme();
  const palette = useMemo(() => codePalette(isDark), [isDark]);
  const styles = useMemo(() => createStyles(palette, colors.blueAccent), [palette, colors.blueAccent]);
  const isWeb = Platform.OS === 'web';
  const [feedback, setFeedback] = useState('');
  const language = lang?.trim() || (showAction ? codeLanguage(code) : undefined);
  const tokens = useMemo(() => highlightCode(code, language), [code, language]);
  const renderedTokens: ReactNode[] = [];
  let offset = 0;
  for (const { text, kind } of tokens) {
    const end = offset + text.length;
    const color = kind ? syntaxColor(kind, isDark) : undefined;
    const render = (start: number, stop: number, backgroundColor?: string) => {
      const body = code.slice(start, stop);
      const tokenStyle = { color, backgroundColor };
      if (!color && !backgroundColor) return body;
      return isWeb ? <span key={start} style={tokenStyle}>{body}</span>
        : <Text key={start} style={tokenStyle}>{body}</Text>;
    };
    for (const mark of marks ?? []) {
      if (mark.start >= end) break;
      if (mark.end <= offset) continue;
      if (mark.start > offset) renderedTokens.push(render(offset, mark.start));
      const stop = Math.min(end, mark.end);
      renderedTokens.push(render(Math.max(offset, mark.start), stop, mark.backgroundColor));
      offset = stop;
    }
    if (offset < end) renderedTokens.push(render(offset, end));
    offset = end;
  }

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
    <View style={styles.card}>
      {(language || showAction) && (
        <View style={styles.codeHeader}>
          <Text numberOfLines={1} style={styles.language}>{language || '代码'}</Text>
          {showAction && (
            <PressableScale onPress={() => void copyOrShare()} style={styles.codeAction}>
              <Text style={styles.actionLabel}>{isWeb ? '复制' : '分享'}</Text>
            </PressableScale>
          )}
        </View>
      )}
      {isWeb ? (
        <pre dir="ltr" style={{ fontFamily: 'monospace', color: palette.ink, fontSize: 12, lineHeight: '18px', padding: '10px 12px', margin: 0, maxWidth: '100%', overflowX: 'auto', whiteSpace: 'pre', tabSize: 4 }}>
          <code style={{ font: 'inherit' }}>{renderedTokens}</code>
        </pre>
      ) : (
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator directionalLockEnabled style={styles.codeScroll}>
          <Text selectable style={styles.code}>{renderedTokens}</Text>
        </ScrollView>
      )}
      {!!feedback && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{feedback}</Text>}
    </View>
  );
});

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
  codeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  language: { flexShrink: 1, color: colors.secondary, paddingVertical: 4, fontSize: 11, lineHeight: 15, fontWeight: '600' },
  codeAction: { minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: accent, fontSize: 12, fontWeight: '700' },
  codeScroll: { flexGrow: 0 },
  code: { ...codeTypography, flexShrink: 0, color: colors.ink, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), writingDirection: 'ltr', includeFontPadding: false },
  feedback: { paddingHorizontal: 10, paddingBottom: 6, fontSize: 12, color: colors.secondary },
});
