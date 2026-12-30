# Build Plan: Weights PWA

A plan for the app described in [README.md](README.md).

## 1. Stack & tooling

| Concern           | Choice                                                                                                                                                                                                               | Why                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Language/UI       | TypeScript + Preact (TSX components), plain CSS                                                                                                                                                                      | ~4 KB; keeps the nested, dynamic editor in sync without hand-written DOM updates  |
| State             | `@preact/signals`                                                                                                                                                                                                    | Fine-grained updates; the draft and the autosave watcher are both signals         |
| Build             | Vite                                                                                                                                                                                                                 | Fast dev server, TS out of the box, easy `base` path for `/weights/`              |
| Offline / updates | `vite-plugin-pwa` (Workbox, `injectManifest` or `generateSW`)                                                                                                                                                        | Precaches the app shell, generates the manifest, gives an "update available" hook |
| Storage           | IndexedDB through the small `idb` wrapper (~1 KB)                                                                                                                                                                    | Promise API without hand-rolling request plumbing                                 |
| Tests             | Vitest + `fake-indexeddb` (unit, `tests/unit`), `@testing-library/preact` + jsdom (components, `tests/ui`; `tests/setup.ts` stands in for `<dialog>` and IntersectionObserver), Playwright later (e2e incl. offline) |                                                                                   |
| Lint/format       | ESLint + Prettier, `tsc --noEmit` in CI                                                                                                                                                                              |                                                                                   |

## 2. Hosting on GitHub Pages

- **Decided:** served at `https://serotonin.ai/weights/` from the existing `mlohbihler.github.io` repo (custom domain `serotonin.ai`), in a `weights/` folder beside the portfolio at the root and bothub at `bots/`.
- Deploy the same way as bothub and portfolio: `./deploy.sh` (or `npm run deploy`) refuses to run with uncommitted changes here or in the Pages repo, fast-forwards the Pages repo, runs lint, tests and the build, replaces `../mlohbihler.github.io/weights/` with `dist/`, then commits only `weights/` ("script deployment (weights <commit>)") and pushes. The portfolio script only clears the root `assets/` and `index.html`, so it leaves `weights/` alone.
- Vite `base: '/weights/'`; manifest `start_url` and `scope` = `/weights/`. The service worker is registered at `/weights/sw.js`, so its scope stays inside `/weights/` and can't interfere with the portfolio or bots.
- The source lives in its own `weights` repo (like `bothub`). Its GitHub Actions workflow only runs checks; it doesn't deploy.
- Hash routing (`#/`, `#/workout/<id>`) avoids 404s on deep links, since Pages has no SPA fallback.
- The installed app reopens the last page shown (kept in `localStorage` as `weights:lastRoute`), or the list, on a fresh launch, ignoring the address it's given; a browser tab or a reload (Update) keeps its address. Opening the app straight onto a workout that no longer exists (a home-screen icon saved on a workout page that was later deleted, an old link) shows the list instead of "Workout not found"; a missing workout reached from inside the app still says so.

## 3. Data model

```ts
type Unit = 'kg' | 'lb';
type CardioMetric = 'level'; // only metric for v1; kept as a type so more can be added later

interface Segment {
  reps: number;
  weight: number;
} // "8 at 120"
interface Interval {
  seconds: number;
  value: number;
} // "1:30 at 10"

interface WeightSet {
  startedAt: number; // epoch ms when Start set was pressed
  endedAt: number; // epoch ms of the first reps/weight entry
  segments: Segment[]; // 1+ segments (more than one = drop set)
}

interface WeightExercise {
  id: string;
  name: string;
  type: 'weights';
  unit: Unit;
  sets: WeightSet[];
}
interface CardioExercise {
  id: string;
  name: string;
  type: 'cardio';
  metric: CardioMetric;
  intervals: Interval[];
}
type Exercise = WeightExercise | CardioExercise;

interface Location {
  id: string;
  name: string;
}

interface Workout {
  id: string; // crypto.randomUUID()
  date: string; // 'YYYY-MM-DD' (local date)
  startTime: string; // 'HH:mm' (local, 24h); several workouts may share a date
  endTime?: string; // 'HH:mm'; absent while the workout is in progress
  endedAt?: number; // epoch ms when End was pressed; drives the 10-minute Resume window
  locationId?: string; // where it was done; absent when not given
  exercises: Exercise[]; // ordered
  updatedAt: number;
}
```

