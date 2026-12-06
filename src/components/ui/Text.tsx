import { Slot } from '@rn-primitives/slot';
import { createContext, useContext, useMemo, type ComponentPropsWithRef } from 'react';
import { StyleSheet, Text as NativeText, type TextStyle } from 'react-native';

import { cn } from '@/lib/utils';
import { useTheme } from '@/theme/ThemeProvider';
import { extractTailwindFontSize, scaleFontSize } from '@/theme/typography';

export const TextClassContext = createContext<string | undefined>(undefined);

type TextProps = ComponentPropsWithRef<typeof NativeText> & { asChild?: boolean; fixed?: boolean };

export function Text({ asChild, fixed, className, style, ...props }: TextProps) {
  const inheritedClassName = useContext(TextClassContext);
  const { fontScale, fontPreset, appFontFamily } = useTheme();
  const classes = cn('text-[13px] text-ink', inheritedClassName, className);

  const dynamicStyle = useMemo<TextStyle>(() => {
    const flat = StyleSheet.flatten(style) ?? {};
    const classMetrics = extractTailwindFontSize(classes);
    const baseSize = typeof flat.fontSize === 'number' ? flat.fontSize : (classMetrics?.fontSize ?? 13);
    const baseLine = typeof flat.lineHeight === 'number' ? flat.lineHeight : classMetrics?.lineHeight;
    const scaledSize = scaleFontSize(baseSize, fontScale);
    const ratio = baseSize > 0 ? scaledSize / baseSize : fontScale;
    const shouldScale = fontScale !== 1 || Boolean(classMetrics) || typeof flat.fontSize === 'number';
    return {
      ...(shouldScale ? { fontSize: scaledSize } : {}),
      ...(shouldScale && baseLine !== undefined ? { lineHeight: Math.round(baseLine * ratio * 2) / 2 } : {}),
      ...(appFontFamily && !flat.fontFamily ? { fontFamily: appFontFamily } : {}),
      ...(fontPreset === 'compact' && flat.letterSpacing === undefined ? { letterSpacing: -0.2 } : {}),
    };
  }, [appFontFamily, classes, fontPreset, fontScale, style]);

  const mergedStyle = style ? [style, dynamicStyle] : dynamicStyle;

  if (fixed) {
    return <NativeText {...props} style={style} />;
  }

  if (asChild) {
    return <Slot<typeof NativeText> {...props} style={mergedStyle} className={classes} />;
  }

  return <NativeText {...props} style={mergedStyle} className={classes} />;
}
