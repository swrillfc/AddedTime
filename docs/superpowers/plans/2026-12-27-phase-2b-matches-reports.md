# Phase 2B: Matches and Reports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Log assignments with venue, crew and result, record cards, goals and other events, produce a versioned match report from a customizable template, email it as a PDF, and filter all of it from one bar.

**Architecture:** Rules live in `src/domain/` as plain functions; SQL lives in `src/db/`; screens only combine them. Every list, count and later every total goes through one `matchWhere` function, so they always agree with the filter bar.

**Tech Stack:** Phase 1 stack plus `zustand` 5 for the filter bar, `pdfmake` 0.3 for the report PDF, and `objc2-app-kit` 0.3 (macOS only) for email drafts.

**Spec:** `docs/superpowers/specs/2026-12-27-desktop-app-design.md` and `desktop/src-tauri/migrations/0001_init.sql`

## Global Constraints

- Phase 2A ships first. No real matches before backup works.
- **One schema change:** `0002_report_versions.sql` (Task 5), which only adds. `SCHEMA_VERSION` becomes 2.
- `src/domain/` imports neither React nor Tauri. All writes go through `db.batch`.
- The database does not check growing lists, so `src/domain/matches/values.ts` does: statuses `scheduled, completed, cancelled, postponed, abandoned, suspended, forfeit`; surfaces `grass, turf, indoor, other`.
- Dates show as MM/DD/YYYY in tables and are written out in reports. Times are the match's local time.
- No new permissions. PDF saving and email drafts are Rust commands.
- The report looks like `docs/superpowers/specs/sample-report/`. Black on white, Liberation Sans (free to bundle, same letter widths as Arial).
- Speed of entry is a goal: a typical assignment must be loggable with the keyboard alone.
- No em dashes in interface text. Commits end with the session's attribution lines.

## Decisions (my calls; say if any is wrong)

| Topic | Decision |
|---|---|
| Second caution | Saved as two entries: the second yellow with its own reason, and a red `2CT` linked to the first yellow. The app offers this when the same player gets a second yellow. |
| Score and goals disagree | A warning, never a block. Many leagues do not record scorers. |
| Reports | One PDF layout for opening, saving, printing (from Preview) and emailing, plus copy as text. |
| Versions | "Mark final" makes version 1.0. Editing afterwards is allowed; "Issue corrected version" makes 1.1, then 1.2. Drafts are not logged. |
| Corrections | A one-line reason is required. The app lists what changed, old and new. "Show changes in the PDF" is on by default. |
| Old versions | Never altered, and their PDFs can be made again at any time. |
| Email | Opens a draft in the Mac's mail app with the PDF attached. The app never sends. Final versions only. |
| Email text | Names the match, never players: a wrong address should not expose a minor beyond the attachment. |
| Missing required items | Block "Mark final", not saving a draft. |
| Duplicate assignment | Same date, time and field as another match: a warning. |

## Not in This Plan

Fees and payment filters (phase 3), match workouts and half times (phases 4 and 5), sending email or submitting reports without the user, importing schedules from ArbiterSports or similar.

## Review Focus

1. A match on a clock-change weekend, or entered while travelling: the kickoff shown must be the one typed (Task 1).
2. Player number "00" and "07": kept as typed, and "7" is not "07" (Task 4).
3. Deleting a venue, field, crew member or match with history: refused or spelled out, never silent (Tasks 2 and 3).
4. A league renamed, or a template edited, after a report is final: neither counts as a change to the report (Task 6).
5. A filter that hides everything: says so and offers "Clear filters", rather than looking like lost data (Task 9).

---

### Task 1: Shared groundwork

**Files:** Create `src/domain/time.ts`, `src/domain/matches/values.ts`, `src/components/form/Field.tsx`, with tests. Modify `src-tauri/src/db.rs`, `src/db/testDb.ts`, `src/features/settings/TaxonomyDialog.tsx`.

**Interfaces:**
- Produces:

```ts
export function toInstant(date: string, time: string, timeZone: string): number      // local to UTC ms
export function toLocal(instant: number, timeZone: string): { date: string; time: string }
export function formatDate(date: string): string          // "09/12/2026"
export function formatDateLong(date: string): string      // "September 12, 2026"
export function formatTime(instant: number, timeZone: string): string   // "2:30 PM"
export function Field(props: { label: string; error?: string; required?: boolean; children: (a11y: { id: string } & AriaProps) => ReactNode }): JSX.Element
export function focusFirstError(form: HTMLFormElement): void
```

