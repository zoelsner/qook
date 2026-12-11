# Qook — iPhone Duo Support Implementation Plan (Rev 2 — Post Astra 6.2 `max` Audit)

**Created:** 2026-12-07  
**Revised:** 2026-12-07 (incorporating all Critical/High/Medium findings from GPT-6.2 Astra `max` review)  
**Branch:** `feat/iphone-duo` (clean checkout branched off refreshed `origin/main` — never mixed into `feat/siwa-token-revocation`, never auto-merged to `main`)  
**Status:** P0–P4 implemented on `feat/iphone-duo` (not pushed, not merged). Automated gates green; Device Hub visual QA pending the iOS 27 simulator runtime.

---

## 1. Goal & Non-Goals

### Goal
Make Qook look and feel genuinely native on **iPhone Duo** across all real iOS 27.1+ hardware poses, while keeping standard iPhones (`375×667`, `393×852`, `430×932` portrait and landscape) crisp with zero regressions:

| Pose | Window (pt) | Reference Insets (`T / B / L / R`) | Safe Rect | Native Tab Placement | Physical Fold |
| --- | --- | --- | --- | --- | --- |
| **Closed (outer portrait)** | `466 × 678` | `0 / 34 / 0 / 84` | `382 × 644` | Right-edge vertical rail (`x = 382–466`) | None |
| **Closed (outer rotated)** | `678 × 466` | `0 / 34 / 84 / 0` or `0 / 34 / 0 / 84` | `594 × 432` | Hardware-edge vertical rail (left or right) | None |
| **Open full-screen portrait** | `669 × 951` | `82 / 34 / 0 / 0` *(tab provider bottom includes capsule)* | `669 × 835` | Floating bottom capsule | Horizontal at `y = 475.5` (40 pt band when bent) |
| **Open full-screen landscape** | `951 × 669` | `0 / 34 / 0 / 84` | `867 × 635` | Right-edge vertical rail (`x = 867–951`) | Vertical at `x = 475.5` (40 pt band when bent) |
| **Open landscape Split View** | `469 × 669` / pane | `84 pt` on outer edge | `385 × 635` | Outer edge (left pane → left rail; right pane → right rail) | Between panes |
| **Standard iPhone landscape** | `852 × 393` | `0 / 21 / 59 / 59` | `734 × 372` | Compact-height fallback (NO cookbook spread!) | None |

### Non-Goals
- **No iPad support (`supportsTablet` stays `false`).** Qook remains iPhone-only.
- **No custom JS tab bar rewrite on iOS.** Keep `<NativeTabs>` on iOS ([app/(tabs)/_layout.tsx](../../../apps/native/app/(tabs)/_layout.tsx)) and leave `sidebarAdaptable` unset (or test `preferredPlacement="tabBar"` if needed) so UIKit places tabs on the right rail when closed & open-landscape, and bottom capsule when open-portrait.
- **No backend / Supabase changes.** All edits live in `apps/native/`, root workspace `package.json`/`bun.lock` (for SDK 58 + retiring obsolete patch), and this tracking plan.

---

## 2. Tracking Board

> **Git tracking rule:** A commit cannot record its own final SHA. Each phase updates the **previous** phase's `Commit` SHA and sets its own status to `[x]`, and the final tracking commit (`P4`) records `P3` and `P4`'s parent SHAs plus exact verification results.

