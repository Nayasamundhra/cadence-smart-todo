import { View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/design/ThemeProvider';
import { DEFAULT_TIME, dateToTime, timeToDate, type TimeFieldProps } from './timeFieldTypes';

/** iOS: the native compact time control inline, with a Clear button. */
export function TimeField({ value, onChange, label, clearable = true, testID }: TimeFieldProps) {
  const { space } = useTheme();
  if (value === null) {
    return (
      <Button
        label={`Add ${label.toLowerCase()}`}
        variant="secondary"
        size="md"
        testID={testID}
        onPress={() => onChange(DEFAULT_TIME)}
      />
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <DateTimePicker
        testID={testID}
        accessibilityLabel={label}
        value={timeToDate(value)}
        mode="time"
        display="compact"
        onValueChange={(_event, date) => onChange(dateToTime(date))}
      />
      {clearable && (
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
