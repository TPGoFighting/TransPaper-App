import { useMemo, useState } from 'react';
import { Platform, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { WebView } from 'react-native-webview';

import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme } from '@/theme/ThemeProvider';
import type { ThemeColors } from '@/theme/tokens';

import { codeLanguage } from './math-html';
import { sanitizeVisualHtml, VISUAL_CSS } from './visual-html';

export function VisualBlock({ html }: { html: string }) {
  const { colors, isDark } = useTheme();
  const markup = useMemo(() => sanitizeVisualHtml(html), [html]);
  const cssVariables = {
    '--tp-visual-ink': colors.ink,
    '--tp-visual-secondary': colors.textSecondary,
    '--tp-visual-surface': colors.surface,
    '--tp-visual-border': colors.border,
    '--tp-visual-subtle': colors.surfaceSubtle,
  };
  const className = isDark ? 'tp-visual tp-visual--dark' : 'tp-visual';
  if (Platform.OS === 'web') {
    return (
      <div style={{ ...cssVariables, minWidth: 0, fontSize: 14, lineHeight: 1.4 }}>
        <style>{VISUAL_CSS}</style>
        <div className={className} dangerouslySetInnerHTML={{ __html: markup }} />
      </div>
    );
  }
  return <NativeVisual key={markup} markup={markup} className={className} paletteCss={Object.entries(cssVariables).map(([key, value]) => `${key}: ${value};`).join(' ')} />;
}

function NativeVisual({ markup, className, paletteCss }: { markup: string; className: string; paletteCss: string }) {
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(120);
  const [contentWidth, setContentWidth] = useState<number>();
  const source = useMemo(() => ({
    html: `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-visual-size';">
<style>
  html, body { margin: 0; padding: 0; overflow: hidden; background: transparent; }
  body { font: ${14 * fontScale}px/1.4 system-ui, sans-serif; -webkit-text-size-adjust: 100%; }
  *, *::before, *::after { box-sizing: border-box; }
  :root { ${paletteCss} }
  ${VISUAL_CSS}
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
  }), [className, fontScale, markup, paletteCss]);

  const needsHorizontalScroll = width > 0 && contentWidth !== undefined && contentWidth > width + 4;
  const webViewSurface = (
    <View
      pointerEvents="none"
      style={{ height, width: needsHorizontalScroll ? contentWidth : '100%', minWidth: '100%' }}
    >
      <WebView
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
        source={source}
        onMessage={({ nativeEvent }) => {
          try {
            const parsed = JSON.parse(nativeEvent.data) as { height?: unknown; width?: unknown };
            const h = Number(parsed.height);
            const w = Number(parsed.width);
            if (Number.isFinite(h) && h > 0) setHeight((prev) => Math.abs(prev - h) < 1 ? prev : h);
            if (Number.isFinite(w) && w > 0) setContentWidth((prev) => prev !== undefined && Math.abs(prev - w) < 1 ? prev : w);
          } catch {
            const measured = Number(nativeEvent.data);
            if (Number.isFinite(measured) && measured > 0) setHeight(measured);
          }
        }}
        scrollEnabled={false}
        nestedScrollEnabled={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        style={{ backgroundColor: 'transparent' }}
      />
    </View>
  );

  return (
    <View
      onLayout={({ nativeEvent: { layout } }) => {
        if (Math.abs(layout.width - width) >= 1) setWidth(layout.width);
      }}
      style={{ height, overflow: 'hidden' }}
    >
      {needsHorizontalScroll ? (
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator overScrollMode="never">
          {webViewSurface}
        </ScrollView>
      ) : (
        webViewSurface
      )}
    </View>
  );
}

export function CodeCard({ code, lang }: { code: string; lang?: string }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isWeb = Platform.OS === 'web';
  const [feedback, setFeedback] = useState('');
  const language = lang?.trim() || codeLanguage(code) || '代码';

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
      <View style={styles.codeHeader}>
        <Text style={styles.language}>{language}</Text>
        <PressableScale onPress={() => void copyOrShare()} style={styles.codeAction}>
          <Text style={styles.actionLabel}>{isWeb ? '复制' : '分享'}</Text>
        </PressableScale>
      </View>
      <ScrollView horizontal nestedScrollEnabled style={styles.codeScroll}>
        <Text selectable style={styles.code}>{code}</Text>
      </ScrollView>
      {!!feedback && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{feedback}</Text>}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.surfaceSubtle },
  codeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  language: { flexShrink: 1, color: colors.textSecondary, backgroundColor: colors.border, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: '700' },
  codeAction: { minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: colors.blueAccent, fontSize: 12, fontWeight: '700' },
  codeScroll: { flexGrow: 0 },
  code: { color: colors.ink, fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }), fontSize: 13, lineHeight: 20, padding: 10 },
  feedback: { paddingHorizontal: 10, paddingBottom: 6, fontSize: 12, color: colors.textSecondary },
});
