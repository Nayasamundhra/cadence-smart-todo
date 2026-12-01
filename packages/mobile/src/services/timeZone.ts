import { getCalendars } from 'expo-localization';

/** The device's IANA time zone, used as the profile zone until the profile row says otherwise (S-02). */
export function deviceTimeZone(): string {
  try {
    return getCalendars()[0]?.timeZone ?? 'UTC';
  } catch {
    return 'UTC';
  }
}