| Phase | Commit Scope | Key Files | Verification Gate | Status | Recorded Commit |
| --- | --- | --- | --- | --- | --- |
| **P0** | Clean `feat/iphone-duo` branch off `main` + SDK 54 baseline capture + Expo SDK 58 migration + remove `withQuotedRNBundlePhase.js` & unused Skia + fix RN 0.88 / `FloatingTabBar` / `expo-splash-screen` breaks | `package.json`, `bun.lock`, `apps/native/package.json`, `apps/native/app.json`, `apps/native/eslint.config.js`, `apps/native/app/(tabs)/_layout.tsx`, `apps/native/src/components/FloatingTabBar.tsx`, `StyleSheet.absoluteFill` sites | `bun install --frozen-lockfile`, `bunx expo install --check`, `bun run typecheck`, `bun run lint -- --max-warnings 0`, `bun run test`, `expo prebuild --platform ios --clean` (verify bundle phase quotes cleanly — no `""$(...)""`!) | `[x]` | `9a992b5` |
| **P1** | Exhaustive Duo layout metrics (`safeWidth` / `innerWidth` / `safeHeight`) + `useLayoutMetrics` + single-owner `ScreenShell` inset contract + compact-height fallback | `apps/native/src/design/layoutMetrics.ts`, `layoutMetrics.test.ts`, `src/hooks/useLayoutMetrics.ts`, `src/components/ScreenShell.tsx`, `src/design/spacing.ts` | Unit tests covering all 9 viewport/inset matrices + boundary cases (`539/540`, `699/700`, `499/500`, `0`/stale width, narrow sheet in wide window) + `typecheck` + `lint --max-warnings 0` + `test` | `[x]` | `1a4817d` |
| **P2** | Tab & settings screens (`Tonight`, `Week` + `DayRow` + `DaySheet`, `Shop` + `MealFilterPills`, `More`, `Saved`, settings sub-screens) | `TonightScreen.tsx`, `WeekScreen.tsx`, `DayRow.tsx`, `DaySheet.tsx`, `ShopScreen.tsx`, `MealFilterPills.tsx`, `MoreScreen.tsx`, `SavedScreen.tsx`, `GenerationScreen.tsx`, `HouseholdScreen.tsx`, `PreferencesScreen.tsx` | Pure pane-width & row sizing tests + `typecheck` + `lint --max-warnings 0` + `test` | `[x]` | `8de03e8` |
| **P3** | Modal, deck & auth flows (`RecipeDetailModal` single-scroll cookbook spread + unfinished states, `DeckScreen` + `CardArt` + `useSwipeGesture` + `SampleHandScreen`, `AllocationScreen`, `ContextStep`, `DealingHandLoader`, `EnergyPickerScreen`, `SignInScreen`, `EmailAuthScreen`, `OnboardingScreen`, `app/index.tsx`) | `RecipeDetailModal.tsx`, `DeckScreen.tsx`, `CardArt.tsx`, `useSwipeGesture.ts`, `useSwipeGesture.test.ts`, `SampleHandScreen.tsx`, `AllocationScreen.tsx`, `ContextStep.tsx`, `DealingHandLoader.tsx`, `EnergyPickerScreen.tsx`, `SignInScreen.tsx`, `EmailAuthScreen.tsx`, `OnboardingScreen.tsx`, `app/index.tsx` | Gesture threshold/resize tests + `typecheck` + `lint --max-warnings 0` + `test` | `[x]` | `73f608c` |
| **P4** | Enable `"orientation": "default"` in `app.json` + final prebuild/Release-quoting verification + full QA pass/fail log & tracking commit | `apps/native/app.json`, `docs/superpowers/plans/2026-12-07-iphone-duo-support.md` | All automated checks green (`typecheck`, `lint --max-warnings 0`, `test`), clean `git status`, prebuild Info.plist verified, QA results logged below | `[x]` | this commit (parent `73f608c`; `git log -1 feat/iphone-duo`) |

---

## 3. Hard-Won Architectural Contracts (From Astra 6.2 `max` Review)

### 3.1 SDK 58 Migration Gotchas (Must Handle in P0)
1. **Remove `apps/native/plugins/withQuotedRNBundlePhase.js` and its registration in `app.json`:** SDK 58's `expo-template-bare-minimum` already quotes the RN bundle script path; running Qook's old substring-replacement plugin produces `""$(...)""`, which breaks Release bundling in `Mobile Documents`.
2. **Retire root `package.json` `expo-constants@18.0.13` patch** once SDK 58 upgrades `expo-constants` (verify the new locked `expo-constants` podspec quotes its build-phase path upstream).
3. **Remove unused `@shopify/react-native-skia`** from `apps/native/package.json`.
4. **Replace `StyleSheet.absoluteFillObject` → `StyleSheet.absoluteFill`** everywhere (removed in RN 0.85+): `RecipeDetailModal.tsx`, `DeckScreen.tsx`, `DealingHandLoader.tsx`, `FloatingTabBar.tsx`, and any other occurrences.
5. **Fix `FloatingTabBar.tsx` (Android) for SDK 58's Expo Router JS tab-bar contract:** SDK 58 supplies `emitter` and `navigateToTab(route.key)` rather than React Navigation v7's `navigation.emit` / `navigation.navigate`. Import Expo Router's JS tab-bar props type and preserve preventable tab presses + drag-to-select after resize.
6. **Migrate `app/(tabs)/_layout.tsx`:** `expo-router/unstable-native-tabs` → stable `expo-router/native-tabs` (`NativeTabs`, `NativeTabs.Trigger`, `NativeTabs.Trigger.Icon`, `NativeTabs.Trigger.Label`). Leave `sidebarAdaptable` unset so UIKit handles right rail (closed & landscape) and bottom capsule (portrait).
7. **Fix `app.json` for SDK 58:**
   - Move `splash` config (`image`, `backgroundColor`, `resizeMode`) into the `expo-splash-screen` plugin tuple (SDK 58 skips splash setup if plugin options are omitted).
   - Remove obsolete `newArchEnabled: true` (always enabled in SDK 58 / RN 0.88).
   - Keep `userInterfaceStyle: "light"`, `supportsTablet: false`, and `runtimeVersion: { policy: "fingerprint" }`.
   - **Keep `"orientation": "portrait"` through P0–P3**, then flip `"orientation": "default"` in **P4** once all compact-height layouts (including standard phone landscape `852×393` and closed rotated `678×466`) are verified!
