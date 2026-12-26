# Cadence — AI-powered productivity app

"Cadence" is a working name (not trademark-checked). This repo is built from the blueprint in `docs/`.
The blueprint is the source of truth: do not make product or architecture decisions that contradict it.
If the blueprint is silent or self-contradictory on something that matters, stop and ask the user.

## Read before writing code

| When you are working on                      | Read                                                            |
| -------------------------------------------- | --------------------------------------------------------------- |
| Anything (first session)                     | `docs/README.md`, `docs/09-implementation-plan.md`              |
| A screen or component                        | `docs/02-design-system.md`, `docs/03-navigation-and-screens.md` |
| Local DB, sync, notifications, folder layout | `docs/04-architecture.md`                                       |
| Migrations, RLS, queries                     | `docs/05-database.md`                                           |
| Edge Functions, RPCs, error codes            | `docs/06-api.md`                                                |
| Any AI feature                               | `docs/07-ai-system.md`                                          |
| Tests, CI, env vars, failure handling        | `docs/08-quality.md`                                            |

## Non-negotiable rules

1. **One write path.** UI never writes to Supabase tables directly. Every change to synced data goes
   through a repository in `packages/mobile/src/data/repositories`, which writes local SQLite and the
   outbox in one transaction.
2. **AI never writes.** AI tools are read-only or produce a _proposal_. Only an explicit user approval
   applies a proposal, and it is applied through the same repositories as a manual edit.
3. **No secrets in the app.** The mobile bundle contains only the Supabase URL, the anon key, and public
   DSNs. LLM keys, the service-role key and push credentials exist only in Edge Function secrets.
4. **Every table has RLS** and a pgTAP test proving user A cannot read or write user B's rows.
5. **Tokens only.** No hex colours, font sizes, spacing numbers or durations in screen code — use
   `theme` from `src/design`.
6. **Validate at every boundary** with the Zod schemas in `packages/shared`. LLM output is untrusted input.
7. **Verify library APIs against current docs.** The blueprint names libraries and describes behaviour;
   it was written without checking each library's current API. `docs/04-architecture.md` §4.11 lists what
   to confirm. Never invent a function name — look it up.
8. **Android and iOS are equal targets.** Every feature must work on both. Platform-specific code goes
   only in `src/services` or `*.ios.ts` / `*.android.ts` files behind a shared interface — never
   `Platform.OS` branches in screens. See `docs/04-architecture.md` §4.12.
9. Work one phase at a time in the order of `docs/09-implementation-plan.md`. A phase is done only when
   its Definition of Done passes; report failures plainly instead of moving on.

## Commands

Run from the repo root unless stated. Package manager is pnpm (version pinned in `packageManager`).

| Task                            | Command                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Install                         | `pnpm install`                                                                                         |
| Typecheck all packages          | `pnpm typecheck`                                                                                       |
| Lint / auto-fix                 | `pnpm lint` / `pnpm lint:fix`                                                                          |
| Format check / write            | `pnpm format:check` / `pnpm format`                                                                    |
| Unit + component tests          | `pnpm test` (shared: Vitest, mobile: Jest via jest-expo)                                               |
| Everything CI runs, in one go   | `pnpm run ci`                                                                                          |
| Start the app (dev server)      | `pnpm mobile` (then open on the Android phone or an emulator)                                          |
| Check Expo/SDK consistency      | `cd packages/mobile && npx expo-doctor`                                                                |
| Bundle for both platforms       | `cd packages/mobile && npx expo export --platform android --platform ios --output-dir dist`            |
| Local Supabase up / down        | `pnpm db:start` / `pnpm db:stop` (needs Docker Desktop; first start downloads several GB of images)    |
| Reset local DB (apply migrations) | `pnpm db:reset`                                                                                      |
| Serve Edge Functions            | `pnpm functions:serve`                                                                                 |
| pgTAP tests (RLS, constraints)  | `pnpm db:test` (needs `pnpm db:start`)                                                                 |
| Registry vs live DB columns     | `pnpm db:check-registry` (needs `pnpm db:start`; also checks the `sync_push` whitelist)                |
| Sync scenarios, real Supabase   | `pnpm test:sync-real` (needs `pnpm db:start`; Vitest in Node; the nightly workflow runs it)            |
| Regenerate on-device migrations | `cd packages/mobile && pnpm db:local:generate` after editing `src/data/db/schema.ts` (also formats)   |
| 5,000-task dev seed             | Open `<scheme>://_dev/seed` in a development build (not in production)                                 |
| E2E smoke flow (Maestro)        | `packages/mobile/e2e/smoke.yaml`; run in CI by `.github/workflows/ios-smoke.yml` (iOS Simulator)       |
| Design gallery flow (Maestro)   | `packages/mobile/e2e/gallery.yaml` (light + dark screenshots); also run by `ios-smoke.yml`              |
| Design gallery (dev builds)     | Open the deep link `<scheme>://_dev/gallery`; the theme control at the top switches System/Light/Dark |

