# 9. Implementation Plan and Handoff

Written for the implementing agent (Claude Sonnet in Claude Code) and whoever supervises it.

## 9.1 How to work

1. Build phases in order. Each phase ends with its Definition of Done (DoD); run every check and report
   the real result. Do not start the next phase with a failing DoD unless the user agrees.
2. Before using any library API, read its current documentation (doc 04 §4.11). If a named library is
   unmaintained or incompatible, stop and propose a replacement rather than working around it silently.
3. Keep `CLAUDE.md` → Commands up to date as scripts are added.
4. One PR-sized change at a time: schema → shared types → repository → UI → tests.
5. Anything the blueprint leaves open that affects users or data: ask. Small internal choices
   (file names inside a feature, helper signatures): decide and move on.
6. Never weaken a rule in `CLAUDE.md` to make a test pass.

**Global DoD (applies to every phase):** the phase's features work on **both Android and iOS**, checked
on the Android phone and in the iOS Simulator using the cloud setup in doc 04 §4.12 (Maestro flows green
on both, iOS screenshots reviewed), with any platform difference handled as that section specifies.
Items the simulator cannot prove are listed in the phase report as "not yet verified on a real iPhone"; typecheck, lint and all existing tests pass; new logic has
tests at the layer doc 08 §8.1 assigns; screens use tokens only, work in light and dark, have empty /
error / offline states where applicable and accessibility labels; no new secret in the repo; docs
updated if behaviour deviates from the blueprint (with the reason).

## 9.2 Phases (R1)

### Phase 0 — Foundations

Monorepo (pnpm, TS project references), Expo app with Expo Router skeleton and the five tabs as
placeholders, `packages/shared`, local Supabase (`supabase init`), ESLint (with import-boundary rules),
Prettier, test runners, GitHub Actions `ci`, env handling with `.env.example`, Sentry + PostHog wired
behind an env switch, EAS project and build profiles (including an iOS simulator profile); GitHub Actions macOS job that
builds or downloads the iOS simulator build, boots a simulator, runs a Maestro smoke flow and uploads
screenshots.
**DoD:** app boots on the Android phone and in the iOS Simulator on the macOS CI runner, showing five
empty tabs (screenshot artifact from the iOS job); `ci` green; a
deliberate thrown error appears in Sentry (dev project); commands documented.

### Phase 1 — Design system

Tokens, `ThemeProvider` (system/light/dark, persisted), fonts, all primitives from doc 02 §2.6,
`/_dev/gallery` route showing every primitive in every state.
**DoD:** gallery renders all primitives in both themes; swatch contrast test exists and passes (adjust
swatch values if needed and record the change in doc 02); component tests assert roles/labels; font
scale 200 % checked on the gallery.

### Phase 2 — Data layer and core tasks (local only)

Postgres migrations for all R1 tables with RLS and pgTAP isolation tests; shared Zod schemas and table
registry; Drizzle local schema + migrations; repositories for tasks, subtasks, tags, categories,
projects, sections, workspaces, reminders, comments, completions; `shared/domain` (recurrence, Today
rules, due labels); domain components (`TaskRow`, pickers); screens 9–17 except AI entry points; quick
add with the on-device parser; swipe actions, bulk mode, undo; drag-reorder spike and decision.
**DoD:** with no network and no account (dev bypass), a user can create, edit, complete, reopen,
duplicate, archive, delete and reorder tasks and subtasks, set recurrence and see correct next
occurrences; parser table tests pass; pgTAP green; repository tests cover every function; 5,000-task
seed scrolls smoothly (subjective check now, measured in Phase 10).

### Phase 3 — Auth, onboarding, sync

