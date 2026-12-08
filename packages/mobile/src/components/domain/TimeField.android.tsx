import { View } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/design/ThemeProvider';
import { DEFAULT_TIME, dateToTime, timeToDate, type TimeFieldProps } from './timeFieldTypes';

/** Android: a button showing the time that opens the system time dialog, with a Clear button. */
export function TimeField({ value, onChange, label, clearable = true, testID }: TimeFieldProps) {
  const { space } = useTheme();
  const open = () =>
    DateTimePickerAndroid.open({
      value: timeToDate(value ?? DEFAULT_TIME),
      mode: 'time',
      is24Hour: true,
      onValueChange: (_event, date) => onChange(dateToTime(date)),
    });

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <Button
        label={value ?? `Add ${label.toLowerCase()}`}
        variant="secondary"
        size="md"
        testID={testID}
        accessibilityLabel={value ? `${label}: ${value}. Change` : `Add ${label.toLowerCase()}`}
        onPress={open}
      />
      {value !== null && clearable && (
        <Button
          label="Clear"
          variant="ghost"
          size="sm"
          accessibilityLabel={`Clear ${label.toLowerCase()}`}
          onPress={() => onChange(null)}
        />
      )}
    </View>
  );
}