### IndexedDB (`weights-db`, v1)

| Store           | Key                                                  | Indexes                                          | Contents                                                                                                                          |
| --------------- | ---------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `workouts`      | `id`                                                 | `order` on `[date, startTime, id]`, `locationId` | Whole workout docs, with exercises embedded (one write per autosave, simple and atomic)                                           |
| `locations`     | `id`                                                 |                                                  | `{ id, name }`                                                                                                                    |
| `exerciseNames` | `[locationId, key]` (key: lower-cased, trimmed name) | `lastUsed` on `[locationId, lastUsed]`           | `{ key, name, type, unit/metric, lastUsed, useCount }` for the combo box and for defaulting type/unit when a known name is picked |

- **Scale:** expect years of workouts (thousands). Workouts are rarely deleted, so nothing is ever loaded all at once: the history reads one page at a time (`listWorkoutsPage`, 30 per page) with a cursor over the `order` index, newest first. `id` is part of the index so page boundaries are exact even when workouts share a date and start time. A test walks ~1,300 workouts across pages.
- **Exercises belong to a location** (or to none): the same name at two locations is two exercises, each with its own suggestions entry, type, unit, Max, Last and last level, since another gym's machine isn't comparable. A location is stored with its first workout and removed when no workout uses it.
- `exerciseNames` is a derived cache, updated in the same transaction as each workout save and rebuildable from `workouts`. Names are dropped when their last use is deleted.
- Use `onupgradeneeded` with versioned migrations from the start. Version 5 turned locations from text on each workout into records with ids, and gave them their exercises. Version 2 gives every workout saved before locations existed the location "Centennial CC" (`FIRST_LOCATION`); one with a location already keeps it.
- Call `navigator.storage.persist()` on first save so the browser is less likely to evict the data.

## 4. Autosave rules ("save as entered, but not if incomplete")

The UI holds a **draft** in memory, as a signal. An `effect` watches it, debounced ~300 ms (plus a flush on `blur`/`visibilitychange`), derives the **persistable** form, and writes it only if that differs from what was last saved:

- A segment is complete when `reps` is an integer > 0 and `weight` is a number ≥ 0.
- **Set timing:** **Start set** creates the set row and records `startedAt`. The first reps entry in that set (typed or with − / +) records `endedAt` (`recordSetEntry`); later edits don't move it. Weight changes (typed or with − / +) don't count, since the weight is usually adjusted while setting up, before lifting. A started set with nothing entered isn't saved. A set left exactly as it was pre-filled gets its end time from **End set** or **Done** instead.
- An interval is complete when the duration parses (see below) to > 0 and `value` is a number.
- An exercise is persisted when it has a name; its incomplete sets, segments and intervals are left out.
- A workout is persisted once it has a valid date and start time and at least one persisted exercise that isn't an untouched copy from the last workout (see the editor below). So opening **+ New workout** and leaving stores nothing, even with copied exercises showing: the workout is first saved when a set is started, an interval is filled in, or an exercise is added by hand. The copies are then saved with it, including any that go unused, so a skipped exercise stays in the routine for next time until it's removed.
- Incomplete rows stay in the UI, flagged subtly (for example a dimmed border), until they're finished or removed.
- A small "Saved ✓" indicator gives feedback without needing a save button.

## 5. UI

**Screens**

