import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions,
  type LayoutChangeEvent, type StyleProp, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { BASE_URL } from '@/api/tpaper';
import { useTheme } from '@/theme/ThemeProvider';

import { CodeCard } from './VisualBlock';
import { codeCssVariables, KATEX_STYLESHEET, MATH_LAYOUT_CSS, parseNativeInline, renderMathDocument, renderMathMarkup, splitRichCode } from './math-html';

type MathRichTextProps = {
  text: string;
  style?: StyleProp<TextStyle>;
  accessibilityRole?: TextProps['accessibilityRole'];
  interactive?: boolean;
};

type SurfaceProps = {
  document: Parameters<typeof renderMathDocument>[0];
  containerStyle?: ViewStyle;
  accessibilityRole?: TextProps['accessibilityRole'];
  interactive?: boolean;
};

export function MathFormula({ latex }: { latex: string }) {
  const { colors } = useTheme();
  return (
    <MathSurface
      interactive
      document={{
        content: latex, mode: 'formula', textColor: colors.ink, fontSize: 16, lineHeight: 22,
        backgroundColor: 'transparent', paddingX: 10, paddingY: 4,
      }}
    />
  );
}

export function MathRichText(props: MathRichTextProps) {
  const { text, style, accessibilityRole } = props;
  const parts = useMemo(() => splitRichCode(text), [text]);
  if (!parts.some((part) => part.type === 'block')) return <RichTextFragment {...props} />;

  const { flex } = StyleSheet.flatten(style) ?? {};
  return (
    <View style={[styles.codeFlow, { flex }]} accessibilityRole={accessibilityRole}>
      {parts.map((part, index) => {
        if (part.type === 'block') {
          return <CodeCard key={index} code={part.body} lang={part.lang} showAction={false} />;
        }
        const body = part.body.replace(/^\n|\n$/g, '');
        return body.trim() ? <RichTextFragment key={index} {...props} text={body} accessibilityRole={undefined} /> : null;
      })}
    </View>
  );
}

function RichTextFragment({ text, style, accessibilityRole, interactive = false }: MathRichTextProps) {
  const { colors } = useTheme();
  const inline = useMemo(() => parseNativeInline(text), [text]);
  if (inline !== null) {
    const codeStyle = { ...styles.inlineCode, backgroundColor: colors.surfaceSubtle };
    const standalone = inline.length === 1 && inline[0].type === 'inline' ? inline[0] : undefined;
    return (
      <Text
        selectable
        accessibilityRole={accessibilityRole}
        style={[
          { color: colors.ink }, style,
          standalone && codeStyle,
          standalone && [styles.standaloneCode, { borderColor: colors.border }],
        ]}
      >
        {standalone ? standalone.body : renderInlineParts(inline, codeStyle)}
      </Text>
    );
  }

  const { color = colors.ink, fontSize = 14, lineHeight = Math.ceil(fontSize * 1.4), fontWeight, flex } =
    StyleSheet.flatten(style) ?? {};
  return (
    <MathSurface
      document={{
        content: text, mode: 'rich', textColor: String(color), fontSize, lineHeight,
        fontWeight: fontWeight === undefined ? undefined : String(fontWeight), backgroundColor: 'transparent',
      }}
      containerStyle={{ flex }}
      accessibilityRole={accessibilityRole}
      interactive={interactive}
    />
  );
}

function renderInlineParts(parts: NonNullable<ReturnType<typeof parseNativeInline>>, codeStyle: TextStyle) {
  return parts.map((part, index): React.ReactNode => {
    if (part.type === 'text') return part.body;
    if (part.type === 'inline') return <Text key={index} style={codeStyle}>{part.body}</Text>;
    return (
      <Text key={index} style={part.type === 'bold' ? styles.bold : styles.italic}>
        {renderInlineParts(part.children, codeStyle)}
      </Text>
    );
  });
}

function MathSurface(props: SurfaceProps) {
  const { colors, isDark } = useTheme();
  const cssVariables = useMemo(() => ({
    ...codeCssVariables(isDark),
    '--tp-subtle': colors.surfaceSubtle,
    '--tp-border': colors.border,
    '--tp-secondary': colors.textSecondary,
    '--tp-tint': colors.blueSoft,
    '--tp-accent': colors.blueAccent,
  }), [colors, isDark]);
  const options = { ...props.document, cssVariables };
  return Platform.OS === 'web'
    ? <WebMath {...props} document={options} />
    : <NativeMath key={props.document.content} {...props} document={options} />;
}