Notes that save time:

- Add Expo-managed libraries with `npx expo install <pkg>` from `packages/mobile` (it picks the version
  pinned for the installed SDK). Use `-- --save-dev` for dev dependencies. `pnpm exec expo install`
  does not forward that flag.
- pnpm blocks dependency install scripts unless reviewed. Decisions live in `allowBuilds` in
  `pnpm-workspace.yaml`. Do not use `dangerouslyAllowAllBuilds`. Add an entry only after checking what
  the script does.
- pnpm enforces a minimum release age on new package versions. Do not exempt packages to get around it;
  pin an older stable version instead.
- Testing Library (v14): `render` is async, so `await render(...)`.
- App identity (name, scheme, bundle id) comes from env via `packages/mobile/app.config.ts`.
  Never write the product name as a literal in UI copy; use `APP_NAME` from `src/lib/appInfo.ts`.
- Docs and this file are excluded from Prettier on purpose.
- `expo start` rewrites `packages/mobile/tsconfig.json` (reformats it and drops the `.expo/types` and
  `expo-env.d.ts` includes). Run `git status` before committing and revert it with
  `git checkout packages/mobile/tsconfig.json`.
- Android phone over USB: run `adb reverse tcp:8081 tcp:8081` so the development build reaches Metro.
  The mapping is lost when the phone restarts or USB reconnects. Open the app with
  `adb shell am start -a android.intent.action.VIEW -d "exp+cadence://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081"`.
- iOS: `.github/workflows/ios-smoke.yml` is started by hand (Actions, Run workflow) or nightly; a push
  does not trigger it. Maestro taps tabs by `id` (`tab-<name>`), not by text.
  Maestro on iOS: text must match the whole accessibility label (a task row is a sentence, so use `Title.*`); the
  multiline quick-add title is not in the accessibility tree (use `qa-title-box`); a snackbar lasts 5 s and each
  lookup takes 2 to 4 s, so tap Undo without asserting first; dismiss the one-time swipe-typing "Continue" intro.
- Maestro on the Android phone (USB): needs JDK 17 and the Maestro CLI (`maestro-install\maestro\bin` on Windows) on PATH,
  the phone unlocked with Do Not Disturb on (a call overlay broke a run), and a release-style APK from the `preview`
  profile (`eas build --platform android --profile preview`; a dev build opens the dev launcher instead of the app).
  Run `maestro --device <serial> test tasks.yaml` after replacing `__APP_ID__` with the bundle id. The seed screen
  also exists in that build: with the app running, `adb shell am start -a android.intent.action.VIEW -d cadence://_dev/seed`.
- Design system (Phase 1): tokens, `ThemeProvider` and `useTheme()` live in `src/design`; primitives in
  `src/components/ui`. Import icons through `src/design/icons/lucide.ts` (add the icon there), never from
  the `lucide-react-native` barrel: Metro does not tree-shake and the barrel adds about 2.5 MB. Jest maps
  only the per-icon paths, so a barrel import fails loudly in tests.
- Lint enforces rule 5 beyond hex colours: raw `fontSize`, `gap`, `padding*`, `margin*`, `border*Radius`
  and `duration` numbers are errors in `app/`, `features/` and `components/` (not `components/ui`).