Screens 1–8; Supabase Auth (email, Apple, Google); session storage; per-user DB files;
`sync_push`/`sync_pull` SQL; `SyncEngine`; Realtime signal; `SyncIndicator`; Settings → Data; sign-out
and recovery paths.
**DoD:** all 15 scenarios in doc 08 §8.2 pass (fake server in CI, real local Supabase in the nightly
suite); two simulators signed into one account converge within seconds; airplane-mode flow 10 passes
in Maestro; auth error cases handled (wrong password, unverified email, expired session offline).
If the custom engine cannot pass the scenarios, stop and raise the PowerSync fallback (doc 04 §4.2).

### Phase 4 — Organisation

Browse tab, screens 18–22 and 24; workspaces switcher; project list/board views with drag across
sections; categories and tags management; search (FTS or fallback) and filter sheet; saved views;
smart lists.
**DoD:** project progress matches counts; board drag works with the accessibility alternative; a saved
view persists and syncs; search returns results from titles, notes and comments in under 100 ms on the
5,000-task seed (target).

### Phase 5 — Calendar and time blocking

Screen 23 in month/week/day; time blocks repository; drag to create/move/resize; unscheduled drawer;
recurring occurrence expansion; conflict detection; `getBusyIntervals`.
**DoD:** blocks created by drag persist and sync; conflicts are flagged; recurring tasks appear on
future dates without creating rows; DST-boundary week renders correctly (test).

### Phase 6 — Notifications

Local scheduler with diffing and the pending cap; notification categories and actions; push token
registration; `push_devices`; server push helper; jobs: safety net, push receipts; screens 39 and 43;
permission flows.
**DoD:** a reminder fires at the right time with the app killed (manual test on the Android phone and
on the borrowed real iPhone, see doc 04 §4.12 — simulators are not sufficient here); Complete action completes the task; changing
a due time reschedules; denied permission shows banners and nothing crashes; safety-net job unit test
proves no push goes to an already-synced device.

### Phase 7 — Habits and goals

Screens 31–36; streak and progress logic in `shared/domain`; habit reminders in the scheduler; goal ↔
task linking; progress snapshots job.
**DoD:** streak tests cover every schedule type, pauses and retroactive logging; two devices logging
the same day converge to one log; goal progress matches the rules in G-04.

### Phase 8 — Analytics and reports

Screen 37 computed on device; chart library decision and themed chart components (load the charting
guidance available to the agent before writing chart code); jobs: `user-hourly` rollup, weekly report
(templated summary for now); screen 38.
**DoD:** dashboard numbers equal SQL fixtures in tests; dashboard works offline; weekly report job is
idempotent; charts expose text summaries to screen readers.

### Phase 9 — AI

In this order, each usable before the next starts:

1. Gateway core: provider interface, two adapters, router, retry/fallback, usage logging, policy
   (enabled, rate limit, quota, budget), fake provider for tests.
2. `parse_task` + quick-add "Parse with AI" chip; voice input.
3. Proposal model: operations schema, server validation, `ai-proposals` apply/undo on device,
   screen 30.
4. `breakdown` (screen 27), `plan_day` (26), `schedule` (28), `prioritize` (Today ordering hint).
5. Chat: SSE endpoint, tools, context builder, conversations, memories; screens 25 and 44.
6. `insights` (29), `goal_recommendations`, AI weekly summary, suggestion detectors + Today card.
7. Eval suites.
   **DoD:** gateway tests prove retry, fallback, repair and limits; no code path lets the server write
   user task data on behalf of the model (grep + test); every AI screen has offline, quota and AI-off
   states; eval suites meet doc 07 §7.13 thresholds; injection suite green; flows 3–6 pass in Maestro
   against a scripted fake provider; real-provider smoke test passes in staging.

### Phase 10 — Settings, hardening, release

Screens 40–42, 45; export and account deletion; attachments upload queue (if not already complete);
tablet layouts (doc 03 §3.9); performance measurement and fixes; accessibility pass; release checklist
(doc 08 §8.6); store assets and submission builds.
**DoD:** every item in the release checklist ticked with evidence; all Maestro flows green on both
platforms; NF-01 and NF-02 measured and recorded; Play internal build smoke-tested on the Android phone;
TestFlight or internal-distribution build smoke-tested on the borrowed real iPhone, including
every item doc 04 §4.12 lists as "cannot be proven in the simulator".