- [ ] **Step 1: Write the failing tests**

```ts
test.each([
  ['2026-09-12', '14:30', 'America/New_York', '2026-09-12T18:30:00Z'],
  ['2026-12-12', '14:30', 'America/New_York', '2026-12-12T19:30:00Z'],
  ['2026-11-01', '09:00', 'America/New_York', '2026-11-01T14:00:00Z'],   // the day clocks go back
  ['2026-03-08', '09:00', 'America/New_York', '2026-03-08T13:00:00Z'],   // the day they go forward
  ['2026-07-04', '08:00', 'America/Phoenix', '2026-07-04T15:00:00Z'],
])('%s %s in %s', (d, t, z, iso) => {
  expect(toInstant(d, t, z)).toBe(Date.parse(iso)); expect(toLocal(Date.parse(iso), z)).toEqual({ date: d, time: t })
})
```

Rust and the test double: `ref_to_a_statement_that_changed_nothing_is_refused` (an `UPDATE` matching no rows, then `$ref` to it: error `statement 1, param 0: $ref names a statement that added no row`). Settings: after a failed save, focus is on the first field with an error.

- [ ] **Step 2: Run both suites.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use `Intl.DateTimeFormat` offsets, computed twice so clock changes settle; no date library. Move the Settings dialog's field layout into `Field`.
- [ ] **Step 4: Run both suites.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add time and form groundwork".

---

### Task 2: Venues and fields

**Files:** Create `src/domain/venues.ts`, `src/db/venues.ts`, `src/features/venues/VenuesPage.tsx`, `VenueDialog.tsx`, with tests. Add "Venues" to the Settings list.

**Interfaces:**

```ts
export type FieldRow = { id?: number; name: string; surface: Surface }
export type Venue = { id: number; name: string; address: string | null; round_trip_miles: number | null; notes: string | null; archived: 0 | 1; fields: Required<FieldRow>[] }
export type VenueDraft = { name: string; address: string; roundTripMiles: string; notes: string; fields: FieldRow[] }
export function validateVenue(draft: VenueDraft, others: Venue[], id?: number): Checked<VenueValues>
export function listVenues(db: Db, opts?: { includeArchived?: boolean }): Promise<Venue[]>
export function saveVenue(db: Db, draft: VenueDraft, id?: number): Promise<Checked<VenueValues>>
export function deleteVenue(db: Db, id: number): Promise<{ deleted: boolean; usedBy: number }>
```

`Checked<T>` is `{ ok: true; values: T } | { ok: false; errors: Record<string, string> }`, in `src/domain/checked.ts`, and is reused by every later form.

- [ ] **Step 1: Write the failing tests:** a venue saves with two fields in one batch; a new venue starts with one field named "Main"; duplicate names (any case) are refused for venues and for fields within one venue; miles accept `42.5`, refuse `abc` and `-1`; removing a field used by a match is refused with "Used by 1 match"; renaming a field keeps its id; deleting a used venue offers Archive.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add venues and fields".

---

### Task 3: Matches and crew

**Files:** Create `src/domain/matches/match.ts`, `src/db/matches.ts`, `src/db/officials.ts`, `src/features/matches/MatchListPage.tsx`, `MatchPage.tsx`, `MatchForm.tsx`, `CrewEditor.tsx`, with tests. Modify `App.tsx` (`/matches`, `/matches/new`, `/matches/:id`).

**Interfaces:**

```ts
export type MatchDraft = { externalRef: string; status: MatchStatus; date: string; time: string; timeZone: string
  leagueId: string; assignerId: string; ageGroupId: string; myRoleId: string; fieldId: string; surface: string
  home: string; away: string; halfMinutes: string; score: Record<'ht' | 'ft' | 'et' | 'pk', { home: string; away: string }>
  weather: string; temperatureF: string; fieldConditions: string; stoppageReason: string; stoppedMinute: string; notes: string
  tagIds: number[]; crew: { officialId?: number; name: string; email: string; roleId: string }[] }
export function validateMatch(draft: MatchDraft): Checked<MatchValues>
export function matchWarnings(values: MatchValues, context: { sameSlot: number; homeGoals: number; awayGoals: number }): string[]
export type MatchListItem = { id: number; date: string; kickoffAt: number | null; timeZone: string; home: string; away: string
  league: string | null; ageGroup: string | null; role: string; venue: string | null; field: string | null
  status: MatchStatus; ftHome: number | null; ftAway: number | null; yellows: number; reds: number; reportStatus: ReportStatus | null }
export function saveMatch(db: Db, draft: MatchDraft, id?: number): Promise<Checked<MatchValues> & { id?: number }>
export function getMatch(db: Db, id: number): Promise<MatchDraft | null>
export function deleteMatch(db: Db, id: number): Promise<{ deleted: boolean; fees: number }>
```

