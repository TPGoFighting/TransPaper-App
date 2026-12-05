import { Eye, EyeOff } from 'lucide-react-native';
import { useState, type ComponentPropsWithRef } from 'react';
import { TextInput, View } from 'react-native';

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
        'min-h-[42px] rounded-xl border border-input-border bg-input-fill px-3 py-1.5 text-sm text-ink disabled:opacity-50',
        className,
        canReveal && 'pr-12',
      )}
      style={[style, (focused || error) && {
        borderColor: error ? colors.redText : colors.blueText,
        borderWidth: focused ? 2 : 1,
      }]}
    />
  );
  if (!canReveal) return input;
  const Icon = revealed ? EyeOff : Eye;
  return (
    <View className="justify-center">
      {input}
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-1"
        disabled={editable === false}
        accessibilityLabel={revealed ? '隐藏密码' : '显示密码'}
        onPress={() => setRevealed(!revealed)}>
        <Icon size={18} color={colors.textSecondary} />
      </Button>
    </View>
  );
}