## 9.3 Module Definition of Done (reference)

| Module             | Done when                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tasks              | T-01–T-17 work offline and online; undo paths work; recurring completion is guard-protected; all task screens have the states in doc 02 §2.8                                    |
| Quick add          | Opens in one tap from every primary screen, keyboard up, focus set; parser highlights and chips match the test table; context pre-fill correct per screen; continuous add works |
| Organisation       | O-01–O-08; deleting a project/section/tag/category follows the specified outcome for its tasks; board has a non-drag alternative                                                |
| Calendar           | C-01–C-06; no row is created for virtual recurring occurrences; conflict hatch + Resolve entry                                                                                  |
| Sync               | Doc 08 §8.2 scenarios; indicator states correct; quarantine and recovery UIs exist                                                                                              |
| Habits             | H-01–H-06; streak maths tested; reminders scheduled and cancelled with habit state                                                                                              |
| Goals              | G-01–G-06; progress rules tested; history chart loads and degrades offline                                                                                                      |
| Notifications      | N-01–N-06; defaults as specified; quiet hours respected locally and server-side; no duplicate delivery across local + push                                                      |
| Analytics          | A-01–A-03; numbers verified against fixtures; each chart has a takeaway sentence                                                                                                |
| AI                 | AI-01–AI-12, AI-14; all changes pass through proposals; destructive items unchecked by default; usage, quota and fallback observable in `ai_usage_events`                       |
| Settings & account | S-01–S-06; theme switch is instant and persisted; export and delete verified end to end                                                                                         |
| Design system      | Tokens only in screens (lint rule); both themes; contrast tests; gallery current                                                                                                |

## 9.4 Later releases

| Release | Items                                                                                                                                                                                                    | Notes for when the time comes                                      |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| R2      | Subscriptions (RevenueCat, server-verified entitlements → `profiles.plan`), calendar integrations, timeline view, time tracking and focus timer, spoken assistant replies, widgets, accent colour choice | Tables reserved in doc 05; `getBusyIntervals` is the calendar seam |
| R3      | Shared projects, web app, email-to-inbox, public API                                                                                                                                                     | Requires RLS redesign for membership and a sync scope change       |

## 9.5 Open questions for the product owner

Answering these before Phase 0 removes the remaining guesswork (current assumptions in `README.md`):

1. Who holds the Apple/Google developer accounts, and the final bundle identifier (see the name note below).
2. Which two LLM providers, and the monthly AI budget that sets the free-tier quotas.
3. Data residency: which Supabase region; any regulatory scope (GDPR and similar) to design consent for.
4. Free vs Pro split for R2 (which AI limits and features sit behind Pro).

Decided by the product owner (17 Nov 2026):

- Email verification **is required** before first use (doc 03, screen 3).
- The on-device database is **not encrypted** in R1 (doc 04 §4.7).
- **Product name is deferred.** Build with the working name "Cadence". To make the later rename a
  one-line change: define the display name, URL scheme and bundle identifier once in
  `packages/mobile/app.config.ts` (read from env), and reference the name in UI copy only through a
  single `APP_NAME` constant — never as a literal string in screens, prompts or notifications. Use a
  placeholder bundle identifier (`com.example.cadence`) for development builds. The final name and
  bundle identifier **must be set before the first store submission in Phase 10**, because a bundle
  identifier cannot be changed once an app is published.

## 9.6 Phase 2 report (1 to 2 Dec 2026)

Status: **code complete and tested; verified on one Android phone and the iOS Simulator, with gaps listed below.** Local evidence was produced on Windows (Node 24, local
Supabase on Docker, Jest and Vitest). On 1 Dec the app was run by hand on one Android phone (development build, USB).
On 2 Dec the Maestro task flow passed on the iOS Simulator (iPhone 16e, iOS 26.2) in CI, after fixes listed below.
On 3 Dec the same task flow passed on the phone (Samsung SM-G990E, Android 16) on a release-style EAS `preview` APK, with
Maestro 2.13.0 run from this PC. Gestures and drag have not been checked on any device.

