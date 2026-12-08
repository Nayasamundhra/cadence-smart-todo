import { Platform } from 'react-native';
import {
  AndroidImportance,
  requestPermissionsAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';

export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

/** The Android channel notifications are posted to. Created here because Android 13+ shows no prompt without one. */
export const DEFAULT_CHANNEL_ID = 'default';

/**
 * Asks the OS for notification permission (doc 03 screen 8). Platform-specific work lives here, behind one
 * interface (CLAUDE.md rule 8). Never throws: a failure counts as denied, and the app works without notifications.
 */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  try {
    if (Platform.OS === 'android') {
      await setNotificationChannelAsync(DEFAULT_CHANNEL_ID, {
        name: 'Reminders',
        importance: AndroidImportance.DEFAULT,
      });
    }
    const result = await requestPermissionsAsync();
    if (result.granted) return 'granted';
    return result.canAskAgain === false || result.status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'denied';
  }
}