1. **History** (`#/`): workouts newest first (by date, then start time), grouped by month, loading more pages as you scroll (infinite scroll with a sentinel element and `IntersectionObserver`). Each card shows the date (and location, if given: "Fri 27 Nov · Home"), the time range and duration ("10:05–11:12 · 1h 07m", or an "In progress" badge if not ended) and a one-line summary ("Chest press 4×, Step machine 5:00"). A floating **+ New workout** button defaults to now and starts with the last workout's exercises (see below).
2. **Workout editor** (`#/workout/<id>`): date and start-time pickers, an optional **location** (`LocationField`: a list of the known ones, most recent first, plus **None** and **New location…**, which takes a name; a new workout starts at the location used last, from the most recent workout that has one, with the exercises of the last workout there; picking another location swaps the copies nothing was entered into for that location's (`replaceCopies`) and keeps the rest), then one card per exercise:
   - **A new workout starts as a copy of the last one** (`findPreviousWorkout`, `copyExercisesFrom`): the exercises of the most recent earlier workout that has any, in the order their first sets were started (cardio and skipped exercises have no start time, so they keep their places in the list), with their types and units but no sets, on the assumption that the workout will be the same. A note above them ("Exercises from your last workout (Wed, Nov 25).") offers **Clear**, with Undo, for a day that's different; each is a single line until it's pressed, with a ✕ to remove it (Undo in the toast). Copies get the name defaults as if the name had been typed, so renaming one picks up the new name's type and unit. Until the workout is first saved, the hint under **End workout** says what starts it ("Start a set to begin the workout.").
   - Name combo box, a weights/cardio toggle (only while nothing has been entered, so switching never discards data; a known name sets the type unless the user chose it), and a unit select (kg/lb, or level).
   - Weights: numbered set rows. Only the latest set shows editing controls (`[reps] at [weight]` steppers and **+ drop**); once a new set is started, earlier sets collapse to compact read-only lines, one per drop ("8 at 110 kg", then "4 at 97.5 kg" on the line below). **Tap a finished set's line** to edit it (on a closed card this opens the exercise with that set ready); its **Done** link closes it again. **Long-press** a set (or right-click; keyboard: Enter on the set number) for its options menu: **Edit set** (reopens an earlier set, with a **Done** link; starting a new set closes it again), **Remove drop N**, **Delete set**, Cancel. A plain tap on the set number explains the long press. Only the latest set has a delete ✕ (in its footer, with Undo, and only once it has no drops), so a stray tap can't remove an earlier one. The latest drop of the set being edited does (so drops come off last first; once it's gone, the drop above gets it): a small ✕ in the set-number column (empty on drop rows, so the row keeps its width on a 375px screen), with Undo, for a drop added by mistake.
     - A new exercise has no sets. The **Start set** button (big, at the foot of the exercise card) adds a row and records its start time, so you press it as you begin lifting.
     - **Rest:** each finished set's compact line shows the rest before it on the right ("1:45 rest": previous set's end → this start), in open and closed exercises. An exercise's first set counts from the latest set in any other exercise that ended before it started, since exercises can be done in any order or alternated (cardio has no timestamps); the workout's very first set has none.
     - **Rest timer:** each exercise in progress (open, with a finished latest set) shows on its **Start set** button the time since its own latest set ended ("Start set 3 1:12"), so alternated exercises (supersets, counter sets) each show their own rest. None on an exercise not started yet, a closed one, or one with a set being entered; none after the workout has ended or more than an hour after the set. Hidden from screen readers so the button's name stays put (`restTimerSince`).
     - **Max weight:** an exercise with no sets yet shows the heaviest weight ever logged under its name, in any workout ("Max 102.5 kg"), so a personal best is in view before the first set. Drops count. kg and lb are compared by mass, and the result is shown in the unit it was logged in. Looked up once the name settles (`findMaxWeight`, which reads every workout); hidden once a set starts. Beside it, **Last** is the weight the exercise started at (first set, before any drops) the last time it was done before this workout (`startWeight` from `findLastUse`).
     - **End set N** replaces **Start set** as the blue button while the latest set is open: it collapses that set to its compact line (or removes it if no reps were entered), and **Start set N+1** comes back. A set's time is still recorded at its first reps entry, not by End set.
     - **Done** sits beside **Start set** (and **+ Interval** for cardio); it's hidden while a set is being entered or corrected, so there's one Done at a time. It finishes the latest set, so it collapses like the earlier ones, and closes the exercise to a compact card: the name, "3 sets" (or the cardio total) and **Edit**, then each set's line. Tapping the card reopens it; its sets stay finished until a new set starts or one is edited. Rows with nothing entered (a started set without reps, a blank interval) are dropped, since they would never be saved. Opening a saved workout shows its exercises closed, so a finished workout reads as a summary. An exercise not started yet (a copy from the last workout, or one with nothing logged) is a single line (its name, **Open** and a ✕ that removes it, with Undo) until it's pressed, which opens it; one added by hand starts open, to be named. Open/closed is screen state only, not saved.
     - **Weight default** (`defaultSetWeight`): the new row's weight is pre-filled. For the first set of an exercise it's the heaviest weight from the last earlier workout that had this exercise (`findLastUse`, looked up once when the exercise is named; skipped if that workout used the other unit). For later sets it's the lowest weight in the previous set, i.e. the last drop. Reps are pre-filled with the previous set's reps (its first segment), since sets are often repeated; the first set's reps come from the **Reps in a first set** setting (12 by default).
     - **Drops:** **+ drop** adds a drop with its reps pre-filled from the **Reps in a new drop** setting (3 by default, since drops are short; it can also leave them empty) and its weight set to the weight above, so one tap of − sets it a step lower. Pre-filled values aren't an entry, so they don't record the set's end time.
     - **Adjusting reps and weight:** both fields have − and + either side. Reps step by 1 (never below 1); weight steps by the weight step in Settings for the exercise's unit (5 kg / 5 lb by default), adding or taking away exactly that much (122 − 5 → 117). An empty field steps from its placeholder (the previous set's reps; the drop above's weight). Press and hold repeats. The buttons don't take focus, so the keyboard doesn't pop up. Stepping reps counts as a reps entry. The unit is shown in the exercise header (and the empty weight's placeholder) rather than on every row, to fit a 375px screen.
     - Typing reps records the set's end time.
     - **Details:** the times are hidden by default. A small ⓘ toggle on each set row shows its details: start and end times (`HH:mm:ss`), set duration (start → end), and rest (previous set's end → this start), for example "Started 18:42:10 · Entered 18:42:51 · Set 0:41 · Rest 1:45". Read-only in v1.
     - Rest is measured within an exercise; the first set of an exercise shows no rest.
   - Cardio: a single set, `[m:ss] at [level]`, then any drops one per line (**+ drop** adds one with the level above filled in; only the latest drop has a ✕), with a running total and **Done** as the blue next step. Stored as the exercise's intervals: the first row and then each drop. Phone number pads have no `:`, so plain digits work: 1–2 digits are minutes (`5` = 5:00), and longer ones are read from the right with the last two as seconds (`500` = 5:00, `130` = 1:30, `1230` = 12:30). `1:30`, `1.30` and `1,30` work too. The field shows `m:ss` after leaving it. Placeholders show the row above's values. Opening one with nothing entered fills in all its rows from the last time it was done at the location (`findLastCardio`, `prefillCardio`). Cardio has no Start, so those count as nothing entered (`prefilled`) until **Done** or a change; a note says so.
   - HIIT (the third option in the type toggle): sets, called **intervals** on screen, that work like weights (**Start interval** / **End interval**, rest times, the rest timer, editing, the set menu), but each set is `[time or distance] at level [n]` instead of reps at a weight, with no drops. An exercise not started yet shows **Last level** (its first set's level the last time it was done; `findLastLevel`) where weights show Max and Last. In place of kg/lb, a picker chooses **time** or **distance** for the exercise (distance has no unit); it's fixed once a set exists, since switching would change what the entries mean, and a known HIIT name brings its choice along. Times are typed in seconds, always: `45` = 0:45, `130` = 2:10; they're shown as m:ss, which can be typed too. Entering the time or the distance records the set's end, as reps do; the level is usually set beforehand. The next set starts with the previous one's time or distance and level; the first set starts at the last level. Stored as `HiitExercise` with a `measure` and `HiitSet { startedAt, endedAt, seconds?, distance?, level }`; in the editor its sets are ordinary set drafts with one segment, `reps` holding the time or `distance` the distance and `weight` the level (`HiitExerciseDraft`). Database version 3 dropped `measure` and split `amount` into `seconds` and `distance`; version 4 brought `measure` back, worked out from the sets. A set saved in between with both a time and a distance keeps and shows both.
   - **+ Add exercise** at the bottom.
   - **End workout** button (shown once the workout has been saved and isn't ended). Pressing it finishes any set done as it was filled in (`finishOpenSets`; leaving the workout does the same), sets `endTime` to the current time and `endedAt` to now, and the button is replaced by "Ended 11:12 · **Resume**". The ended line, and the time range shown after the Resume window, end with the location if there is one ("Ended at 19:00 · 1h 00m · Centennial CC").
     - **Resume** clears `endTime`/`endedAt` and brings back the End button. It's available for 10 minutes after End was pressed.
     - The window is worked out from the stored `endedAt`, so it survives a reload or the app being closed. A timer hides Resume when the window runs out.
     - After the window, the end time shows as a normal time field. It can be corrected by hand but not un-ended.
     - Ending doesn't lock the workout: logged exercises can still be opened and corrected afterwards, but **+ Add exercise** is hidden (Resume brings it back).
3. **Settings** (`#/settings`, small; the gear at the top right of the workout list):
   - **Default unit** (kg | lb) for exercises that have never been logged; the others keep the unit they were last logged in.
   - **Weight step** per unit for − / + (default 5 kg / 5 lb), picked from common increments (kg: 0.5, 1, 1.25, 2, 2.5, 5, 10; lb: 1, 1.25, 2.5, 5, 10, 15, 20).
   - **Reps** (section): **Reps in a first set** (default 12, 1–30 or **Leave empty**) for an exercise's first set, and **Reps in a new drop** for **+ drop** (default 3, 1–15 or **Leave empty**). Later sets repeat the previous set's reps.
   - **About:** version and build date, the number of workouts stored, and a note on where they're stored.
   - Saved in `localStorage` (`weights:settings`, prefixed because serotonin.ai is shared with other apps): a few bytes every screen needs at startup, read synchronously. Each field falls back to its default on its own if missing or damaged, and a change in another tab applies straight away (`storage` event).
   - **Backup** (section): connects a DigitalOcean Space, then shows the last backup, with **Back up now**, **Restore…** and **Disconnect**. See [BACKUP.md](BACKUP.md). Requests are signed in the browser (AWS Signature V4, no library). The connection is in `localStorage` (`weights:backup`) and is never part of a backup. When `DB_VERSION` goes up, `parseBackup` must convert older backups (`BACKUP_DATA_VERSION`; a test checks they match).

**Combo box:** a small custom accessible combobox (ARIA 1.2 pattern) that filters previous names by substring, sorts them by recency, and accepts any new text. Picking a known name pre-fills its last type. **Unit default** (`applyLastUse`): a weights exercise takes the unit from its last use (the most recent earlier workout with sets of it, via `findLastUse`), or the settings default if it has never been used. It stops applying once the user picks a unit or the exercise has sets. Suggestions refresh each time the list opens, so names saved earlier in the same workout appear. **No duplicates** (`resolveDuplicate`): a workout has each exercise once. Finishing a name (picking it, Enter, or leaving the field) that another exercise in the workout already has scrolls to that one instead; the new, empty card goes away; a new card with sets that fit (same type, unit or time/distance) gives them to that one, in the order they were started; and any other card gets its old name back.

**Deletion:**

- **Workouts** are rarely deleted, so deleting one needs confirmation. The delete button sits in the workout editor's menu (not on the history list, to avoid accidents) and opens a dialog: "Delete workout from Fri 27 Nov, 18:00? This can't be undone." with **Cancel** focused by default and a red **Delete**. The workout is then removed permanently.
- **Exercises, sets, drops and intervals** inside a workout are deleted straight away with an **Undo** toast (about 5 s). Sets and drops are only deletable from the long-press menu, so they can't be removed by an accidental tap; exercises and cardio intervals still have a ✕.

**Look:** mobile-first single column, exercise cards that ease to their new height (220 ms) when they open or close, a set collapses or reopens, or drops and details come and go (`AutoHeight`: a ResizeObserver on the content, animated with the Web Animations API; off with reduced motion), blue buttons only for the expected next step (**Start set**, **+ Interval**, **+ New workout**; **Done** and **End workout** are plain), CSS custom properties for theming, automatic dark mode (`prefers-color-scheme`, with the browser/status-bar `theme-color` matching the page in each scheme), the system font stack, 44 px touch targets (36 px for small text buttons such as **+ drop**), numeric keyboards (`inputmode="numeric"` / `"decimal"`), small inline SVG line icons (back, options, close, info, settings, plus) rather than text symbols, and no external fonts or CDNs so everything works offline. Entered numbers are bold; placeholders (often the previous set's value) are regular weight in the muted colour, which is readable (≥ 4.5:1) but clearly not an entry.

**Accessibility:**

- Every screen has one `h1` in a shared header (`PageHeader`). On arriving at a screen, if the old screen took focus with it, focus moves to the new `h1` so screen readers announce it, and the document title names the screen ("Settings · Weights").
- Menus (workout ⋯ and the set long-press menu) follow the ARIA menu pattern: focus moves into the menu, Up / Down / Home / End move between items, Escape closes it and returns focus to the button that opened it, and a press outside or tabbing away closes it.
- Two-way choices (exercise type, default unit) are native radio buttons styled as a segmented control, so arrow keys work. When a new type replaces the exercise card, focus stays on the toggle.
- Autosave status is visible but not announced on every save; only a failed save is announced (a `role="status"` region).
- Inputs show a 2 px focus ring; other controls a 3 px outline (`:focus-visible`). Forced-colours mode keeps selected and bordered elements visible. "Loading…" only appears if loading takes more than 400 ms, so quick loads don't flash.

## 6. Offline & updates

- The service worker precaches the built assets (HTML, JS, CSS, icons, manifest). The app makes no runtime network calls.
- `registerType: 'prompt'`: when a new SW is found, show an "Update available, reload" banner. Workbox checks for updates on navigation; also check when the app comes back into focus.
- **Cloudflare:** serotonin.ai sits behind Cloudflare, which caches static files by extension at the edge for 4 hours (`.js` is cached; HTML is not), and caches 404s too. A service worker named `sw.js` would therefore reach installed apps up to 4 hours late. Instead the worker is served as `sw.mjs` (Workbox writes `sw.js`; `scripts/rename-sw.mjs` renames it after the build), which Cloudflare doesn't cache by default; the Workbox runtime and app assets have hashed names, so caching them is harmless. Check `cf-cache-status` for `/weights/sw.mjs` after the first deploy; if it shows HIT, add a Cloudflare cache rule bypassing `/weights/sw.mjs`. Also never request a new asset URL before GitHub Pages has published it (about 50 s after the push), or Cloudflare will cache the 404.
- Web app manifest: name, icons (192/512 + maskable), `display: standalone`, theme colour. Add iOS meta tags (`apple-touch-icon`, `apple-mobile-web-app-capable`).

## 7. Project layout

```
weights/
  index.html
  vite.config.ts
  public/icons/…
  src/
    main.tsx           # render <App/>, SW registration
    pwa.ts             # registerSW, update checks (start, foreground, hourly), applyUpdate
    app.tsx            # top-level layout + route switch
    router.ts          # hash router (a signal holding the current route)
    backup/
      file.ts          # backup file: write, check, restore (merge)
      spaces.ts        # DigitalOcean Spaces client (signed put, get, list)
      backup.ts        # connection, automatic backups, status signals
    db/
      schema.ts        # openDB + migrations
      workouts.ts      # CRUD, list by date, last use of an exercise, previous workout
      names.ts         # exerciseNames cache
      persist.ts       # navigator.storage.persist() on first save
    model/
      edit.ts          # immutable draft edits; removals return restore() for Undo
      types.ts         # persisted model
      draft.ts         # editor draft (string fields, row ids) + factories
      validate.ts      # draft ↔ persistable, name normalisation
      parse.ts         # reps/amount/duration parsing and formatting
      time.ts          # local date/time, elapsed time
      endWindow.ts     # End / Resume and the 10-minute window
      setTiming.ts     # set duration and rest from the set timestamps
      defaults.ts      # pre-filled weight and unit for a new set / exercise
      format.ts        # day/month labels, time range, one-line summary, month grouping
    state/
      editor.ts        # draft signal + debounced, serialised autosave; flush on hide/leave
      settings.ts      # settings signal (default unit, weight steps), saved in localStorage
    ui/                # Preact components
      BackupSettings.tsx # the Backup section of Settings
      LocationField.tsx # picks a location; swaps a new workout's copied exercises
      ExerciseItem.tsx # picks the card by type; name-based type default
      CardioCard.tsx
      TypeToggle.tsx
      History.tsx
      WorkoutPage.tsx  # loads the workout, or starts a new one from the last one's exercises
      Editor.tsx       # header with ⋯ menu (Delete…), date and time, exercise cards, End / Resume
      ExerciseCard.tsx
      Combobox.tsx     # name field + suggestions (filterNames.ts in model/)
      Toast.tsx        # undo + update banner (store in toastStore.ts)
      ConfirmDialog.tsx # <dialog>-based confirm for deleting a workout
      Settings.tsx     # #/settings
      PageHeader.tsx   # back link, h1 (focused on arrival), actions; sets the document title
      Menu.tsx         # popup menu (ARIA menu pattern), used by the workout and set menus
      Segmented.tsx    # segmented control built from native radios
      Icon.tsx         # inline SVG line icons
    dev/
      seed.ts          # dev-only seedWorkouts(n) / clearWorkouts() in the console
    db/instance.ts     # single shared DB connection
    styles/
      base.css  components.css
  tests/
    unit/…  e2e/…
  deploy.sh            # build + copy into ../mlohbihler.github.io/weights + push
  scripts/
    icon.svg, make-icons.sh   # app icon source → public/icons/*.png
    rename-sw.mjs             # dist/sw.js → dist/sw.mjs after the build
  .github/workflows/ci.yml
```

## 8. Milestones

1. **Scaffold:** Vite + TS + Preact + ESLint/Prettier + Vitest, `base` path, a placeholder page deployed with `deploy.sh`. _Done when:_ `https://serotonin.ai/weights/` loads on a phone.
2. **Data layer:** types, IndexedDB schema, workout CRUD, names cache, validation and parsers, with unit tests (`fake-indexeddb`).
3. **History screen:** paged list with infinite scroll, empty state, new workout, delete with confirmation. ✅ Done; `#/workout/new` and the workout body are placeholders until milestone 4.
4. **Editor (weights):** exercise cards, sets and segments, autosave pipeline, saved indicator, End/Resume with the 10-minute window (unit-test the window logic with an injected clock). ✅ Done. Interim until later milestones: exercise names use a native `<datalist>` (custom combo box in M6), cardio exercises show read-only (M5), and the default unit for never-used exercises is fixed at kg (setting in M8).
5. **Editor (cardio):** intervals, duration parsing, type toggle. ✅ Done. Weights/Cardio toggle shows only while nothing is entered; a known name sets the type unless the user picked it. Durations display as `m:ss`; since phone keypads lack `:`, digits alone are minutes or, from three digits, m:ss (see the editor above).
6. **Combo box:** filtering, recency sort, pre-filling defaults. ✅ Done. Opens on focus with the most recent names; prefix matches first, then names containing the text; match highlighted; each option shows its unit or "cardio". Picking applies the type at once and closes the keyboard.
7. **PWA:** manifest, icons, service worker, update banner. _Done when:_ an installed app works in airplane mode and picks up a new deploy. ✅ Done locally (offline load with the server stopped, and the update banner switching to a new build, both checked). Still to confirm on the live site: that Cloudflare doesn't edge-cache `sw.mjs`.
8. **Polish:** styling, dark mode, accessibility pass, settings screen. ✅ Done. Settings (default unit, weight step per unit, version) behind a gear on the workout list; the version moved there from the list's footer. Accessibility and styling as described under **Look** and **Accessibility** in section 5. Also fixed: cardio interval rows had their ✕ wrapped onto a second line.
9. **E2E:** Playwright tests for create → reload → data still there, deleting a workout (cancel and confirm), row delete/undo, and offline load.

Milestones 1–4 give a usable weights log. Cardio, the combo box and the PWA layer build on top.

## 9. Decisions

1. **Hosting:** `serotonin.ai/weights/`, copied into the `mlohbihler.github.io` repo by `deploy.sh`, like bothub and portfolio. Source in a separate `weights` repo.
2. **Cardio metrics:** "level" only for now.
3. **Export/import:** not in v1. Added later as backups to a DigitalOcean Space, uploaded straight from the browser with a key the user enters, to avoid running a server.
4. **Multiple workouts per date:** allowed. Each workout records a start time (used for ordering) and an optional end time.
5. **Ending a workout:** an End button records the end time. It can be undone with Resume for 10 minutes.
6. **UI framework:** Preact with signals. No component library; the combo box is written in-house.
7. **Set timing:** **Start set** records each set's start; the first reps entry records its end (weight changes don't). Shown only under a set's details, and used for set duration and rest times. Cardio intervals have no timestamps.
8. **Deleting workouts:** needs confirmation and is permanent; workouts are expected to pile up over years, so the history is paged.
9. **Weight defaults:** first set = heaviest weight from the last workout with the exercise; later sets = lowest weight of the previous set. The unit defaults to the one used last time. A new drop starts at 3 reps, which is a setting.
10. **New workouts:** start with the exercises of the last workout at the same location, in the order they were started, on the assumption that the workout will be the same. Copies are saved with the workout once something is entered, even if unused.

## 10. Later

- More cardio metrics (speed, incline, distance).
- Timing metrics beyond each set's details: average rest per exercise or workout, a live rest timer since the last set ended.
