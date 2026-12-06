import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';

import { BASE_URL } from '@/api/tpaper';
import { useTheme } from '@/theme/ThemeProvider';
import { scaleFontSize } from '@/theme/typography';

import { AutoSizeWebView } from './AutoSizeWebView';
import { CodeCard } from './VisualBlock';
import { codeCssVariables, codeLanguage, KATEX_STYLESHEET, MATH_LAYOUT_CSS, parseNativeInline, renderMathDocument, renderMathMarkup, splitRichCode } from './math-html';

type MathRichTextProps = {
  text: string;
  style?: StyleProp<TextStyle>;
  accessibilityRole?: TextProps['accessibilityRole'];
  interactive?: boolean;
  codeVariant?: 'card' | 'option';
};

type SurfaceProps = {
  document: Parameters<typeof renderMathDocument>[0];
  containerStyle?: ViewStyle;
  accessibilityRole?: TextProps['accessibilityRole'];
  interactive?: boolean;
};

export const MathFormula = memo(function MathFormula({ latex }: { latex: string }) {
  const { colors, fontScale, webFontFamily } = useTheme();
  const document = useMemo(() => ({
    content: latex, mode: 'formula' as const, textColor: colors.ink,
    fontSize: scaleFontSize(14.5, fontScale), lineHeight: scaleFontSize(20, fontScale),
    fontFamily: webFontFamily, backgroundColor: 'transparent', paddingX: 10, paddingY: 4,
  }), [colors.ink, fontScale, latex, webFontFamily]);
  return <MathSurface interactive document={document} />;
});

export const MathRichText = memo(function MathRichText(props: MathRichTextProps) {
  const { text, style, accessibilityRole, codeVariant = 'card' } = props;
  const parts = useMemo(() => splitRichCode(text), [text]);
  if (!parts.some((part) => part.type === 'block')) return <RichTextFragment {...props} />;

  const { flex } = StyleSheet.flatten(style) ?? {};
  return (
    <View style={[styles.codeFlow, { flex }]} accessibilityRole={accessibilityRole}>
      {parts.map((part, index) => {
        if (part.type === 'block') {
          return (
            <CodeCard
              key={index}
              code={part.body}
              lang={part.lang ?? codeLanguage(part.body)}
              showAction={false}
              compact={codeVariant === 'option'}
            />
          );
        }
        const body = part.body.replace(/^\n|\n$/g, '');
        return body.trim() ? <RichTextFragment key={index} {...props} text={body} accessibilityRole={undefined} /> : null;
      })}
    </View>
  );
});

