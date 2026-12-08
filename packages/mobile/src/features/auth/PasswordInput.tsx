import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Input, type InputProps } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import { passwordStrength, strengthLabel } from './validation';

export interface PasswordInputProps extends Omit<
  InputProps,
  'secureTextEntry' | 'autoCapitalize' | 'autoCorrect'
> {
  /** Show the strength hint under the field (sign-up and reset only). */
  showStrength?: boolean;
}

/** A password field with a show/hide control and an optional strength hint. */
export function PasswordInput({ showStrength = false, value, ...rest }: PasswordInputProps) {
  const { space } = useTheme();
  const [visible, setVisible] = useState(false);
  const text = value ?? '';
  return (
    <View style={{ gap: space[2] }}>
      <Input
        {...rest}
        value={value}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="password"
      />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {showStrength && text.length > 0 ? (
          <Text variant="caption" color="textSecondary" testID="password-strength">
            Strength: {strengthLabel[passwordStrength(text)]}
          </Text>
        ) : (
          <View />
        )}
        <Pressable
          onPress={() => setVisible((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Hide password' : 'Show password'}
          hitSlop={space[3]}
        >
          <Text variant="caption" color="accent">
            {visible ? 'Hide' : 'Show'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