Rules: date, your role and both teams are required; time may be blank. A score pair is both or neither. `ft` cannot be below `ht`, nor `et` below `ft`. Penalties cannot be level, and need a level score before them. `abandoned` and `suspended` need a reason. Choosing a league fills its usual assigner, and choosing a field fills its surface, unless the user already set them. A crew name that matches a known official (any case) reuses that person and updates the email if one was typed.

- [ ] **Step 1: Write the failing tests:** one per rule above, with exact messages (`Enter both scores or neither`, `Full time cannot be lower than half time`, `Penalties cannot end level`, `Say why the match stopped`); saving with two new officials writes one batch; a forced failure on the last statement leaves no match and no officials; saving an edit keeps events and report; archived league still shows on an old match; the list sorts newest first with undated times last in the day; "Save and add another" keeps date, league, venue and crew; a match can be entered by keyboard alone; delete names what goes with it ("This also deletes 3 events and 1 report"); a match with fees is not deleted.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** Replace crew and tags as a whole inside the save batch; set `updated_at` on every save. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add matches and crew".

---

### Task 4: Match events

**Files:** Create `src/domain/matches/events.ts`, `src/db/events.ts`, `src/features/matches/EventsPanel.tsx`, `EventDialog.tsx`, with tests.

**Interfaces:**

```ts
export type EventDraft = { type: 'card' | 'goal' | 'substitution' | 'injury' | 'incident'; period: string; minute: string   // "38" or "45+2"
  side: 'home' | 'away' | ''; personName: string; personNumber: string; personKind: PersonKind
  card: 'yellow' | 'red' | ''; codeId: string; goalKind: string; offName: string; offNumber: string; narrative: string }
export function parseMinute(text: string): { minute: number; added: number | null } | null
export function validateEvent(draft: EventDraft, codes: Row[]): Checked<EventValues>
export function firstCaution(events: MatchEvent[], card: EventValues): MatchEvent | null
export function goalTally(events: MatchEvent[]): { home: number; away: number }        // own goals count for the other side
export function saveEvent(db: Db, matchId: number, draft: EventDraft, id?: number, opts?: { secondCautionOf?: number }): Promise<Checked<EventValues>>
```

Rules: a card needs a team, a colour, a code of that colour, and a name or number. A red card asks for a narrative and warns without one. Order is period, minute, added minute, then entry order. Numbers are text. The same player means same side and same number, or same name when neither has a number.

- [ ] **Step 1: Write the failing tests:** `parseMinute` for `38`, `45+2`, `90 + 4`, and null for `abc`, `45+`, `-3`; `7`, `07` and `00` are three different players; a second yellow offers "Second caution for home #7. Also record the red card?" and accepting writes both rows in one batch with the red linked to the first yellow; declining writes only the yellow; deleting the first yellow leaves the red; a red code cannot be picked for a yellow; own goal tally; period penalties are not counted as goals; saving an event updates the match's `updated_at`; archived codes still show on old cards.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add match events".

---

### Task 5: Report rules, text and storage

**Files:** Create `src/domain/reports/definition.ts`, `missing.ts`, `render.ts`, `src/db/reports.ts`, `src-tauri/migrations/0002_report_versions.sql`, with tests. Modify `src-tauri/src/db.rs`, `src/db/types.ts`, `src/domain/taxonomies/definitions.ts` (league field "Send reports to").