- Phase 1 added native modules (reanimated, worklets, gesture-handler, svg, MMKV, menu, slider, haptics),
  and `userInterfaceStyle` became `automatic`. A development build made before that does not contain
  these modules, so expect it to fail at start-up until rebuilt (not yet confirmed on the phone). Rebuild
  from the `development` profile in `packages/mobile/eas.json` (Android) and `ios-simulator` (iOS).
  `src/services/storage.ts` falls back to memory if only MMKV is missing.
- `Sheet` is a plain `@gorhom/bottom-sheet` `BottomSheet` inside a `Modal` (the library's `BottomSheetModal`
  never rendered on the Android phone; see doc 02 section 2.11). Do not reintroduce `BottomSheetModal`
  without testing it on a device. Text inputs inside sheets are plain `TextInput`s (through `Input`): `Sheet` lifts itself by the keyboard height, and the library `BottomSheetTextInput` lifted it a second time on iOS.
- Jest mocks live in `packages/mobile/jest.setup.ts` (reanimated, gesture-handler, bottom-sheet, haptics,
  MMKV). The first `renderRouter` in `__tests__/navigation.test.tsx` imports the whole route tree, hence its
  60 s timeout. Use `renderThemed(ui, scheme)` from `src/test/renderThemed.tsx` for themed components.
- Windows: a Python script that rewrites a file writes CRLF and reads UTF-8 as cp1252. Use the editor
  tools, or pass `newline=''` and `encoding='utf-8'`. Also: when a script or heredoc writes regular
  expressions or doubled backslashes into a file, check the file afterwards. A `\b` can become a backspace
  character and `\\d` can lose a backslash. Prefer the Edit and Write tools for such text. Windows file names
  are case-insensitive, so two files that differ only by case (`timeField.ts` and `TimeField.tsx`) collide.
