import { addDays, isoWeekday, startOfWeek, type DateString } from './dates';

/**
 * The date shortcuts of the picker (doc 02 2.6 DateTimePickerSheet) and of quick add's "this weekend" and
 * "next week". `weekStart` is the preference numbering: 0 = Sunday, 1 = Monday, 6 = Saturday.
 */
export type DateShortcut = 'today' | 'tomorrow' | 'this_weekend' | 'next_week';

export function shortcutDate(
  shortcut: DateShortcut,
  today: DateString,
  weekStart: 0 | 1 | 6,
): DateString {
  switch (shortcut) {
    case 'today':
      return today;
    case 'tomorrow':
      return addDays(today, 1);
    case 'this_weekend': {
      // The coming Saturday; on a Saturday or Sunday the weekend is already here.
      const wd = isoWeekday(today);
      return wd >= 6 ? today : addDays(today, 6 - wd);
    }
    case 'next_week':
      // The first day of the next week, whatever day the week starts on.
      return addDays(startOfWeek(today, weekStart), 7);
  }
}

/** The next given ISO weekday strictly after `today` ("next friday" said on a Friday is a week away). */
export function nextWeekday(today: DateString, weekday: number): DateString {
  const diff = (weekday - isoWeekday(today) + 7) % 7;
  return addDays(today, diff === 0 ? 7 : diff);
}

/** The given ISO weekday on or after `today` ("friday" said on a Friday is today). */
export function weekdayOnOrAfter(today: DateString, weekday: number): DateString {
  return addDays(today, (weekday - isoWeekday(today) + 7) % 7);
}