| DoD item | Result |
| -------- | ------ |
| Migrations for all R1 tables with RLS, pgTAP isolation | 34 tables applied cleanly; `supabase test db`: 3 files, 224 assertions pass; breaking RLS on purpose fails 9 of them |
| Shared Zod schemas and table registry | 19 synced tables; registry = Zod row schemas = Drizzle schema (tests); `pnpm db:check-registry` matches the live DB and catches drift |
| Drizzle local schema and migrations | Generated, applied in tests and in the app gate; `expo export` bundles Android and iOS |
| Repositories for tasks, subtasks, tags, categories, projects, sections, workspaces, reminders, comments, completions | All implemented; 119 repository tests in 5 suites; 99 to 100 % line coverage per file (target 90 %) |
| `shared/domain` (recurrence, Today rules, due labels) | 381 Vitest tests, including DST, month-end, both recurrence modes, end conditions |
| Domain components and screens 9 to 17 (no AI entry points) | Built; component, screen, parser and query tests (632 Jest tests outside the repositories, light and dark themes). Exceptions listed in doc 03 section 3.11 |
| Quick add with the on-device parser | 177 table-driven phrases pass (target 150), 97 % line coverage |
| Swipe actions, bulk mode, undo | Built and tested with mocked gestures; the gestures themselves are **not verified on a device** |
| Drag-reorder spike and decision | **Not done on a device.** Provisional decision and the open questions are in doc 04 section 4.14; Move up / Move down ships meanwhile |
| Create, edit, complete, reopen, duplicate, archive, delete, reorder tasks and subtasks, set recurrence, correct next occurrences, with no network and no account | Covered by repository and screen tests against a real SQLite database; the dev bypass needs no account. Android phone by hand: create (quick add), complete, Undo, details. iOS Simulator (Maestro): quick add with date, priority and today chips, complete, Undo, details, add subtask, Browse to Inbox and Completed. Edit form, recurrence, duplicate, archive, delete and reorder are **not run on a device** |
| Parser table tests, pgTAP, repository tests | Pass (above) |
| 5,000-task seed scrolls smoothly (subjective) | Android release-style (`preview`) build, 5,000 tasks and 1,427 subtasks, All tasks, 12 up and 6 down flings by `adb input swipe`: 1,329 frames, 1 janky (0.08 %), frame time p50 10 ms, p95 14 ms, p99 16 ms; seeding took 6.6 s. (The earlier dev build gave p95 40 ms, 25.7 % janky, seeding 21 s.) Scrolling was not judged by a person, and only the All tasks list was measured. Measured in Node SQLite: every list query on 5,000 tasks takes 1 to 25 ms in Node SQLite, Upcoming 98 ms (it was 637 ms before the recurrence fast path). |
| Global DoD: Maestro flows green on both platforms, iOS screenshots reviewed | **Met for the task flow on both platforms.** iOS: smoke, task flow and design gallery (light, dark, large text) green in `ios-smoke.yml` on 2 Dec; screenshots reviewed. Android: task flow (`e2e/tasks.yaml`, 33 steps) green on the phone on 3 Dec; the smoke and gallery flows were not run on Android |
| Typecheck, lint, format, all tests | Clean; Jest 905 tests in 27 suites (mobile) and Vitest 381 tests in 10 files (shared) |
| No new secret in the repo | None added |
| Docs updated for deviations | Docs 01 (1.6), 02 (2.12), 03 (3.11), 04 (4.14), 05 (5.6), CLAUDE.md |