function RichTextFragment({ text, style, accessibilityRole, interactive = false, codeVariant = 'card' }: MathRichTextProps) {
  const { colors, fontScale, appFontFamily, webFontFamily } = useTheme();
  const inline = useMemo(() => parseNativeInline(text), [text]);
  const codeStyle = useMemo(
    () => ({ ...styles.inlineCode, backgroundColor: colors.surfaceSubtle }),
    [colors.surfaceSubtle],
  );
  const flat = StyleSheet.flatten(style) ?? {};
  const resolvedFontSize = typeof flat.fontSize === 'number' ? flat.fontSize : scaleFontSize(13.5, fontScale);
  const resolvedLineHeight = typeof flat.lineHeight === 'number' ? flat.lineHeight : Math.ceil(resolvedFontSize * 1.45);
  const resolvedFontFamily = flat.fontFamily ?? appFontFamily;
  if (inline !== null) {
    const standalone = inline.length === 1 && inline[0].type === 'inline' ? inline[0] : undefined;
    return (
      <Text
        selectable={codeVariant !== 'option'}
        accessibilityRole={accessibilityRole}
        style={[
          { color: colors.ink, fontSize: resolvedFontSize, lineHeight: resolvedLineHeight },
          style,
          resolvedFontFamily ? { fontFamily: resolvedFontFamily } : undefined,
          standalone && codeStyle,
          standalone && [styles.standaloneCode, { borderColor: colors.border }],
        ]}
      >
        {standalone ? standalone.body : renderInlineParts(inline, codeStyle)}
      </Text>
    );
  }

  const { color = colors.ink, fontWeight, fontStyle, flex } = flat;
  return (
    <MathSurface
      document={{
        content: text, mode: 'rich', textColor: String(color), fontSize: resolvedFontSize, lineHeight: resolvedLineHeight,
        fontWeight: fontWeight === undefined ? undefined : String(fontWeight),
        fontStyle,
        fontFamily: flat.fontFamily ? String(flat.fontFamily) : webFontFamily,
        backgroundColor: 'transparent',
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
  const { content, mode, textColor, fontSize, lineHeight, fontWeight, fontStyle, fontFamily, backgroundColor, cssVariables, paddingX, paddingY } = document;
  const source = useMemo(() => ({
    html: renderMathDocument({
      content, mode, textColor, fontSize: fontSize * fontScale, lineHeight: lineHeight * fontScale,
      fontWeight, fontStyle, fontFamily, backgroundColor, cssVariables, paddingX, paddingY,
    }),
    baseUrl: BASE_URL + '/',
  }), [content, mode, textColor, fontSize, fontScale, lineHeight, fontWeight, fontStyle, fontFamily, backgroundColor, cssVariables, paddingX, paddingY]);
  const estimatedHeight = useMemo(() => {
    const charsPerLine = Math.max(1, Math.floor((width || windowWidth - 32) / (fontSize * fontScale * 0.7)));
    // LaTeX source length and line breaks substantially overstate the initial display height.
    const estimatedLines = mode === 'formula' ? 1 : content
      .replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^\n$]+\$/g, ' x ')
      .split(/\r\n?|\n/)
      .reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
    return Math.ceil(estimatedLines * lineHeight * fontScale + 2 * (paddingY ?? 0));
  }, [content, fontScale, fontSize, lineHeight, mode, paddingY, width, windowWidth]);

  return (
    <AutoSizeWebView
      source={source}
      initialHeight={estimatedHeight}
      allowHorizontalScroll={interactive}
      onWidthChange={setWidth}
      androidLayerType="hardware"
      pointerEvents={interactive ? 'auto' : 'none'}
      accessible={!interactive}
      accessibilityLabel={interactive ? undefined : content}
      accessibilityRole={accessibilityRole}
      containerStyle={containerStyle}
      webViewAccessible={false}
    />
  );
}

function WebMath({ document: options, containerStyle, accessibilityRole }: SurfaceProps) {
  const root = useRef<HTMLDivElement>(null);
  const { content, mode, textColor, fontSize, lineHeight, fontWeight, fontStyle, fontFamily, cssVariables, paddingX, paddingY } = options;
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
  }, [markup, fontFamily, fontSize, fontStyle, fontWeight]);

  return (
    <View accessible accessibilityLabel={content} accessibilityRole={accessibilityRole} style={[styles.container, containerStyle]}>
      <div
        ref={root}
        className={`tpaper-math tpaper-math--${mode}`}
        style={{
          ...cssVariables, color: textColor, fontSize, lineHeight: `${lineHeight}px`, fontWeight, fontStyle,
          fontFamily: fontFamily || 'system-ui, sans-serif', padding: `${paddingY ?? 0}px ${paddingX ?? 0}px`,
          textAlign: mode === 'formula' ? 'center' : 'left',
        }}
        dangerouslySetInnerHTML={markup}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  inlineCode: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 13, fontWeight: '400', fontStyle: 'normal' },
  standaloneCode: { alignSelf: 'flex-start', maxWidth: '100%', borderWidth: 1, borderRadius: 4, paddingHorizontal: 4 },
  codeFlow: { minWidth: 0, gap: 6 },
  bold: { fontWeight: 'bold' },
  italic: { fontStyle: 'italic' },
  container: { minWidth: 0, overflow: 'hidden' },
});