```sql
ALTER TABLE leagues ADD COLUMN report_email TEXT;        -- one or more addresses, separated by commas
CREATE TABLE report_versions (                           -- written once, never changed
  id INTEGER PRIMARY KEY,
  report_id INTEGER NOT NULL REFERENCES match_reports(id) ON DELETE CASCADE,
  minor INTEGER NOT NULL CHECK (minor >= 0),             -- shown as 1.<minor>
  finalised_at INTEGER NOT NULL,
  reason TEXT,
  show_changes INTEGER NOT NULL DEFAULT 1 CHECK (show_changes IN (0,1)),
  definition TEXT NOT NULL CHECK (json_valid(definition)),
  facts TEXT NOT NULL CHECK (json_valid(facts)),
  field_values TEXT NOT NULL CHECK (json_valid(field_values)),
  UNIQUE (report_id, minor),
  CHECK (minor = 0 OR length(trim(reason)) > 0)
) STRICT;
CREATE TRIGGER report_versions_are_final BEFORE UPDATE ON report_versions
  BEGIN SELECT RAISE(ABORT, 'a final report version cannot be changed'); END;
CREATE TABLE report_activity (
  id INTEGER PRIMARY KEY,
  version_id INTEGER NOT NULL REFERENCES report_versions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                                    -- email_drafted, pdf_saved, submitted
  detail TEXT,                                           -- the addresses, for email_drafted
  at INTEGER NOT NULL
) STRICT;
CREATE INDEX report_activity_version ON report_activity(version_id);
```

**Interfaces:**

```ts
export type Requirement = 'kickoff' | 'venue' | 'half_time_score' | 'final_score' | 'full_crew' | 'crew_emails'
  | 'weather' | 'player_names_on_cards' | 'red_card_narratives' | 'yellow_card_narratives' | 'injury_narratives'
export type ReportField = { id: string; label: string; required: boolean } & (
  | { kind: 'text' | 'long_text' | 'number' | 'yes_no' } | { kind: 'choice'; options: string[] })
export type ReportDefinition = { version: 1; requires: Requirement[]; sections: { id: string; title: string; fields: ReportField[] }[] }
export const STANDARD: ReportDefinition      // requires kickoff, venue, final_score, player_names_on_cards, red_card_narratives; one section "Comments"
export function pickTemplate(templates: Template[], match: { leagueId: number | null; ageGroupId: number | null }): Template | null
export type Named = { id: number; name: string }          // every looked-up name keeps its id
export type MatchFacts                                     // one match, fully looked up, from getMatchFacts(db, id)
export type ReportContent = { definition: ReportDefinition; facts: MatchFacts; values: Record<string, string> }
export type Missing = { where: 'match' | 'events' | 'report'; text: string }
export function missingItems(content: ReportContent): Missing[]
export function renderText(content: ReportContent): string
export function startReport(db: Db, matchId: number): Promise<number>
export function saveReport(db: Db, reportId: number, values: Record<string, string>): Promise<void>
```

`pickTemplate` prefers league and age group, then league, then age group, then a template for any match, then `STANDARD`.

Report order, in text and PDF: score, match facts, officials, goals, cautions and send-offs, a write-up per send-off, injuries and incidents, template sections. A caution's narrative follows its table when there is one. Officials and cautions always appear, with "None" when empty; "Injuries and incidents" says "None reported."; goals are left out when none were recorded.

- [ ] **Step 1: Write the failing tests:** template choice for each of the five cases; each requirement produces its message and clears when met ("Red card for home #7 needs a narrative"); a cancelled match needs no score; `renderText` equals a complete expected text for one match with a caution, a second caution, two goals and an abandoned half; the report keeps its copy after the template changes; unknown requirement names in stored JSON are ignored; updating a stored version is refused by the database; a version 1 database with a league and match migrates to 2 with both intact.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run both suites.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add report rules and version storage".

---

### Task 6: Versions and changelog

**Files:** Create `src/domain/reports/changes.ts`, `src/db/reportVersions.ts`, with tests.

**Interfaces:**

```ts
export type Change = { item: string; before: string | null; after: string | null }     // null: added or removed
export function diffReports(before: ReportContent, after: ReportContent): Change[]
export type Version = { id: number; label: string; finalisedAt: number; reason: string | null; showChanges: boolean
  content: ReportContent; changes: Change[]; activity: { kind: string; detail: string | null; at: number }[] }
export function listVersions(db: Db, reportId: number): Promise<Version[]>              // newest first
export function pendingChanges(db: Db, reportId: number): Promise<Change[]>            // now against the newest version
export function finalise(db: Db, reportId: number, opts?: { reason: string; showChanges: boolean }): Promise<Version>
export function logActivity(db: Db, versionId: number, kind: 'email_drafted' | 'pdf_saved' | 'submitted', detail?: string): Promise<void>
```

Rules: events and crew are matched by row id, so an edited card reads as one change, not a removal and an addition. A looked-up name that differs while its id is the same is not a change. Items are written for a person: "Caution, Lakeside United #4, minute 40+2".

