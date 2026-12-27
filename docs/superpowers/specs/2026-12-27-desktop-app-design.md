# Added Time Desktop: Design v1.4 (approved; schema revised after the phase 1 review)

Schema: [`2026-12-27-desktop-app-schema.sql`](2026-12-27-desktop-app-schema.sql)

## Intent

One private, local Mac app where a working referee records assignments, writes match reports, knows what is owed and what is deductible, and sees how they moved on the pitch.

**Goals:** everything filters together; reports hold up later; tax totals trace back to a row; imports never freeze the window.
**Non-goals:** multi-user, cloud sync, Windows or iOS builds, App Store distribution, filing taxes, sending email or submitting reports without the user (the app opens an email draft with the PDF attached; the user sends it).
**It fails if:** match entry is slower than a spreadsheet, a total cannot be explained, or a heatmap looks precise when its calibration was a guess.

## Approaches

The stack was set by the request (Tauri v2, React, local SQLite). The open choices:

| Choice | Picked | Alternative and why not |
|---|---|---|
| SQL access | `plugin-sql`, plus one Rust command for transactions | `plugin-sql` alone: it runs each call on a connection pool, so `BEGIN` and `COMMIT` from JS can land on different connections |
| Pitch mapping | Least-squares rigid fit to a rectangle | Four-point homography: always fits perfectly, so it hides a misplaced corner by warping the pitch |
| Heatmap | Custom time-weighted KDE in a Web Worker | `simpleheat`: counts points, not seconds, and halves cannot share a scale |
| State | TanStack Query for data, Zustand for the filter bar | Zustand for both: means hand-written cache invalidation |

## 1. Project structure

The app lives in `desktop/`, leaving the root free for the README, the privacy policy and the watch app.

```
desktop/
  package.json  vite.config.ts  tsconfig.json  components.json  index.html
  src/
    main.tsx  app/            shell, sidebar, routes, persistent filter bar
    db/                       client.ts, batch.ts, one query file per area
    domain/                   pure TypeScript, unit tested, no React or Tauri imports
      tax/  fees/  reports/  filters/  telemetry/  pitch/
    workers/                  heatmap.worker.ts
    features/                 dashboard/ matches/ finances/ pitch/ integrations/ settings/
    components/ui/            shadcn/ui
  src-tauri/
    Cargo.toml  build.rs  tauri.conf.json  icons/
    capabilities/default.json
    migrations/0001_init.sql
    src/  main.rs  lib.rs  db.rs  strava.rs  secrets.rs
```

Rust holds only: migration registration, `db_batch` (run a list of statements in one transaction), the Strava loopback listener, and Keychain get/set.

### Cargo.toml

Versions are the newest stable releases as of 12/27/2026. Tauri 3 is in alpha, so `2` is pinned deliberately.

```toml
[build-dependencies]
tauri-build = { version = "2.8", features = [] }

[dependencies]
tauri = { version = "2.13", features = ["protocol-asset"] }
tauri-plugin-sql = { version = "2.7", features = ["sqlite"] }
tauri-plugin-fs = "2.8"
tauri-plugin-dialog = "2.9"
tauri-plugin-http = "2.10"
tauri-plugin-opener = "2.7"
sqlx = { version = "0.9.1", default-features = false, features = ["sqlite"] }  # must match plugin-sql
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["net", "io-util", "time"] }
keyring = "4"          # feature flags for the macOS Keychain to be confirmed at scaffold
```

### package.json