Found and fixed on devices: quick-add toolbar clipped (Android); the Today screen had no message when only finished
tasks remained; on iOS the quick-add sheet ran under the status bar because it was lifted by the keyboard twice (the
sheet lifts itself, so inputs in sheets are now plain TextInputs); times now read "5 PM" instead of "17:00"; the Today
date uses the sans title font (this overrides doc 02 section 2.3). Maestro on iOS: the multiline title input is not in
the accessibility tree (tests use the wrapper id `qa-title-box`); text matches must cover the whole accessibility label
(`Submit report.*`); the Undo snackbar lasts 5 s and the iOS driver needs 2 to 4 s per lookup, so tap Undo without a
slow assert first; iOS shows a one-time swipe-typing intro to dismiss.

Still not verified on any device: swipe and long-press feel, a sheet opened inside a sheet with the keyboard, the time
pickers, reduce motion, drag, 200 % font scale on the new screens, and the task screens on a real iPhone (only the
Simulator was used). On the iOS Simulator (3 Dec) the theme control now shows "System" in full at the largest text size. On task
details the keyboard covered the subtask field: `automaticallyAdjustKeyboardInsets` fixed the first focus, but after
an add the field moved down a row and was covered again, so the screen now scrolls it back into view after each add
(not yet confirmed on iOS: needs another `ios-smoke` run).

Known gaps carried to later phases: no sync (Phase 3), no time blocks or Plan section (5), no scheduler or reminder
delivery (6), no habits or goals rows (7), no AI entry points (9), attachments and Recently deleted screen (10),
Browse is a minimal link list (4).

### 9.7 Phase 3 report (4 to 8 Dec 2026)

**Status: built, and checked on one Android phone against a local Supabase. Phase 3's Definition of Done is not fully met**
(rule 9): iOS, Apple and Google sign-in, the Maestro flows and a second device have not been run. Phase 4 is
not started.

What was run, and where:

- **GitHub Actions (8 Dec 2026):** the `ci` workflow (including the new `database` job) passed after the push, and the
  `nightly` workflow (real-server sync and auth tests against local Supabase) passed when started by hand. The `ios-smoke`
  workflow was started too; its result is not recorded here.
- **Automated (this PC):** `pnpm run ci` passes (48 suites, 1,120 tests, lint and format clean); `pnpm db:test` 299
  assertions; `pnpm db:check-registry` matches (19 tables); `pnpm test:sync-real` 26 tests against local Supabase;
  `expo export` for Android and iOS and `expo-doctor` (20/20).
- **On a physical Android phone (8 Dec 2026)**, a development build from the `development` EAS profile, USB, local Supabase:
  sign-up, the confirmation link opening the app, onboarding (preferences saved, the notification permission prompt), quick add,
  sync to the server, offline creation with the backend stopped, automatic sync about 15 s after it came back, a cold start with
  the backend down (opens signed in with all data), sign-out, wrong password, signing back in (skips onboarding, data returns),
  and the sync indicator and Settings -> Data.

| Definition of Done item | State | Evidence |
| --- | --- | --- |
| `sync_push` / `sync_pull` SQL, RLS-safe | Done | `pnpm db:test`, `pnpm db:check-registry` |
| 15 doc 08 8.2 scenarios on the fake server (CI) | Done | `pnpm run ci`; scenario 15 in `signOut.test.ts` |
| Same scenarios on real local Supabase (nightly) | Done: passes locally and in the GitHub `nightly` workflow | `pnpm test:sync-real` (5 consecutive local runs after a test-timing fix); `nightly` run on Actions |
| Auth: email | Done, seen on the Android phone and against real Supabase | phone run above; `authFlows.real.test.ts` |
| Auth: Apple, Google | Built (browser OAuth on both platforms, as decided); **not run: no provider credentials** | doc 04 4.12 |
| Wrong password | Done, seen on the phone | "Email or password is incorrect." |
| Unverified email, expired session offline | Unit and real-server tests only; **not seen on a device** | `authScreens`, `AuthProvider`, `authFlows.real` |
| Session storage, per-user DB files | Done on Android: the session and data survived restarts, including offline | phone run above; iOS Keychain **not run** |
| Screens 1-8 | Seen on Android; three layout bugs found and fixed (work-hours row, intro card wrap, quick-add toolbar). **iOS not seen** | phone run above |
| Offline create, then sync on reconnect | Done on Android | task reached the server about 15 s after reconnect; indicator cleared |
| Realtime signal | Done against real Supabase; **not observed on a device** | `realtime.real.test.ts` |
| SyncIndicator, Settings -> Data | Seen on Android | cloud-off icon offline; "Everything is synced" |
| Sign-out | Seen on Android (nothing unsynced) | the "N changes haven't synced" warning is unit-tested only |
| Update-required (426), quarantine list, reset-local-data, reauth banner | Unit tests only; **not seen on a device** | `syncUi.test.tsx`, `AppDataGate.test.tsx` |
| Pull-to-refresh on task lists | Done in code and tests; not tried by hand | `useTaskRowHandlers` supplies `onRefresh` |
| Two simulators converge within seconds | **Not run** (one phone; the real suite covers two clients) | |
| Airplane-mode flow 10 in Maestro | **Not run**: flow written | `e2e/offline.yaml` (Android; the `setAirplaneMode` command name is unverified) |