function NativeMath({ document, containerStyle, accessibilityRole, interactive = false }: SurfaceProps) {
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState<number>();
  const [contentWidth, setContentWidth] = useState<number>();
  const { content, mode, textColor, fontSize, lineHeight, fontWeight, backgroundColor, cssVariables, paddingX, paddingY } = document;
  const source = useMemo(() => ({
    html: renderMathDocument({
      content, mode, textColor, fontSize: fontSize * fontScale, lineHeight: lineHeight * fontScale,
      fontWeight, backgroundColor, cssVariables, paddingX, paddingY,
    }),
    baseUrl: BASE_URL + '/',
  }), [content, mode, textColor, fontSize, fontScale, lineHeight, fontWeight, backgroundColor, cssVariables, paddingX, paddingY]);
  const charsPerLine = Math.max(1, Math.floor((width || windowWidth - 32) / (fontSize * fontScale * 0.7)));
  // LaTeX source length and line breaks substantially overstate the initial display height.
  const estimatedLines = mode === 'formula' ? 1 : content
    .replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^\n$]+\$/g, ' x ')
    .split(/\r\n?|\n/)
    .reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
  const estimatedHeight = estimatedLines * lineHeight * fontScale + 2 * (paddingY ?? 0);

  function onLayout({ nativeEvent: { layout } }: LayoutChangeEvent) {
    if (Math.abs(layout.width - width) < 1) return;
    setWidth(layout.width);
    if (width > 0) {
      setHeight(undefined);
      setContentWidth(undefined);
    }
  }

  function onMessage({ nativeEvent: { data } }: WebViewMessageEvent) {
    let measuredHeight = Number(data);
    let measuredWidth: number | undefined;
    if (!Number.isFinite(measuredHeight)) {
      try {
        const parsed = JSON.parse(data) as { height?: unknown; width?: unknown };
        measuredHeight = Number(parsed.height);
        const w = Number(parsed.width);
        if (Number.isFinite(w) && w > 0) measuredWidth = w;
      } catch {
        return;
      }
    }
    if (Number.isFinite(measuredHeight) && measuredHeight > 0) {
      setHeight((previous) => previous !== undefined && Math.abs(previous - measuredHeight) < 1 ? previous : measuredHeight);
    }
    if (measuredWidth !== undefined) {
      setContentWidth((previous) => previous !== undefined && Math.abs(previous - measuredWidth) < 1 ? previous : measuredWidth);
    }
  }

  const resolvedHeight = height ?? Math.ceil(estimatedHeight);
  const needsHorizontalScroll = interactive && width > 0 && contentWidth !== undefined && contentWidth > width + 4;
  const webViewSurface = (
    <View
      pointerEvents="none"
      style={[
        styles.surface,
        { height: resolvedHeight, width: needsHorizontalScroll ? contentWidth : '100%' },
      ]}
    >
      <WebView
        accessible={false}
        originWhitelist={['*']}
        source={source}
        onMessage={onMessage}
        scrollEnabled={false}
        nestedScrollEnabled={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        androidLayerType="hardware"
        style={styles.webView}
      />
    </View>
  );

  return (
    <View
      accessible={!interactive}
      accessibilityLabel={interactive ? undefined : content}
      accessibilityRole={accessibilityRole}
      pointerEvents={interactive ? 'auto' : 'none'}
      onLayout={onLayout}
      style={[styles.container, containerStyle, { height: resolvedHeight }]}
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

function WebMath({ document: options, containerStyle, accessibilityRole }: SurfaceProps) {
  const root = useRef<HTMLDivElement>(null);
  const { content, mode, textColor, fontSize, lineHeight, fontWeight, cssVariables, paddingX, paddingY } = options;
  const markup = useMemo(() => ({ __html: renderMathMarkup(content, mode) }), [content, mode]);

  useEffect(() => {
    let link = document.querySelector<HTMLLinkElement>('#tpaper-katex');
    if (!link) {
      link = document.createElement('link');
      link.id = 'tpaper-katex';
      link.rel = 'stylesheet';
      link.href = KATEX_STYLESHEET;
      link.addEventListener('load', () => {
        document.documentElement.dataset.tpaperKatex = 'ready';
      }, { once: true });
      document.head.append(link);
      const style = document.createElement('style');
      style.textContent = MATH_LAYOUT_CSS;
      document.head.append(style);
    }
    const element = root.current;
    if (!element) return;

    const fit = () => {
      element.querySelectorAll<HTMLElement>('.katex-display').forEach((block) => {
        const math = block.querySelector<HTMLElement>('.katex');
        if (!math) return;
        math.style.fontSize = '';
        const width = block.clientWidth;
        if (width > 0 && math.scrollWidth > width) {
          const size = parseFloat(getComputedStyle(math).fontSize);
          math.style.fontSize = Math.max(11, Math.floor(size * width / math.scrollWidth)) + 'px';
        }
        block.toggleAttribute('data-overflow', width > 0 && math.scrollWidth > width);
      });
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    link.addEventListener('load', fit);
    document.fonts?.addEventListener('loadingdone', fit);
    return () => {
      observer.disconnect();
      link.removeEventListener('load', fit);
      document.fonts?.removeEventListener('loadingdone', fit);
    };
  }, [markup, fontSize, fontWeight]);

  return (
    <View accessible accessibilityLabel={content} accessibilityRole={accessibilityRole} style={[styles.container, containerStyle]}>
      <div
        ref={root}
        className={`tpaper-math tpaper-math--${mode}`}
        style={{
          ...cssVariables, color: textColor, fontSize, lineHeight: `${lineHeight}px`, fontWeight,
          fontFamily: 'system-ui, sans-serif', padding: `${paddingY ?? 0}px ${paddingX ?? 0}px`,
          textAlign: mode === 'formula' ? 'center' : 'left',
        }}
        dangerouslySetInnerHTML={markup}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  inlineCode: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 13, fontWeight: '400' },
  standaloneCode: { alignSelf: 'flex-start', maxWidth: '100%', borderWidth: 1, borderRadius: 4, paddingHorizontal: 4 },
  codeFlow: { minWidth: 0, gap: 6 },
  bold: { fontWeight: 'bold' },
  italic: { fontStyle: 'italic' },
  container: { minWidth: 0, overflow: 'hidden' },
  surface: { minWidth: '100%' },
  webView: { backgroundColor: 'transparent' },
});