- [ ] **Step 1: Write the failing tests:** a corrected card code gives exactly one change with both labels; an added goal has `before: null`; a removed card has `after: null`; score, kickoff, crew and comment edits each give one change; no edits gives an empty list; renaming the league, venue or an official in Settings gives an empty list, while choosing a different league gives one; the first final is 1.0 with no reason; a second needs a reason ("Say why this version was issued") and at least one change ("Nothing has changed since version 1.0"); the eleventh version is 1.10 and sorts above 1.9; version 1.0 still renders exactly as issued after ten corrections; missing required items block both kinds of final.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** Compute changes from the stored content when read; do not store them. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add report versions and changelog".

---

### Task 7: PDF and email draft

**Files:** Create `src/domain/reports/pdf.ts`, `email.ts`, `src/reports/output.ts`, `src-tauri/src/report_output.rs`, `src/assets/fonts/LiberationSans-{Regular,Bold}.ttf` with its licence, and tests. Modify `lib.rs`, `Cargo.toml`.

**Interfaces:**

```ts
export function reportPdf(version: Version, preparedBy: { name: string; role: string }): TDocumentDefinitions
export function reportFileName(version: Version): string   // "Match Report 2026-09-12 Lakeside United vs Ridgeview FC v1.1.pdf"
export function reportEmail(version: Version, preparedBy: { name: string }): { to: string[]; subject: string; body: string }
export function openPdf(version: Version): Promise<void>    // opens in Preview
export function savePdf(version: Version): Promise<boolean>
export function draftEmail(version: Version, email: { to: string[]; subject: string; body: string }): Promise<'opened' | 'noMailApp'>
```

```rust
#[tauri::command] fn open_report_pdf(file_name: String, bytes: Vec<u8>) -> Result<(), String>
#[tauri::command] fn save_report_pdf(file_name: String, bytes: Vec<u8>) -> Result<bool, String>       // save dialog
#[tauri::command] fn draft_report_email(to: Vec<String>, subject: String, body: String, file_name: String, bytes: Vec<u8>) -> Result<EmailResult, String>
```

`to` is the league's "Send reports to", else the assigner's email, else empty. The referee's name comes from Settings, asked for once, before the first final.

```
Subject: Match Report: Lakeside United vs. Ridgeview FC, September 12, 2026 (game 20418)
Subject: Corrected Match Report: ... (for 1.1 and later)

Hello,

Attached is my match report for Lakeside United vs. Ridgeview FC, played September 12, 2026 (Piedmont Youth League, U16 Boys, game 20418).

This is version 1.1 and replaces version 1.0. Reason: I recorded the wrong code on the card.    <- corrected versions only

Alex Sample
Referee
```

On macOS the draft uses `NSSharingService` with `ComposeEmail`: `setRecipients`, `setSubject`, then `performWithItems` with the body and the PDF's file URL, on the main thread, after `canPerformWithItems`. If that says no, or on any other system, return `noMailApp`; the page then offers "Save PDF" and "Copy email text".

PDFs handed to Preview or Mail go in `outbox/` in the data folder. Files older than 7 days are removed at startup, and `outbox/` is never part of a backup.

- [ ] **Step 1: Write the failing tests:** the text extracted from a real generated PDF contains the score, every official, card and narrative; a version 1.1 PDF says "Replaces version 1.0" and lists the change, and omits the list when `showChanges` is off; accented and Polish names (`Muñoz`, `Łukasz`) survive; an ordinary match (3 officials, 3 goals, 4 cards, one narrative) is one page; a 6,000 character narrative flows onto further pages with the footer on each; `/`, `:` and leading dots in team names cannot escape the folder or break the name; the email matches the text above for 1.0 and 1.1, and contains no player name; several addresses are split and bad ones refused; opening a draft logs `email_drafted` with the addresses, `noMailApp` logs nothing; cleanup removes only old files inside `outbox/`.
- [ ] **Step 2: Run both suites.** Expected: FAIL. **Step 3: Implement.** Load pdfmake only when first needed. Set its URL and local access policies to refuse everything. **Step 4: Run both suites, build, and compare the rendered PDF with the sample by eye.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add report PDF and email drafts".

---

### Task 8: Report builder and template editor

**Files:** Create `src/features/reports/ReportPanel.tsx`, `Changelog.tsx`, `EmailDialog.tsx`, `TemplatesPage.tsx`, `TemplateEditor.tsx`, with tests. Add "Report Templates" to Settings.