Found on the device and fixed:

1. **PKCE was not secure on Hermes.** There is no WebCrypto, so supabase-js built the code verifier from `Math.random` and
   sent the challenge unhashed ("WebCrypto API is not supported" in the log). `services/webCrypto.ts` now supplies
   `getRandomValues` and `subtle.digest` from `expo-crypto`; the confirmation link then completed a `pkce` grant with no
   warning. Recorded in doc 04 4.16 and `CLAUDE.md`.
2. **ROUTE_NAMES_CHANGED toast (development builds)** after onboarding. The `(app)` layout declared its modal screens as
   `<Stack.Screen>` children, which ordered the routes differently from the router's own destination state, so a names-changed
   action was queued for a state the `router.replace` had already replaced. The modals are now set through `screenOptions`
   (`MODAL_ROUTES` in `app/(app)/_layout.tsx`). Checked on the phone; no automated test reproduces it.
3. **Layout:** the work-hours row showed stray Clear buttons (`TimeField` now has `clearable`, off for work hours); intro and
   habit card text did not wrap; the quick-add toolbar icons slid under "Add task" (they now wrap).
4. `realtime.real.test.ts` failed once in about eight runs because a channel can re-join just after it first joins (each join
   pulls once, by design); it now waits for the counts to settle first.

Still open (not fixed): the header title wraps to two lines while the sync icon is showing.

Interpretations the blueprint did not settle (also in doc 04 4.15 and 4.16): the 426 screen blocks but can be dismissed with
"Continue with my tasks"; onboarding areas beyond the third become projects; the first-sync screen has a Continue button after
12 s; a new user who is offline at the onboarding check can skip onboarding; a deep link opened while signed out is dropped;
secure storage uses chunked `expo-secure-store` instead of the AES+MMKV pattern; the storage-used line in Settings -> Data is
not wired. **These need the product owner's confirmation.**

Other unverified or inert: the Maestro `-e`
variables and `setAirplaneMode` should be checked against the current Maestro docs on first run; `ios-smoke.yml` does not yet
pass `E2E_EMAIL` / `E2E_PASSWORD` and has no Supabase, so its flows stop at Welcome there. The Android "Open mail app" button
opens a mail compose screen (`mailto:`). Terms and Privacy links do nothing until their URLs are set. A disabled OAuth provider
shows a Supabase error page and the app treats it as a cancel.

To close Phase 3: run the app on an iOS Simulator and a second device, run the Maestro flows (smoke, tasks, gallery, offline)
with a test account, add Apple and Google credentials, and try the not-yet-seen items above.

### 9.8 Phase 4 report (8 Dec 2026, checked again and completed 26 Dec 2026)

**Status: built and checked on the Android phone. Not seen running on iOS.** Phase 5 is not started. "Phone" is the Galaxy S21 FE
with a development build.

