import type { AuthApi } from './authApi';

/** What the sign-out flow needs from the sync engine. */
export interface SignOutEngine {
  flush(): Promise<{ pending: number; quarantined: number }>;
  stop(): void;
}

export interface SignOutDeps {
  engine: SignOutEngine;
  api: Pick<AuthApi, 'signOut'>;
  /** Close this user's database file; the file stays on the device. */
  closeDb(userId: string): void;
  /** Close and delete this user's database file. */
  deleteDb(userId: string): void;
  /** Forget this device's per-user flags (onboarding answer). */
  forget(userId: string): void;
  /** Lets the UI leave the signed-in screens before their database is closed. */
  settle?: () => Promise<void>;
}

export interface SignOutCheck {
  /** Changes that could not be sent. Zero means signing out loses nothing. */
  unsynced: number;
}

/**
 * Step one of signing out (doc 04 4.5, doc 08 scenario 15): try to send everything. If something is left, the
 * screen warns "N changes haven't synced" with Cancel / Sign out anyway.
 */
export async function checkBeforeSignOut(engine: SignOutEngine): Promise<SignOutCheck> {
  try {
    const { pending, quarantined } = await engine.flush();
    return { unsynced: pending + quarantined };
  } catch {
    // The flush itself failed: assume nothing was sent.
    return { unsynced: Number.MAX_SAFE_INTEGER };
  }
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Step two. `wipe` is "Sign out anyway" (or "remove data from this device"): the user's database file is
 * deleted, so unsynced changes are lost. Otherwise the file is only closed. Another account's file is never
 * touched: each user has their own (`cadence-<userId>.db`).
 *
 * The session is removed first and locally, so signing out never depends on the network.
 */
export async function signOutUser(
  deps: SignOutDeps,
  userId: string,
  options: { wipe: boolean },
): Promise<void> {
  deps.engine.stop();
  await deps.api.signOut();
  await (deps.settle ?? nextTask)();
  if (options.wipe) {
    deps.deleteDb(userId);
    deps.forget(userId);
  } else {
    deps.closeDb(userId);
  }
}
