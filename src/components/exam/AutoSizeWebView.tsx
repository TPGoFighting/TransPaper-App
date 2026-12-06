import { useState } from 'react';
import { ScrollView, View, type LayoutChangeEvent, type TextProps, type ViewStyle } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

type Props = {
  source: WebViewProps['source'];
  initialHeight: number;
  allowHorizontalScroll: boolean;
  measureContainerWidth?: boolean;
  onWidthChange?: (width: number) => void;
  onShouldStartLoadWithRequest?: WebViewProps['onShouldStartLoadWithRequest'];
  androidLayerType?: WebViewProps['androidLayerType'];
  pointerEvents?: 'auto' | 'none';
  accessible?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: TextProps['accessibilityRole'];
  containerStyle?: ViewStyle;
  webViewAccessible?: boolean;
  webViewStyle?: ViewStyle;
};

export function AutoSizeWebView({
  source,
  initialHeight,
  allowHorizontalScroll,
  onWidthChange,
  onShouldStartLoadWithRequest,
  androidLayerType,
  pointerEvents,
  accessible,
  accessibilityLabel,
  accessibilityRole,
  containerStyle,
  webViewAccessible,
  webViewStyle,
}: Props) {
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState<number>();
  const [contentWidth, setContentWidth] = useState<number>();
  const [internalScroll, setInternalScroll] = useState(false);

  function handleLayout({ nativeEvent: { layout } }: LayoutChangeEvent) {
    if (Math.abs(layout.width - width) < 1) return;
    setWidth(layout.width);
    onWidthChange?.(layout.width);
    if (width > 0 && onWidthChange) {
      setHeight(undefined);
      setContentWidth(undefined);
    }
  }

  function handleMessage({ nativeEvent: { data } }: WebViewMessageEvent) {
    let measuredH = Number(data);
    let measuredW: number | undefined;
    if (!Number.isFinite(measuredH)) {
      try {
        const parsed = JSON.parse(data) as { height?: unknown; width?: unknown; internalScroll?: unknown };
        if (typeof parsed.internalScroll === 'boolean') setInternalScroll(parsed.internalScroll);
        measuredH = Number(parsed.height);
        const w = Number(parsed.width);
        if (Number.isFinite(w) && w > 0) measuredW = w;
      } catch {
        return;
      }
    }
    if (Number.isFinite(measuredH) && measuredH > 0) {
      setHeight((prev) => (prev !== undefined && Math.abs(prev - measuredH) < 1 ? prev : measuredH));
    }
    if (measuredW !== undefined) {
      setContentWidth((prev) => (prev !== undefined && Math.abs(prev - measuredW) < 1 ? prev : measuredW));
    }
  }

  const resolvedHeight = height ?? initialHeight;
  const scrollable = allowHorizontalScroll && width > 0 && contentWidth !== undefined && contentWidth > width + 4;
  const scrollWithinDocument = allowHorizontalScroll && internalScroll && !scrollable;
  const surface = (
    <View pointerEvents={scrollWithinDocument ? 'auto' : 'none'} style={{ height: resolvedHeight, width: scrollable ? contentWidth : '100%', minWidth: '100%' }}>
      <WebView
        accessible={webViewAccessible}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
        source={source}
        onMessage={handleMessage}
        scrollEnabled={scrollWithinDocument}
        directionalLockEnabled
        nestedScrollEnabled={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        androidLayerType={androidLayerType}
        style={webViewStyle ?? { backgroundColor: 'transparent' }}
      />
    </View>
  );

  return (
    <View
      accessible={accessible}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      pointerEvents={pointerEvents}
      onLayout={handleLayout}
      style={[{ minWidth: 0, overflow: 'hidden', height: resolvedHeight }, containerStyle]}
    >
      {scrollable ? (
        <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator overScrollMode="never">
          {surface}
        </ScrollView>
      ) : surface}
    </View>
  );
}
