/** Shared by the platform implementations of TimeField (TimeField.ios.tsx / TimeField.android.tsx). */

export interface TimeFieldProps {
  /** `HH:mm`, or null for "no time". */
  value: string | null;
  onChange: (value: string | null) => void;
  /** Shown on the "add" button and read by screen readers, for example "Due time". */
  label: string;
  /** Show a Clear button when there is a value (default true). Off where a time is always required. */
  clearable?: boolean;
  testID?: string;
}

/** A Date carrying only the hour and minute (the date part is irrelevant to the native time pickers). */
export function timeToDate(time: string): Date {
  return new Date(2000, 0, 1, Number(time.slice(0, 2)), Number(time.slice(3, 5)));
}

export function dateToTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** The time a field starts at when the user first adds one. */
export const DEFAULT_TIME = '09:00';
