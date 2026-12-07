import { Eye, EyeOff } from 'lucide-react-native';
import { useState, type ComponentPropsWithRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { AppIcon } from '@/components/apple/AppIcon';
import { cn } from '@/lib/utils';
import { useTheme } from '@/theme/ThemeProvider';

import { Button } from './Button';

type InputProps = ComponentPropsWithRef<typeof TextInput> & {
  error?: boolean;
  secureToggle?: boolean;
};

export function Input({
  className, multiline, error, secureToggle, secureTextEntry, editable,
  onFocus, onBlur, style, ...props
}: InputProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const canReveal = secureToggle && !multiline;
  const input = (
    <TextInput
      underlineColorAndroid="transparent"
      placeholderTextColorClassName="accent-placeholder"
      selectionColor={colors.borderStrong}
      cursorColor={colors.ink}
      {...props}
      editable={editable}
      multiline={multiline}
      secureTextEntry={canReveal ? !revealed : secureTextEntry}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      className={cn(
        'min-h-[44px] rounded-[12px] border-input-border bg-input-fill px-3.5 py-2 text-[15px] text-ink disabled:opacity-50',
        className,
        canReveal && 'pr-12',
      )}
      style={[styles.field, style, (focused || error) && {
        borderColor: error ? colors.redText : colors.ink,
      }]}
    />
  );
  if (!canReveal) return input;
  return (
    <View className="justify-center">
      {input}
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-0.5"
        disabled={editable === false}
        accessibilityLabel={revealed ? '隐藏密码' : '显示密码'}
        onPress={() => setRevealed(!revealed)}>
        <AppIcon sf={revealed ? 'eye.slash' : 'eye'} fallback={revealed ? EyeOff : Eye} size={18} color={colors.textSecondary} />
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth },
});
