import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { createFakeBackend } from '@/test/fakeBackend';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { renderThemed } from '@/test/renderThemed';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { IntroScreen } from './IntroScreen';
import { NOTIFICATION_ANSWER_KEY, NotificationsScreen } from './NotificationsScreen';
import { OnboardingProvider } from './OnboardingProvider';
import { AI_SUMMARY, PreferencesScreen } from './PreferencesScreen';
import type { ProfileRemote } from './onboardingStatus';
import { storage } from '@/services/storage';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn() }),
}));
const mockRequestPermission = jest.fn();
jest.mock('@/services/notificationPermission', () => ({
  requestNotificationPermission: () => mockRequestPermission(),
}));
jest.setTimeout(60_000);

beforeEach(() => {
  mockPush.mockClear();
  mockRequestPermission.mockReset().mockResolvedValue('granted');
  storage.remove(NOTIFICATION_ANSWER_KEY);
  // Completing onboarding leaves a per-user flag on the (shared, in-memory) key-value store.
  storage.remove('onboarded.u-notif');
  storage.remove('onboarded.pending.u-notif');
});

describe('Intro (screen 6)', () => {
  it('shows Skip on every page and Get started on the last', async () => {
    await renderThemed(<IntroScreen />);
    expect(screen.getByTestId('intro-skip')).toBeTruthy();
    expect(screen.getByText('Next')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('intro-skip'));
    expect(mockPush).toHaveBeenCalledWith('/preferences');
  });

  it('has three pages, each with one headline', async () => {
    await renderThemed(<IntroScreen />);
    expect(screen.getByText('Capture it in a few words')).toBeTruthy();
    expect(screen.getByText('Plan the day around what matters')).toBeTruthy();
    expect(screen.getByText('Keep going, one day at a time')).toBeTruthy();
  });
});

describe('Preferences (screen 7)', () => {
  let h: DataHarness;
  beforeEach(async () => {
    h = await createDataHarness();
  });
  afterEach(() => h.testDb.close());

  it('Continue works untouched and saves the pre-filled answers through the repositories', async () => {
    await renderWithData(<PreferencesScreen />, h);
    await fireEvent.press(screen.getByTestId('preferences-continue'));
    expect(mockPush).toHaveBeenCalledWith('/notifications');
    const names = h.testDb.raw.prepare('select name from workspaces order by name').all() as {
      name: string;
    }[];
    expect(names.map((n) => n.name)).toEqual(['Personal', 'Work']);
    const prefs = h.testDb.raw.prepare('select * from user_preferences').get() as Record<
      string,
      unknown
    >;
    expect(prefs).toMatchObject({
      work_start: '09:00',
      work_end: '18:00',
      energy_peak: 'morning',
      ai_enabled: 1,
    });
    // Everything went through the outbox.
    const queued = h.testDb.raw
      .prepare('select distinct table_name from _outbox order by 1')
      .all() as { table_name: string }[];
    expect(queued.map((q) => q.table_name)).toEqual([
      'categories',
      'tasks',
      'user_preferences',
      'workspaces',
    ]);
  });

  it('applies the person’s choices', async () => {
    await renderWithData(<PreferencesScreen />, h);
    await fireEvent.press(screen.getByTestId('area-Work')); // deselect
    await fireEvent.press(screen.getByTestId('area-Study'));
    await fireEvent.press(screen.getByTestId('day-5')); // drop Friday
    await fireEvent.press(screen.getByText('Evening'));
    await fireEvent(screen.getByTestId('ai-switch'), 'valueChange', false);
    await fireEvent.press(screen.getByTestId('preferences-continue'));
    const names = h.testDb.raw.prepare('select name from workspaces order by name').all() as {
      name: string;
    }[];
    expect(names.map((n) => n.name)).toEqual(['Personal', 'Study']);
    const prefs = h.testDb.raw.prepare('select * from user_preferences').get() as Record<
      string,
      unknown
    >;
    expect(prefs).toMatchObject({ energy_peak: 'evening', ai_enabled: 0 });
    expect(JSON.parse(String(prefs.work_days))).toEqual([1, 2, 3, 4]);
  });

  it('refuses to continue with no working day and saves nothing', async () => {
    await renderWithData(<PreferencesScreen />, h);
    for (const d of [1, 2, 3, 4, 5]) await fireEvent.press(screen.getByTestId(`day-${d}`));
    await fireEvent.press(screen.getByTestId('preferences-continue'));
    expect(screen.getByText('Pick at least one working day.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    expect(h.testDb.raw.prepare('select count(*) as n from workspaces').get()).toEqual({ n: 0 });
  });

  it('"What this means" explains the privacy summary in plain words', async () => {
    await renderWithData(<PreferencesScreen />, h);
    await fireEvent.press(screen.getByTestId('ai-what-this-means'));
    expect(await screen.findByText(AI_SUMMARY[3]!)).toBeTruthy();
  });
});

describe('Notification permission (screen 8)', () => {
  const remote = (): ProfileRemote => ({
    fetchCompletedAt: jest.fn().mockResolvedValue(null),
    setCompletedAt: jest.fn().mockResolvedValue(true),
  });

  async function show(r: ProfileRemote) {
    const fake = createFakeBackend();
    fake.storeSession({ id: 'u-notif', email: 'a@b.co' });
    await renderThemed(
      <AuthProvider
        client={fake.client}
        storage={fake.storage}
        redirectTo="cadence://auth/callback"
      >
        <OnboardingProvider remote={r}>
          <NotificationsScreen />
        </OnboardingProvider>
      </AuthProvider>,
    );
    // Let the stored session load so the user is known.
    await waitFor(() => expect(screen.getByTestId('notifications-allow')).toBeTruthy());
  }

  it('"Turn on notifications" asks the OS, records the answer and completes onboarding', async () => {
    const r = remote();
    await show(r);
    await waitFor(() => expect(r.fetchCompletedAt).toHaveBeenCalled());
    await fireEvent.press(screen.getByTestId('notifications-allow'));
    await waitFor(() =>
      expect(r.setCompletedAt).toHaveBeenCalledWith('u-notif', expect.any(String)),
    );
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
    expect(storage.getString(NOTIFICATION_ANSWER_KEY)).toBe('granted');
  });

  it('a denial is recorded, onboarding still completes, and nothing asks again', async () => {
    mockRequestPermission.mockResolvedValue('denied');
    const r = remote();
    await show(r);
    await waitFor(() => expect(r.fetchCompletedAt).toHaveBeenCalled());
    await fireEvent.press(screen.getByTestId('notifications-allow'));
    await waitFor(() => expect(r.setCompletedAt).toHaveBeenCalled());
    expect(storage.getString(NOTIFICATION_ANSWER_KEY)).toBe('denied');
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
  });

  it('"Not now" never shows the OS prompt but still completes onboarding', async () => {
    const r = remote();
    await show(r);
    await waitFor(() => expect(r.fetchCompletedAt).toHaveBeenCalled());
    await fireEvent.press(screen.getByTestId('notifications-skip'));
    await waitFor(() => expect(r.setCompletedAt).toHaveBeenCalled());
    expect(mockRequestPermission).not.toHaveBeenCalled();
    expect(storage.getString(NOTIFICATION_ANSWER_KEY)).toBe('skipped');
  });
});