| Definition of Done item | State | Evidence |
| --- | --- | --- |
| Project progress matches counts | Done | Phone: "0 of 4 done" for 4 open tasks, 1 of 4 after a drop into the done section, 0 of 4 after Undo, "52 of 349 done" on a seeded project. Tests: `projectScreens.test.tsx`, `browseAndForm.test.tsx`, `boardAndViews.test.ts` |
| Board drag works | Done on Android; **iOS not seen** | Phone: a card moved within a column and into another (with sideways auto-scroll); downward auto-scroll in a 116-card column; a drop into a done section completed the task and Undo reversed both (also in the local Supabase). Tests: `boardDrag.test.ts`, `useBoardDrag.test.tsx`, `boardAndViews.test.ts` |
| List drag across sections | Done on Android; **iOS not seen** | Phone: a row moved into another section by its handle, and the new order was in the local Supabase; reordering within a section; auto-scroll in a long list. Tests: `listDrag.test.ts`, `ProjectTaskList.test.tsx` |
| Accessibility alternative to drag | Done (tests); **not tried with TalkBack or VoiceOver** | `projectScreens.test.tsx`: Move up / down / to section as menu items and screen-reader actions |
| Saved view persists and syncs | Done | Phone: a view with a filter and Group by was saved and its row was in the local Supabase. Tests: `savedViews.test.ts`, `savedViews.real.test.ts`, `searchScreens.test.tsx` |
| Search under 100 ms on 5,000 tasks | Done | Phone, 5,000 tasks and 1,502 subtasks: 16 to 48 ms over 16 searches. This is the query only, not the typing delay or drawing. `search.test.ts` asserts it in Node |
| Search covers titles, notes, comments | Done (tests) | `search.test.ts`, `searchScreens.test.tsx` |
| Workspaces, smart lists, categories and tags, filter sheet | Done | Phone: filter sheet scrolls and applies, Overdue list, Projects, Categories. Tests: `browseAndForm.test.tsx`, `OrganizeScreen.test.tsx`, `searchScreens.test.tsx`, `filter.test.ts` |
| Light and dark | Done | both seen on the phone (Browse, project list and board, Search, filter sheet); screen tests run under `SCHEMES` |
| 200 % text | Done, one small fault | Phone: Browse, project list and board, filter sheet, Categories, Projects: nothing overlaps. A title that wraps to two lines loses about 3 px of its last line (shared `ScreenHeader`) |
| Empty, error and offline states | Done (tests); missing project seen on the phone | screen tests |
| Typecheck, lint, format, tests | Done | shared 401 tests; mobile 59 suites, 1,296 tests |
| Both bundles build | Done | `expo export` for Android and iOS, 11 MB each |
| Database | Done | pgTAP 299 of 299 on a schema-only copy; registry matches (19 tables); `pnpm test:sync-real` 29 of 29. No migration was added |

Faults found on the phone and fixed on 26 Dec (tests had not caught them): a board drop did nothing; dragging stalled on a
350-card board; the row being dragged showed its swipe colours; quick add opened without the keyboard; tall sheets could
not scroll; a bulk selection survived leaving its screen; Search and saved views could start a selection but had no bar to act on
it. Causes are in doc 04 4.17.

Decisions to confirm with the product owner: search is `LIKE`, not FTS5 (doc 04 4.17); a card dropped in the "done" section is
completed and one moved out is reopened (doc 03 3.13); the workspace switcher is a chip row plus a manage sheet; the four smart
lists cannot be edited permanently; Project details has no Calendar segment and Browse no AI entry yet (Phase 9).

Still open: everything on iOS; TalkBack and VoiceOver; the Maestro flow `e2e/organize.yaml` (written, never run); the clipped
two-line title at 200 %. Known quirk, cause not found: if a long press is the last touch before a link opens another screen, the
first tap after coming back is lost (not reproduced when the other screen is opened by tapping). `npx expo-doctor` reports 8 packages with newer patch versions; they were not upgraded.