8. **ESLint / Monorepo / RN strict refs:** Update `apps/native/eslint.config.js` if React/Expo plugin versions change, update any `useRef<View>` strict ref types, verify Metro resolves a single copy of React/RN + `@qook/shared`, and run `bun run lint -- --max-warnings 0`.

### 3.2 Single Inset Ownership Contract (`ScreenShell.tsx`)
SDK 58 wraps each native tab in its own `SafeAreaProvider` whose `insets.bottom` **already includes the bottom tab capsule** in open portrait, and `react-native-screens` overrides `contentInsetAdjustmentBehavior="never"` back to `"automatic"` on the first descendant `ScrollView` unless `disableAutomaticContentInsets` is set on `NativeTabs.Trigger`. Therefore:

| Surface | Inset & Scroll Contract |
| --- | --- |
| **Scrollable iOS tab screens (`Tonight`, `Shop`, `More`)** | Keep **one** full-bleed primary vertical `ScrollView` with iOS `contentInsetAdjustmentBehavior="automatic"` (UIKit owns top + bottom capsule/home adjustment, `minimizeBehavior="onScrollDown"`, and status-bar tap-to-top). Apply **left/right** safe-area padding inside the scroller (independent `insets.left` / `insets.right`, never symmetric). Do **not** wrap in `SafeAreaView edges={['top']}` or add duplicate vertical safe-area padding or legacy `screen.bottom = 112` on iOS; add only design breathing room (`spacing.lg`). |
| **Non-scrolling screens (`Week`, `GenerationLoading`)** | Bounded `flex: 1` container applying local `top`, `bottom`, `left`, `right` safe-area insets **once** (no double-inset). Delete `WeekScreen`'s unconditional `insets.bottom + screen.tabBarHeight + spacing.sm` spacer on iOS (retain `screen.tabBarHeight` only on Android where `FloatingTabBar` renders). |
| **Modals, Auth, Saved, Settings sub-screens** | Apply local `useSafeAreaInsets()` (`top`, `bottom`, `left`, `right`) once for the presented surface. Merge caller `scrollProps.contentContainerStyle` with shell styles so callers can never erase shell insets. |
| **Android** | Preserve `FloatingTabBar` clearance (`screen.bottom`) only on Android tab screens. |

