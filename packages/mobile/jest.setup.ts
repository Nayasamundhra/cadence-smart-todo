import 'react-native-gesture-handler/jestSetup';

// FlashList measures its container natively; this is the library's own Jest support.
import '@shopify/flash-list/jestSetup';

/**
 * Unit tests must not load the real monitoring/analytics SDKs: they ship ESM + native modules that
 * Jest cannot run, and tests should never send events. Both are mocked at the package boundary.
 * The wrappers in src/services are still exercised (they are the code under test).
 */
jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  wrap: <T>(component: T): T => component,
  captureException: jest.fn(),
}));

jest.mock('posthog-react-native', () => ({
  PostHogProvider: ({ children }: { children: unknown }) => children,
}));

/**
 * Native modules added in Phase 1. Each is mocked at the package boundary with the library's own
 * test support where it ships one, so components still run for real.
 */
// Reanimated's own `/mock` needs the native worklets runtime and fails to load under Jest here ("loadUnpackersWithCode"
// of undefined), so the few members the app uses are written out: shared values are plain boxes, animated styles are
// evaluated once, and `Animated.View` is a View.
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual('react') as { useRef: <V>(initial: V) => { current: V } };
  const { View } = jest.requireActual('react-native') as { View: unknown };
  const useSharedValue = <T>(initial: T) =>
    React.useRef({
      value: initial,
      get() {
        return this.value;
      },
      set(next: T) {
        this.value = next;
      },
    }).current;
  const Animated = { View, createAnimatedComponent: <C>(component: C) => component };
  return {
    __esModule: true,
    default: Animated,
    ...Animated,
    useSharedValue,
    isSharedValue: (v: unknown) =>
      typeof v === 'object' && v !== null && 'value' in v && 'get' in v,
    useAnimatedStyle: (fn: () => object) => fn(),
    withTiming: (v: unknown) => v,
    withSpring: (v: unknown) => v,
    runOnJS: (fn: unknown) => fn,
  };
});
// The library's mock has a `default` export but no __esModule flag, so `import BottomSheet from` needs it.
jest.mock('@gorhom/bottom-sheet', () => ({
  __esModule: true,
  ...jest.requireActual('@gorhom/bottom-sheet/mock'),
}));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
}));

// react-native-mmkv pulls in Nitro modules (ESM + native). Tests use a plain in-memory store with the
// same method names; src/services/storage.ts is still the code under test.
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => {
    const map = new Map<string, string | boolean | number>();
    return {
      getString: (key: string) => {
        const value = map.get(key);
        return typeof value === 'string' ? value : undefined;
      },
      getBoolean: (key: string) => {
        const value = map.get(key);
        return typeof value === 'boolean' ? value : undefined;
      },
      set: (key: string, value: string | boolean | number) => void map.set(key, value),
      remove: (key: string) => map.delete(key),
    };
  },
}));

// expo-sqlite is native and cannot load in Jest. The app opens its database in exactly one place; tests get
// an in-memory SQLite (Node's node:sqlite behind the same client surface) and the real migrations still run.
jest.mock('@/data/db/open', () => ({
  userDatabaseName: (userId: string) => `cadence-${userId}.db`,
  openAppDb: () => jest.requireActual('@/test/memoryDb').openUnmigratedDb().db,
  closeUserDb: jest.fn(),
  deleteUserDb: jest.fn(),
}));

// expo-crypto is native; tests use Node's crypto for real v4 UUIDs.
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));

// ReanimatedSwipeable needs the native worklets runtime. Tests use a plain View that keeps every prop (so
// tests can call onSwipeableOpen / renderRightActions directly); the gesture itself is checked on a device.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: function Swipeable({
      children,
      ref,
      ...props
    }: {
      children?: unknown;
      ref?: unknown;
    }) {
      React.useImperativeHandle(ref, () => ({
        close: () => undefined,
        openLeft: () => undefined,
        openRight: () => undefined,
        reset: () => undefined,
      }));
      return React.createElement(View, props, children);
    },
    SwipeDirection: { LEFT: 'left', RIGHT: 'right' },
  };
});

// The native date/time pickers cannot render in Jest. The iOS component becomes a plain view that keeps its
// props; the Android dialog opens through a mock that tests can inspect.
jest.mock('@react-native-community/datetimepicker', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: (props: object) => React.createElement(View, props),
    DateTimePickerAndroid: { open: jest.fn(), dismiss: jest.fn() },
  };
});