The match page has three tabs: Details, Events, Report. The Report tab shows the template's fields on the left and the live report text on the right, with missing items above as links to the place that fixes each one.

```
 Report    Final, version 1.1            [Email report] [Open PDF] [Save PDF] [Copy text]

 2 changes since version 1.1                                   [Issue corrected version]
   Final score                      2 : 1    to  2 : 2
   Goal, Ridgeview FC #11, minute 80   added

 Changelog
   1.1   September 14, 2026, 9:05 AM    I recorded the wrong code on the card.   [Open PDF]
         Caution, Lakeside United #4, minute 40+2     D  to  FRD
         Email draft opened to reports@example.com, September 14, 9:07 AM
   1.0   September 12, 2026, 4:45 PM    First final report                       [Open PDF]
```

- [ ] **Step 1: Write the failing tests:** typing saves the draft and it is there after leaving and returning; "Mark final" is disabled while items are missing and says how many; clicking a missing card narrative opens that event; editing a card after 1.0 shows the pending change on the Report tab and a "Corrections not issued" mark in the match list; issuing 1.1 asks for a reason; the changelog shows versions newest first with changes, reasons and email drafts; emailing with changes pending warns "This sends version 1.1, without your 2 newer changes"; the address, subject and body can be edited before the draft opens; without a mail app, the fallback buttons appear; the page says "Email draft opened", never "Sent"; "Mark as submitted" is a separate button; Copy puts exactly `renderText`'s text on the clipboard; a template can be created from the standard one, given a league, extended with a required choice field and reordered; two templates for the same league and age group are refused; an in-use template can be archived; deleting a match says how many report versions go with it.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** Save drafts 500 ms after typing stops and on leaving. **Step 4: Run, build, and screenshot at both sizes.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add report builder".

---

### Task 9: Filter bar and dashboard

**Files:** Create `src/domain/filters.ts`, `src/app/filterStore.ts`, `src/app/FilterBar.tsx`, `src/features/dashboard/DashboardPage.tsx`, with tests. Modify `src/db/matches.ts`, `Shell.tsx`.

**Interfaces:**

```ts
export type MatchFilter = { from: string | null; to: string | null; ageGroupIds: number[]; leagueIds: number[]; assignerIds: number[]
  roleIds: number[]; venueIds: number[]; surfaces: string[]; tagIds: number[]
  flags: ('red_card' | 'any_card' | 'overtime_or_pks' | 'abandoned')[]; search: string }
export const NO_FILTER: MatchFilter
export function matchWhere(filter: MatchFilter): { sql: string; params: Param[] }     // for "FROM matches m"
export function listMatches(db: Db, filter: MatchFilter): Promise<MatchListItem[]>
export function dashboard(db: Db, filter: MatchFilter, now: number): Promise<DashboardData>
```

Within one filter, choices are alternatives (U14 or U16); different filters combine (U14 and turf). Seasons and years are shortcuts that set the two dates. Search covers teams, game number and notes. The filter is remembered between launches; choices that no longer exist are dropped on load. The bar appears on the Dashboard and Matches now, and later phases reuse it.

Dashboard: next five assignments; completed matches without a final report; matches by role and by league; yellow and red cards per match. Load the dataviz skill before the charts.

- [ ] **Step 1: Write the failing tests:** each filter alone against a fixed set of 12 matches, with expected ids; two choices in one filter; two filters together; a match with two tags or three cards appears once; `%` and `_` in search are literal; every value is a bound parameter; dashboard counts equal `listMatches` lengths for the same filter; an empty result says "No matches fit these filters" with "Clear filters", while an empty app says "Log your first match"; the choice survives a reload.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** with `EXISTS` subqueries for tags and cards, never joins. **Step 4: Run, build, screenshot.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add filter bar and dashboard".

---

### Task 10: Run it for real

- [ ] **Step 1: In the packaged Linux build,** log a match with crew, a second caution and a send-off; finalise its report; correct a card and issue version 1.1; quit; reopen; filter to "Red card issued"; confirm it is there.
- [ ] **Step 2: Back up, import, and confirm** the match, events, crew, report and both versions all return.
- [ ] **Step 3: Load 1,500 generated matches** with 6,000 events and confirm the list and dashboard each appear in under 300 ms.
- [ ] **Step 4: Run all tests, clippy and the build; commit.**
- [ ] **Step 5: Owner's check, on the Mac.** Log one real match from last season start to finish, compare its PDF with what the league asks for, and open an email draft addressed to yourself. Email drafts can only be tested there.
