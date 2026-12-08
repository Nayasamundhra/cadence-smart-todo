import { useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { closeUserDb, deleteUserDb } from '@/data/db/open';
import { useSyncEngine } from '@/data/SyncContext';
import { forgetOnboarding } from '@/features/onboarding/onboardingStatus';
import { storage } from '@/services/storage';
import { useAuth, useSignedInUser } from './AuthProvider';
import { checkBeforeSignOut, signOutUser } from './signOut';

/**
 * The sign-out flow (doc 04 4.5, doc 08 scenario 15): try to send what is waiting; if something could not be
 * sent, warn "N changes haven't synced" with Cancel / Sign out anyway (which deletes this account's data on
 * the phone). Returns the function for the button and the dialog to render.
 */
export function useSignOut() {
  const { userId } = useSignedInUser();
  const { signOut } = useAuth();
  const engine = useSyncEngine();
  const [unsynced, setUnsynced] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const deps = {
    engine,
    api: { signOut },
    closeDb: closeUserDb,
    deleteDb: deleteUserDb,
    forget: (id: string) => forgetOnboarding(id, storage),
  };

  async function start() {
    if (busy) return;
    setBusy(true);
    const check = await checkBeforeSignOut(engine);
    if (check.unsynced === 0) {
      await signOutUser(deps, userId, { wipe: false });
      return; // the screen is replaced by Welcome
    }
    setBusy(false);
    setUnsynced(check.unsynced);
  }

  async function signOutAnyway() {
    setUnsynced(null);
    setBusy(true);
    await signOutUser(deps, userId, { wipe: true });
  }

  const count = unsynced ?? 0;
  const dialog = (
    <Dialog
      visible={unsynced !== null}
      title={count === 1 ? "1 change hasn't synced" : `${count} changes haven't synced`}
      message="If you sign out now they are lost, and this phone's copy of your data is removed. Cancel to stay signed in and let them sync."
      confirmLabel="Sign out anyway"
      cancelLabel="Cancel"
      onCancel={() => setUnsynced(null)}
      onConfirm={() => void signOutAnyway()}
    />
  );
  return { start, busy, dialog };
}