| Purpose | Packages |
|---|---|
| Tauri | `@tauri-apps/api` 2.13, `plugin-sql` 2.7, `plugin-fs` 2.8, `plugin-dialog` 2.9, `plugin-http` 2.10, `plugin-opener` 2.7 |
| UI | `react` 19, `react-dom` 19, `react-router` 8, `tailwindcss` 4, `lucide-react`, shadcn/ui (copied into the repo) |
| State and forms | `zustand` 5, `@tanstack/react-query` 5, `@tanstack/react-table` 9, `react-hook-form` 7, `zod` 4 |
| Charts and map | `recharts` 3, `leaflet` 1.9 |
| Import and export | `fit-file-parser` 7 (GPX and TCX are read by the webview's own XML parser; six hours of points are quick enough without a worker), `write-excel-file` 4 |
| Dev | `@tauri-apps/cli` 2.13, `vite` 8, `@vitejs/plugin-react` 6, `@tailwindcss/vite` 4, `typescript` 7, `vitest` 5 |

`write-excel-file` replaces the usual `exceljs`, whose last release was in 2024.

### capabilities/default.json

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "default",
  "windows": ["main"],
  "permissions": [
    "core:default",
    "sql:default",
    "sql:allow-execute",
    "dialog:default",
    "fs:allow-exists", "fs:allow-mkdir", "fs:allow-stat",
    "fs:allow-read-file", "fs:allow-read-text-file",
    "fs:allow-write-file", "fs:allow-write-text-file",
    "fs:allow-copy-file", "fs:allow-remove",
    { "identifier": "fs:scope",
      "allow": [{ "path": "$APPDATA" }, { "path": "$APPDATA/**/*" }] },
    { "identifier": "http:default",
      "allow": [{ "url": "https://www.strava.com/*" }, { "url": "https://v3.api.strava.com/*" }] },
    { "identifier": "opener:allow-open-url",
      "allow": [{ "url": "https://www.strava.com/*" }] }
  ]
}
```

Files outside the app folder become readable only when picked in a dialog or dropped on the window. In `tauri.conf.json`: `plugins.sql.preload` lists `sqlite:addedtime.db`, and nothing else. Receipts are not shown inside the app: Rust picks, copies, opens and deletes them, and the page can only name a copy in `receipts/`.

## 2. Database

35 tables. The decisions worth checking:

- **Mileage rates are stored by date, not tax year.** The IRS raised the 2026 business rate from 72.5 to 76 cents on July 1, so a per-year rate would misstate the second half of 2026. A trip with no rate shows as "rate missing", never as $0.00.
- **Income counts in the year it was paid** (cash basis), using `paid_on`. An unpaid fee that is written off drops out of receivables but is not a deduction, because it was never income.
- **W-2 Social Security wages are an input.** They use up the Social Security cap ($184,500.00 for 2026, $192,300.00 for 2027) before self-employment income does.
- **Fees are separate rows from matches,** so travel pay and cancellation fees fit. One deposit covering several games shares a `payout_ref`.
- **One drive can serve several matches,** so a tournament day is not counted three times.
- **Misconduct codes are editable data.** The seeds follow your list, but published US sheets differ (`DR` for delay, and newer ones use `PO` instead of `PI`). A code cannot be saved against the wrong card colour.
- **Final reports are versioned** (1.0, 1.1 and so on). Each version is stored whole and never changed; the changelog is worked out from them. Sample: `sample-report/`.
- **Reports keep a copy of their template,** so editing a template never changes a filed report.
- **A fee can be partly paid** while pending or disputed. What was received counts as income.
- **Lists that may grow are checked by the app, not the schema,** because changing a schema rule later means rebuilding the table, which would delete linked records.
- **Automatic tags are computed.** "Red Card Issued" comes from the events and cannot drift. `tags` holds only your own labels.
- **Strava secrets live in the macOS Keychain,** never in the database or a backup.

Binding rules for the code: booleans go in as 0/1 (the plugin would send `true` as text, which the strict tables reject). Telemetry goes in as one JSON parameter through `json_each`, a single atomic statement.

### Tax estimate

```
gross      = sum of paid_cents where taxable and paid_on is in the year
net        = gross - mileage deduction - expense deductions
se_base    = net x 0.9235              (no SE tax if se_base < $400.00)
ss_part    = min(se_base, max(0, wage base - W-2 SS wages)) x 12.4%
medicare   = se_base x 2.9%
se_tax     = ss_part + medicare
```

Quarterly reserves use the IRS income periods (Jan to Mar, Apr to May, Jun to Aug, Sep to Dec), each computed on year-to-date figures minus what was already reserved. The 0.9% Additional Medicare Tax is not modelled. This is a planning estimate, not tax advice. Two questions for a tax preparer: whether drives from home count as business miles or commuting, and whether tournament meals meet the overnight-travel rule.

## 3. From GPS to heatmap

**Step 1: to flat metres.** With origin (φ₀, λ₀) at the mean of the four corners, angles in radians, R = 6,371,008.8 m:

```
E = R · cos(φ₀) · (λ − λ₀)        N = R · (φ − φ₀)
```

At pitch size the curvature error is negligible. **Distance, speed and sprints are computed here, in metres, and never from pitch coordinates.**

**Step 2: calibrate.** The user drags corners A(0,0), B(L,0), C(L,W), D(0,W) in order.

```
L = (|AB| + |DC|) / 2             W = (|BC| + |AD|) / 2
pᵢ = corner i − mean of corners   tᵢ = (±L/2, ±W/2)
θ  = atan2( Σ(pᵢₓ tᵢᵧ − pᵢᵧ tᵢₓ),  Σ(pᵢₓ tᵢₓ + pᵢᵧ tᵢᵧ) )
rms = sqrt( mean |Rot(θ)·pᵢ − tᵢ|² )
```

Solve twice, once with N negated, and keep the smaller rms. This handles corners placed clockwise or counterclockwise. Warn above 3 m rms, refuse above 10 m.

**Step 3: to the pitch.** For each GPS point p relative to the corner mean:

```
(x, y) = Rot(θ)·p + (L/2, W/2)    in metres on the real pitch
(u, v) = (x/L, y/W)               normalised; 0 to 1 is in play
draw at (105·u, 68·v)             the standard pitch graphic
```

**Step 4: clean and weight.** Drop fixes that imply more than 10 m/s. Weight each point by the seconds until the next one, capped at 5 s, because watches using smart recording save points at uneven intervals. Keep points up to 5 m outside the lines, since assistants work there.

**Step 5: density.** On a 1 m grid padded by 12 m, split each weight across the four nearest cells, then blur horizontally and vertically with

```
k(d) = exp(−d² / 2σ²) / Σ exp(−j² / 2σ²)      σ = 3 m (slider 2 to 6)
```

Each cell then holds seconds per square metre. Colour tops out at the 98th percentile. First and second half share one scale when compared. The grid is drawn to a canvas under the SVG pitch lines.

**Finding half time.** Mark each second active if speed is over 1 m/s and the point is on the pitch. Using prefix sums in 10 s steps, choose kickoff, half lengths (nominal to +8 min) and break (5 to 25 min) that maximise activity inside the halves and inactivity outside. It is always shown as a suggestion with sliders.

**Automatic alignment is a starting guess only.** The usual trick, finding the track's main axis, assumes the player runs along the pitch. A centre referee runs the diagonal, and an assistant covers half of one touchline. So the app offers a rough rectangle marked "estimated", and you set the corners once per field; every later match there reuses it.

### What was checked

Run as throwaway scripts, on simulated tracks rather than real recordings:

| Check | Result |
|---|---|
| Schema loads in SQLite 3.55; foreign keys and integrity | Clean |
| 9 kinds of invalid write (wrong-colour code, paid without a date, etc.) | All rejected |
| 7,200 telemetry points (a 2-hour recording) | Stored in 15 ms, in memory |
| Perfect corners, either direction | Under 1 mm error |
| Corners each off by about 2 m | 0.6 to 1.3 m typical error, 1.5 m worst |
| Two corners swapped | 49 m rms, caught |
| Main-axis alignment on a diagonal patrol | 31° wrong |
| Heatmap total against time on pitch | Equal |
| Half-time detection, 6 simulated matches | Mostly under 1 min off, worst 2 min 13 s |

## Strava

There is no connection to Strava's API, against the first plan. Its API Policy (June 1, 2026, read December 27, 2026) allows keeping data for 7 days at most (6.2), and does not allow storing geographic information (5.7) or analysing it (5.4). A heatmap of a saved recording is all three. It also needs a paid subscription.

Section 6.6 says that everyone may export their own data, so the app reads that export instead: a ZIP with each activity as FIT, GPX or TCX, some of them in gzip. Only the list at the end of the ZIP and the watch files are read, so photos in it cost nothing. Recordings that did not run through a match are left out, and counted.

## Backup

One file per backup, holding a consistent copy of the database, a CSV of each table, receipts and workout files, with an optional password. Saved automatically and on demand to this Mac, iCloud Drive, Google Drive or any folder, as ordinary files that Apple or Google syncs. There is no account and no server, and the live database never leaves the Mac. Import replaces everything after setting the current data aside, and can be undone. Details: `docs/superpowers/plans/2026-12-27-phase-2a-backup-import.md`.

## Decided after phase 2B

- **Updates:** signed releases on GitHub, described in `desktop/README.md`. The app backs up before it installs one.
- **Mapbox:** for the pitch corners (heatmaps) only. The owner's own key goes in the Keychain. It was also planned for mileage, but its Product Terms (October 20, 2026, section 2.10.1) do not allow storing any result of a Navigation API, and a mileage log has to be stored. Round trips are typed in once per venue, or looked up with openrouteservice. For the corners, section 1.6 allows tracing pure satellite imagery for non-commercial use, so the style is `satellite-v9`. Section 2.8.1 limits keeping map content, so no picture is written to disk, and 1.9 allows requests only when somebody uses the map, so none is fetched ahead. The credits asked for in 1.4 are under the picture.
- **New fields:** a notice when a field used by a match has no GPS reference points, linking to where they are set. (`pitch_calibrations` holds the four corners.)

- **Registrations:** one entry per association, with its own dates, and requirements (such as a background check) that can count towards several. The dashboard lists what is due within 60 days, and a match warns when the registration its league needs will have expired. Renewing keeps the old period as history. Dates are typed in, and reminders stay inside the app. A certificate can be attached to either, and the fee recorded as an expense.

- **Weather:** conditions logged for played matches, a forecast for coming ones. From Open-Meteo, whose free service allows this personal, ad-free use. A venue's location comes from the US Census address finder, or is pasted from Apple Maps, whose terms limit saving what a search returns. Looked-up weather goes into the report only when asked to.
- **Finances:** a fee starts from the most specific pay rate, the assigner and the league's payment delay. A part payment stays on its own date when the rest arrives, since the two may fall in different tax years. A date after the last mileage rate uses that rate, with a notice; only a date before the first one has none. An expense keeps the deductible share its category had when it was chosen.
- **Distances:** openrouteservice, with the owner's own key in the Keychain. Its terms (account.heigit.org/info/tos, read December 27, 2026) license results under CC BY-SA 4.0, so they can be saved, and ask for the credit shown in the form. They also ask for no personal data, so home is rounded to about 100 yards. One request covers there and back. Only on a button press.
- **Commuting:** IRS Publication 463 treats drives from home to a temporary place of work in your own metropolitan area as commuting, unless you have a regular place of work in the same trade. So one switch leaves all drives out of the estimate, and each drive has its own.
- **Schedule C:** on the 2026 form, other expenses are line 27b.

- **Insights:** calculated in the app first, then questions answered by Apple's on-device model. No outside AI for now.
- **What counts as standing out:** at least 10 matches on each side, a fifth or more apart, and 4 standard errors apart. Simulated seasons with no real differences decided the 4: at 3, up to 40% of them showed a false one; at 4, at most 7%.
- **Questions:** the model only fills in search settings, from choices the app gives it. It never sees the matches or supplies a number, and the page says what was counted. `swift/model.swift` is compiled by `build.rs` and FoundationModels is linked weakly, so the app still opens on macOS 13. The Mac build checks that.
- **Order:** registrations, venue locations with weather, finances, insights.

- **Heatmaps, as built:** corners can be placed in any order, since the app sorts them around the pitch, so solving twice (step 2) is not needed. The grid is padded by 6 m, not 12, and the blur is fixed at 3 m, because a slider would change how the same match looks without telling more. It takes about 60 ms a match, so there is no worker. A starting rectangle is only saved once a corner was moved, so there is no "estimated" calibration. Season figures are remembered while the app is open, and `match_metrics` stays unused.
- **Half time, as built:** found from movement alone, in 20 s steps, with the line between active and not set by the recording itself. Without a clear break it falls back to the kickoff time and the length of the halves, and says so.

## Build order

1. Scaffold and SQLite
2. Backup and import (2A), then matches and reports (2B)
3. Finances and taxes
4. File import
5. Heatmaps and charts
6. Strava, from its export file

All six are built.

Each phase ends with something usable and its own tests. The cloud environment can run the interface, the tests and Rust checks, but a Mac `.app` has to be built on a Mac.

## Left to the builder

Visual styling within the dark, high-contrast direction; chart selection; form layout; map imagery provider for the corner tool (terms to be checked).