- Phase 2 data layer: screens read through the hooks in `src/data/queries/hooks.ts` (`useLive`, which re-runs
  on the repositories' `onCommitted` hook) and write only through `useRepos()` (rule 1). Row ids and mutation
  ids come from `RepoContext.newId`. Every repository function returns `{ value, undo }`.
- Phase 2 tests: `src/test/repoEnv.ts` (`createEnv`: in-memory SQLite with the real migrations, movable clock,
  counter ids, outbox view) for repositories; `src/test/renderWithData.tsx` (`createDataHarness`,
  `renderWithData`) for components and screens. Jest runs real SQL through `node:sqlite` (see doc 04 4.14),
  mocks `expo-sqlite` at `@/data/db/open`, and mocks `ReanimatedSwipeable`, `datetimepicker` and `expo-crypto`
  in `jest.setup.ts`. In Testing Library 14 `fireEvent` is async: always `await` it. Accessible rows group
  their children, so query the row's checkbox with `getByLabelText`, not `getByRole(..., { name })`.
- Quick add: the parser is `src/nlp/parser.ts` (177 phrases in `parser.test.ts`); how typed text, picker
  choices and screen context combine is `features/quick-add/quickAddState.ts`. Product decisions on dates are
  in doc 01 section 1.6; do not change them without asking.
- New native modules in Phase 2 (`expo-sqlite`, `expo-crypto`, `@react-native-community/datetimepicker`): rebuild
  the development build before running on a device.
- Phase 3 sync: engine in `src/data/sync/` (doc 04 4.15). Tests: `src/test/fakeServer.ts` (in-process server that follows the
  `sync_push`/`sync_pull` contract, with switches for offline, lost responses, expired session, poisoned mutations) and
  `src/test/syncHarness.ts` (`createWorld`: several devices, one clock). The 15 doc 08 8.2 scenarios are defined once in
  `src/data/sync/scenarios.ts` and run against the fake (Jest) and a real local Supabase (`*.real.test.ts`, Vitest, never
  Jest: Jest-Expo replaces `fetch`). A change to push/pull semantics goes in the SQL, the fake and the tests together.
- The SQL whitelist (`sync_whitelist()`) is generated from `packages/shared/src/sync/tables.ts`; adding a synced column means
  updating the registry, a migration that also replaces `sync_whitelist()`, and the Drizzle schema in one change.
- Phase 3 auth (doc 04 4.16): `features/auth` (provider, gate, screens, `createAuthApi`), `features/onboarding`. Features never import
  `@supabase/supabase-js` (lint): Supabase types go through `services/authClient.ts`, the client and storage live in `services`.
  Screen tests use `src/test/fakeBackend.ts`; `__tests__/navigation.test.tsx` mocks `@/services/supabase`, `secureStorage` and
  `appTransport`. `pnpm test:sync-real` also runs the auth flows against local Supabase and its Mailpit inbox.
- Phase 3 sync UI: `features/sync` (`SyncIndicator`, `SyncGuard`, `InitialSyncScreen`, `syncDisplay.ts`), `features/settings/DataSection`,
  triggers in `src/data/sync/triggers.ts` with the app's sources in `src/services/appSources.ts`. Task lists get pull-to-refresh from
  `useTaskRowHandlers` (`useOptionalSyncEngine`, so lists still render without sync in tests). `src/test/realtime.real.test.ts` runs in
  `pnpm test:sync-real`; counts there must settle before a baseline (a channel can re-join once).
- `src/services/webCrypto.ts` fills in WebCrypto for supabase-js PKCE on Hermes (doc 04 4.16). Do not remove it; the symptom of it missing is the console warning "WebCrypto API is not supported".
- Maestro flows now start at Welcome and sign in with `-e E2E_EMAIL=... -e E2E_PASSWORD=...` (a test account that finished onboarding,
  against a build with Supabase set). `e2e/offline.yaml` is the Android airplane-mode flow.
- A build needs `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (otherwise it shows a "not connected" screen). For a phone on
  USB against the local stack: `adb reverse tcp:54321 tcp:54321` and use `http://127.0.0.1:54321`. Email links from the local stack open in
  Mailpit (`http://127.0.0.1:54324`). `expo-secure-store`, `expo-web-browser` and `expo-notifications` are new native modules: rebuild the
  development build.
- Supabase changes in `supabase/config.toml` need `pnpm db:stop && pnpm db:start` (data is kept).
- Onboarding writes through repositories; `seedDefaults` is for tests only (never at start-up: a second device would duplicate rows).
- Phase 4 organisation: Browse, Projects, Project details (list and Kanban board), Categories & tags, Search, saved views and smart
  lists are in `features/browse`, `features/projects`, `features/organize`, `features/search` (doc 03 3.13, doc 04 4.17). Search is `LIKE`
  in `data/queries/search.ts`, not FTS5. Filters, saved views and smart lists share the `FilterDefinition` in `packages/shared/src/schemas/filter.ts`;
  saved views are written only through `repos.savedFilters`. A board drop is `repos.tasks.placeOnBoard` (never `updateTask` plus `reorder` in a screen).
  The workspace switcher's choice is `useActiveWorkspaceId()` (`features/browse/workspaceFilter.ts`).
- Project list drag is `ProjectTaskList` + `listDrag.ts` + `DragHandle`; the board is `KanbanBoard` + `boardDrag.ts`. Both end in `placeOnBoard`.
- A `Sheet` with a `ScrollView` inside must pass `scrollable`, or it cannot scroll and its lower content is out of reach (doc 04 4.17).
- Dynamic icons by stored name: use `ProjectIconView` / `design/icons/projectIcons.ts` (add the icon to `lucide.ts` first). Borders in screen code use `theme.hairline`.
- Jest and Reanimated: the library's `/mock` does not load here, so `jest.setup.ts` defines the members the app uses. Gesture-handler screens in tests need a
  `GestureHandlerRootView` around them (`projectScreens.test.tsx`). Menus are tested with `fireEvent(getByTestId('<menu testID>'), 'pressAction', { nativeEvent: { event } })`.
- `pnpm db:test` test 54 of `003_constraints_and_triggers` counts all rows, so it fails on a local database that holds data from manual testing. Run it
  after `pnpm db:reset` (this deletes local accounts), or without losing anything against a schema-only copy: `pg_dump -s` into a scratch
  database as `supabase_admin`, then `npx supabase test db --db-url <scratch url>`, then drop it.
- `expo start` also rewrites `packages/mobile/tsconfig.json`; revert it before committing (`git checkout packages/mobile/tsconfig.json`).