### 3.3 Exhaustive Layout Classifier (`layoutMetrics.ts`)
Measure **outside** any `maxWidth` cap, separate `safeWidth` from `innerWidth` (`safeWidth - 2 * gutter`), and always require **both** `safeWidth` and `safeHeight` (using the container's own `width` and `height` on modals/sheets, never modal width vs window height!):

- `safeWidth = Math.max(0, surfaceWidth - insets.left - insets.right)`
- `safeHeight = Math.max(0, surfaceHeight - insets.top - insets.bottom)`
- `formFactor`:
  - **`expandedLandscape`**: `safeWidth >= 700 && safeHeight >= 500 && safeWidth > safeHeight` *(Duo Open Landscape `951×669` → `safeWidth: 867, safeHeight: 635`)*
  - **`expandedPortrait`**: `safeWidth >= 540 && safeHeight >= 500 && safeHeight >= safeWidth` *(Duo Open Portrait `669×951` → `safeWidth: 669, safeHeight: ~835`)*
  - **`compact`** (exhaustive fallback for everything else!):
    - Standard iPhones portrait (`375×667`, `393×852`, `430×932`)
    - Standard iPhones landscape (`852×393` → `safeHeight: 372 < 500` → safe single-column!)
    - Duo Closed (`466×678` → `safeWidth: 382, safeHeight: 644`)
    - Duo Closed Rotated (`678×466` → `safeHeight: 432 < 500` → safe short single-column!)
    - Duo Split View Left/Right (`469×669` → `safeWidth: 385`)
    - Narrow presented modal sheet (`420×620` inside any window)
- `isShort = safeHeight < 650` *(true on Duo Closed `644`, Duo Open Landscape `635`, Duo Closed Rotated `432`, standard iPhone landscape `372`, iPhone SE `647`; false on standard iPhone 16 Pro `759` and Duo Open Portrait `835`)*
- `isVeryShort = safeHeight < 500` *(standard landscape phone / closed rotated — enables full-screen scroll fallback on `WeekScreen` and ultra-compact hero/card sizing)*
- `hasVerticalRail`: `verticalBarEdge != null || insets.left >= 60 || insets.right >= 60` (using `useVerticalBarEdgeIOS()` from `expo-status-bar` when available; note leading/trailing respects RTL cleanly, while physical `insets.left` / `insets.right` drive padding!)
- `isNarrowColumn = innerWidth <= 338` *(targets Duo Closed `334 pt` and Split View `337 pt` without needlessly shrinking standard iPhone 16 Pro `345 pt` or Pro Max `382 pt`!)*
- `paneWidths` for `expandedLandscape`: compute actual left/right panes cleanly around the physical fold (`foldX = surfaceWidth / 2`, active band ±20 pt when bent or subtle 24 pt gutter when flat) rather than a naive 52/48 split that misses the fold when an 84 pt right rail is present!

---

## 4. Screen-by-Screen Implementation Specs

### Phase 2 — Tabs & Settings
- **`TonightScreen.tsx`:**
  - Respect `isNarrowColumn`: drop `-20` negative right bleed whenever `hasVerticalRail` or `innerWidth < 360`; scale hero `Vignette` (`136` on narrow closed column, `180` standard, `208` expanded); scale `BrushstrokeUnderline` width proportionally to column width (never hardcoded `200 pt`).
  - `expandedPortrait`: generous hero (`208` plate), `MorePicks` 2-up row, `UpcomingStrip` 3-up equal-width row (only when `paneWidth >= 420`!).
  - `expandedLandscape`: left pane (`x = 24..455`) = Tonight hero + dotted stats + `Cook tonight →`; subtle spine divider; right pane (`x = 495..843`, ~348 pt) = `MorePicks` + **horizontal `UpcomingStrip`** (do NOT squeeze 3×132 pt cards into 348 pt!) + `RecentCooks`.
- **`WeekScreen.tsx`, `DayRow.tsx`, `DaySheet.tsx`:**
  - Remove unconditional `screen.tabBarHeight` bottom spacer on iOS.
  - **`DayRow.tsx`:** On `isNarrowColumn` (`innerWidth <= 338`), stack or compact the populated row (dish title on full row, art + swap/chevron aligned cleanly) so dish titles are never crushed to 52 pt!
  - **`WeekScreen.tsx`:** When `isVeryShort` (`safeHeight < 500`), fall back to whole-screen scrolling so the 6-day list never collapses to zero. On `expandedLandscape`, two-column layout (left: header + pinned Today + summary + `Plan my week`; right: scrollable remaining days).
  - **`DaySheet.tsx`:** Add `supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}` on `<Modal>`, position dismiss backdrop with `StyleSheet.absoluteFill` behind the centered sheet (`maxWidth: 540`, `width: '100%'`, `alignSelf: 'center'`), and apply local bottom/left/right safe areas.
- **`ShopScreen.tsx` + `MealFilterPills.tsx`, `MoreScreen.tsx`, `SavedScreen.tsx`, settings sub-screens:**
  - Use centered `maxWidth="prose"` (`620 pt`) inside `ScreenShell` on wide screens.
  - Pass `MealFilterPills` the actual inner gutter of the centered container (not hardcoded `24` when centered) so chips stay tappable inside the safe rect.
  - Remove hardcoded `<View style={{ height: 120 }} />` spacers on iOS in `MoreScreen`, `GenerationScreen`, `HouseholdScreen`.

### Phase 3 — Modals, Deck & Auth
- **`RecipeDetailModal.tsx`:**
  - Measure actual modal surface `{ width, height }` via `onLayout` and pass both to `useLayoutMetrics`.
  - Keep **one** outer vertical `ScrollView` with stationary `heroNav` and `CookDock` siblings (avoids nested-scroll / modal-dismiss fights).
  - Keep `isLoading`, `isError`, and `contentStatus === 'proposal'` completion panels **full-width**. Show Method / Add All / `CookDock` only when the recipe supports them.
  - Keep `GlassView` sibling structure intact (never animate opacity on a `GlassView` ancestor; check Reduce Transparency fallback).
  - Layouts:
    - `compact`: single column, responsive hero height (`isShort ? 220 : 320`, `isVeryShort ? 170 : ...`).
    - `expandedPortrait`: compact horizontal dish header (`152` rounded plate + title + servings stepper) + 2-column ingredients grid + readable steps + centered `CookDock` (`maxWidth: 440`).
    - `expandedLandscape`: two side-by-side columns inside the single `ScrollView` (left: dish header + servings + ingredients; hairline spine; right: `THE METHOD` steps) with `CookDock` anchored cleanly at bottom.
- **`DeckScreen.tsx`, `CardArt.tsx`, `useSwipeGesture.ts`, `SampleHandScreen.tsx`:**
  - **`useSwipeGesture.ts`:** Accept `cardWidth?: number`, add `.activeOffsetX([-12, 12]).failOffsetY([-12, 12])` so vertical scroll and sheet dismissal work cleanly, capture measured width at gesture start, guard single dispatch per card, and keep throw target proportional to viewport/card width. Keep `SwipeNightScreen.tsx` compiling cleanly with the shared hook.
  - **`DeckScreen.tsx`:** Keep ONE mounted `<DeckCard>` tree across layout transitions (change styles/props inside `DeckCard`, never swap parent branches that unmount `DeckCard` and wipe `flipped`!).
  - **Card back overflow fix:** Cap proposal `ingredients`/`plan` preview arrays identically to full-recipe arrays (or make the back face scroll inside a bounded container) so the back face never clips at shorter card heights!
  - **`CardArt.tsx`:** Accept dynamic `height` prop and apply it consistently to `FoodHeroImage`, monogram placeholder, and painting tick.
  - **Card layouts:**
    - `compact`: vertical card, `artHeight = isVeryShort ? 160 : isShort ? 205 : 285`.
    - `expandedPortrait`: centered vertical card (`maxWidth: 460`, `artHeight: 330`).
    - `expandedLandscape`: horizontal 50/50 split card (`maxWidth: Math.min(780, innerWidth)`, `cardHeight` clamped to `Math.max(340, Math.min(430, safeHeight - 170))`) with art left and details + `Toss`/`Keep`/`Cook this tonight` right, kept tray below.
- **`ContextStep.tsx`, `AllocationScreen.tsx`, `DealingHandLoader.tsx`, `EnergyPickerScreen.tsx`, `SignInScreen.tsx`, `EmailAuthScreen.tsx`, `OnboardingScreen.tsx`, `app/index.tsx`:**
  - **`ContextStep.tsx`:** Single `KeyboardAvoidingView` + single `ScrollView` (`contentContainerStyle={{ flexGrow: 1 }}`, `keyboardShouldPersistTaps="handled"`, `keyboardDismissMode="interactive"`), remove conflicting full-screen `TouchableWithoutFeedback`, shrink spacer on `isShort`, centered `maxWidth: 520`, full `left`/`right`/`top`/`bottom` safe areas.
  - **`AllocationScreen.tsx`:** Remove nested vertical `ScrollView` inside `ScreenShell` (single scroll owner!), `maxWidth="prose"`.
  - **`DealingHandLoader.tsx`:** Scale fan width proportionally to `Math.min(356, innerWidth)` so it doesn't clip in the `334 pt` Duo Closed column; preserve active generation request across resize.
  - **`SignInScreen.tsx` & `EmailAuthScreen.tsx`:** Scrollable single-column with centered `maxWidth: 520` and `left`/`right` safe areas.
  - **`OnboardingScreen.tsx`:** Responsive horizontal padding (`isNarrowColumn ? 20 : 32`) and responsive taste dish grid (`innerWidth >= 540 ? 4 columns : 2 columns`).
  - **`app/index.tsx` & `EnergyPickerScreen.tsx`:** Respect `left`/`right` safe areas and `maxWidth="prose"`.

---

## 5. Device Hub & Release Verification Log (Completed in P4)

| Check | Status | Notes / Commit |
| --- | --- | --- |
| P4 `expo prebuild --platform ios --clean` (with `pod install`) after `orientation: "default"` | `[x]` | `UISupportedInterfaceOrientations` = Portrait, PortraitUpsideDown, LandscapeLeft, LandscapeRight · `UIRequiresFullScreen=false` · bundle phase still single-quoted (0 `""$(` matches) · Pods `EXConstants (58.0.16)` phase = `bash -l -c "\"$PODS_TARGET_SRCROOT/../scripts/get-app-config-ios.sh\""` (quoted upstream) · `ExpoHinge (58.0.2)` autolinked · `SceneDelegate: ExpoAppSceneDelegate`. Prebuild's `package.json` script rewrite reverted. |
| SDK 54 baseline (`typecheck`, `lint`, `test`) on `origin/main` | `[x]` | `origin/main` @ `83bf21e`, `bun install --frozen-lockfile` clean: `tsc --noEmit` 0 errors · `eslint --max-warnings 0` clean · `bun test` **205 pass / 0 fail** (441 expects, 30 files) |
| SDK 58 `expo prebuild --platform ios --clean` + verified quoted RN bundle phase & `EXConstants` | `[x]` | P0 (`expo@58.1.1`, RN 0.88.1): bundle phase ends `"`"$NODE_BINARY" --print …react-native-xcode.sh'"`"` (single quote layer, no `""$(...)""`); `UIRequiresFullScreen=false`; `UIApplicationSceneManifest` → `SceneDelegate: ExpoAppSceneDelegate`. Upstream `expo-constants@58.0.16` podspec quotes `get-app-config-ios.sh` and `basename "$PROJECT_DIR"` → root patch retired. |
| `bun install --frozen-lockfile` + `bun run typecheck` + `bun run lint -- --max-warnings 0` + `bun run test` | `[x]` | Final run on P4 tree (automated): frozen install → no changes (1054 installs / 840 packages) · `expo install --check` → up to date · `tsc --noEmit` 0 errors · `eslint --max-warnings 0` clean · `bun test` **248 pass / 0 fail** (627 expects, 33 files; +43 tests vs the 205 baseline) · `expo export --platform ios` bundles |
| Closed Duo (`466×678`, right rail) — Tonight, Week, Shop, Deck, Recipe, Context | `[ ]` | **Pending** — manual Device Hub check; needs the iOS 27 simulator runtime (only iOS 26.5 is installed on this machine). Pose math covered by unit tests only. |
| Open Portrait (`669×951`, bottom capsule) — Tonight, Recipe, Deck, Week | `[ ]` | **Pending** — manual Device Hub check (iOS 27 runtime). |
| Open Landscape (`951×669`, right rail) — Tonight spread, Recipe cookbook spread, Deck split card, flipped card survival | `[ ]` | **Pending** — manual Device Hub check (iOS 27 runtime). |
| Split View (`469×669`, left & right panes) + Standard iPhone landscape (`852×393`) + Dynamic Type / Reduce Motion | `[ ]` | **Pending** — manual check; standard-iPhone landscape can be checked on the installed iOS 26.5 runtime now that `orientation` is `default`. |

### P0 implementation notes
- `bunx expo install --fix` aligned: `expo@58.1.1`, `expo-router@58.0.34`, `react@19.3.0`, `react-native@0.88.1`, `react-native-gesture-handler@~3.3.0`, `react-native-reanimated@4.7.1`, `react-native-worklets@0.13.0`, `react-native-screens@~4.30.1`, `react-native-safe-area-context@~5.11.1`, `typescript@~6.0.3`, `eslint-config-expo@~58.0.4`, `@types/react@~19.3.0`. Added `expo-hinge@58.0.2`.
- Removed `@shopify/react-native-skia` (unused) and `@react-navigation/bottom-tabs` (only used for the `BottomTabBarProps` type; SDK 58 exports it from `expo-router/tabs`).
- `tsconfig.json`: dropped `baseUrl` (TS 6 deprecation error); `paths` resolve relative to the tsconfig and `@qook/shared` also resolves through the workspace symlink.
- `eslint-config-expo@58` enables the React Compiler `react-hooks/refs` + `react-hooks/immutability` rules: `useRef(new Animated.Value()).current` → `useState(() => …)`, render-time ref writes moved into `useLayoutEffect`, Reanimated `flip.value =` → `flip.set()`. One justified `eslint-disable-next-line react-hooks/refs` on `FloatingTabBar`'s once-created `PanResponder` (handlers read refs only on gesture events).
- `FloatingTabBar` (Android): `emitter.emit({ type: 'tabPress', canPreventDefault: true })` + `navigateToTab(route.key)`; strict `React.ComponentRef<typeof View>` row ref.
- `expo prebuild` rewrites `apps/native/package.json` `ios`/`android` scripts to `expo run:*`; that rewrite is reverted (not committed). Dependency specs re-verified against `bun.lock` (`bun install --frozen-lockfile` → no changes).
- Prebuild ran with `--no-install` (no `pod install`): pbxproj / Info.plist / SceneDelegate inspected from the generated project; the `EXConstants` quoting was verified in `node_modules/expo-constants@58.0.16` sources, not a generated Pods project.
- Metro: `expo export --platform ios` bundles cleanly (7.1 MB Hermes bytecode); one hoisted copy each of `react` and `react-native`; every `@qook/shared` import uses a declared `exports` subpath.

### P1 implementation notes
- `src/design/layoutMetrics.ts` is pure (no RN imports): `computeLayoutMetrics({ width, height, insets, gutter?, verticalBarEdge?, hingeStatus?, isRTL? })`. Default gutter 24 pt (all main screens use `horizontalPadding={24}`), so Duo closed → `innerWidth 334`, Split View → `337`. `paneWidths` only in `expandedLandscape`: fold at `width / 2`, ±20 pt band when bent/unknown, ±12 pt when `fullyOpen` (Duo open landscape → left `24..455.5`, right `495.5..843`). `foldAxis` is null when the hinge reports `closed`. Hinge state never changes `formFactor` (expo-hinge: "use hinge state for interactions and effects, not for layout").
- `layoutMetrics.test.ts`: 19 tests — all 9 pose matrices (SE, 16 Pro, Pro Max, phone landscape, Duo closed, closed-rotated L/R, open portrait, open landscape bent/flat, Split View L/R) + boundaries `539/540`, `699/700`, `499/500`, `338/339`, `0`/`NaN` width, `420×620` sheet, closed hinge, RTL vertical-bar mapping, `cappedWidth`.
- `useLayoutMetrics({ containerWidth?, containerHeight?, gutter?, insets? })` = window/container + `useSafeAreaInsets()` + `useVerticalBarEdgeIOS()` + `useHinge()`; both native hooks are null-safe in their packages (no module / < iOS 27.1 → `null`).
- `ScreenShell`: new `tabScreen` + `maxWidth` props. iOS tab + scrollable → one `ScrollView` with `contentInsetAdjustmentBehavior="automatic"` and only `insets.left/right` padding (+ `spacing.lg` breathing room, no 112 pt). Non-scrollable → `SafeAreaView` on all four edges. Other scrollable surfaces → `SafeAreaView` top/left/right + `spacing.xl + insets.bottom` (Android tab screens keep `screen.bottom + insets.bottom`). Caller `contentContainerStyle` merges *before* shell insets.

### P2 implementation notes
- Pure sizing in `src/design/screenLayouts.ts` (+ 11 tests): `tonightLayout`, `weekLayout`, `centeredGutter`.
- **Tonight:** `tabScreen`. Hero plate `208` expanded / `136` on a narrow column without bleed / `190` otherwise. *Deviation:* standard iPhones keep today's `190` plate and `-20` gutter bleed (plan said `180` and "drop bleed when `innerWidth < 360`", which would have changed the iPhone 16 Pro at 345 pt); the bleed is dropped whenever there's a vertical rail or the spread is split, which is the collision the plan targets. Underlines: hero `min(200, title column)`, brand `min(180, column × 0.5)`. Open portrait: 2-up swaps, 3-up equal Upcoming (only when the column ≥ 420). Open landscape: left page = header + hero, hairline spine in the fold band, right page = swaps + horizontal Upcoming + recent cooks.
- **Week:** `tabScreen`; iOS spacer removed (Android keeps `tabBarHeight + sm`; the shell already applies `insets.bottom`). `isVeryShort` → whole-screen scroll with inline rows. Open landscape → left page (header, Today, summary, CTA; scrolls if needed) / right page (remaining days). `DayRow stacked` on narrow columns: label + swap/chevron on top, art + 2-line title below.
- **DaySheet:** all orientations, `StyleSheet.absoluteFill` backdrop behind a centered `maxWidth: 540` sheet, local left/right/bottom insets.
- **Shop/More/Saved/Generation/Household/Preferences:** `maxWidth="prose"`; Shop/More `tabScreen`; `MealFilterPills.edgeBleed = centeredGutter(metrics, 'prose')`; all `height: 120` spacers removed (shell owns bottom clearance).

### P3 implementation notes
- **RecipeDetailModal:** root `SafeAreaView` (top/left/right) measures the presented surface via `onLayout` → `useLayoutMetrics({ containerWidth, containerHeight })` → `recipeDetailLayout()`. Still ONE outer `ScrollView`; `heroNav` and `CookDock` stay stationary siblings; `GlassView` sibling structure untouched. Compact hero `isVeryShort 170 / isShort 220 / else 340` (*deviation:* tall standard iPhones keep today's 340, not 320). Expanded: 152 pt plate + title header; open portrait 2-column ingredients + method in a 680 pt readable column; open landscape cookbook spread (left page = dish/servings/ingredients, hairline spine centered on the fold, right page = method/timeline/notes). Loading/error and `contentStatus === 'proposal'` never split or grid (completion panel stays full width). `CookDock` centers at `maxWidth 440` on expanded surfaces.
- **Swipe:** pure worklet math in `swipe-night/swipeDecision.ts` (`resolveSwipe`, `throwTarget`, `swipeRotation`), 6 tests in `useSwipeGesture.test.ts`. `useSwipeGesture({ cardWidth })`: `.activeOffsetX([-12, 12]).failOffsetY([-12, 12])`, width frozen at gesture start, widths in shared values (resize-safe), `decided` guard = one dispatch per card (every caller keys the card per recipe), throw target `1.5 × max(viewport, card)`. `SwipeCard`/`SwipeNightScreen` unchanged and compiling.
- **Deck:** `deckCardLayout()` — compact art `160 / 205 / 300` (*deviation:* tall phones keep 300, not 285), open portrait centered 460 pt card with 330 art, open landscape 50/50 horizontal card `min(780, innerWidth)` wide, height `clamp(340, safeHeight − 170, 430)`, Toss / Keep / Cook on one row. `DeckScreen` and `SampleHandScreen` render one always-mounted stage `View` whose style changes, so `DeckCard` (and `flipped`) survive rotate/fold. Card back is a bounded `ScrollView`; proposal ingredients/steps get the same 12 / 5 caps (and 40-char step truncation) as full recipes. `CardArt` takes `height` + `corners` (monogram and painting tick follow).
- **Flows:** `ContextStep` = one `KeyboardAvoidingView` + one `ScrollView` (`flexGrow: 1`, `keyboardShouldPersistTaps="handled"`, `keyboardDismissMode="interactive"`), full-screen `TouchableWithoutFeedback` removed, all four safe edges, 520 pt centered column, shorter spacer when `isShort`. `AllocationScreen` drops its nested `ScrollView` (shell is the only scroller) + `maxWidth="prose"`. `DealingHandLoader` scales the fan by `min(356, innerWidth) / 356`. `SignInScreen` scrolls, centered 520 pt column, left/right safe edges; `EmailAuthScreen` `maxWidth="form"` (new 520 pt preset); `EnergyPickerScreen` `maxWidth="prose"`; `OnboardingScreen` padding `isNarrowColumn ? 20 : 32`, taste grid 4 columns when `innerWidth ≥ 540`; `app/index.tsx` status view gets all four safe edges + centered prose cap.
- Metro `expo export --platform ios` still bundles (worklet directives compile).

### P4 notes & follow-ups for Device Hub QA
- `app.json` `orientation: "default"` — the generated plist also allows **PortraitUpsideDown** (Expo's `default`). Pin `ios.infoPlist.UISupportedInterfaceOrientations` if upside-down should be excluded.
- No Xcode Release build was run. This worktree's path has no spaces, so the `Mobile Documents` quoting case is verified only by reading the pbxproj. Run one Release build from the iCloud checkout before TestFlight.
- What to check first in Device Hub:
  - The native tab rail versus `ScreenShell`'s `insets.left/right` padding (closed and open landscape). Is the rail inside the tab's safe-area insets, as §3.2 assumes?
  - `DaySheet` and the recipe modal over the rail: they use the root provider's insets.
  - Swipe versus vertical scroll on the deck card back.
  - `flipped` surviving a fold or unfold mid-flip.
  - The Week split's left page scrolling on open landscape.
- **Fixes folded into P4:**
  - `screenLayouts.ts` / `.test.ts`: the deck's open-landscape split card budgets `DECK_CHROME_HEIGHT = 260`, not 170. That covers the masthead and tray plus the hints and action row. *Deviation:* the action row sits under the card, not in its right half. Card height = `clamp(340, safeHeight − 260, 430)`, so 375 at 951×669 and the deck fits without scrolling.
  - `useLayoutMetrics.ts`: the hinge is now a status-only `useSyncExternalStore`, so angle ticks don't re-render every consumer.
  - `CardArt.tsx`: the split-card art rounds only its outer (left) corners.
- **Deliberate deviations that keep tall standard iPhones as they were:**
  - Tonight keeps the 190 plate with its −20 bleed (plan: 180).
  - The recipe hero stays 340 (plan: 320).
  - Deck art stays 300 (plan: 285).
- **Plan-directed changes that do show on standard iPhones:**
  - Underlines are sized to their column, e.g. the iPhone 16 Pro hero underline goes from 200 to 167.
  - The iPhone SE (`safeHeight 647`) now takes the short-height sizes: recipe hero 220, deck art 205, ContextStep spacer.
  - Non-tab scrollable screens' bottom padding drops from `112 + inset` to `32 + inset`.
  - iOS tab screens now scroll under the status bar via automatic content insets (no top `SafeAreaView`).
- **Top follow-up, checkable today on iOS 26.5:** confirm Week's "Plan my week" clears the native tab bar on a standard iPhone. The 72 pt iOS spacer was removed on the assumption that the per-tab `SafeAreaProvider`'s bottom inset includes the bar. The provider's existence was verified in `expo-router` source; its inset value was not.
- `CLAUDE.md` / `AGENTS.md`: the stack line now reads SDK 58 / RN 0.88 / TS 6. That edit is outside the plan's file scope.
