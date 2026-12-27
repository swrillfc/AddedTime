# Phase 2B: Matches and Reports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Log assignments with venue, crew and result, record cards, goals and other events, produce a match report from a customizable template, and filter all of it from one bar.

**Architecture:** Rules live in `src/domain/` as plain functions; SQL lives in `src/db/`; screens only combine them. Every list, count and later every total goes through one `matchWhere` function, so they always agree with the filter bar.

**Tech Stack:** Phase 1 stack plus `zustand` 5 for the filter bar.

**Spec:** `docs/superpowers/specs/2026-12-27-desktop-app-design.md` and `desktop/src-tauri/migrations/0001_init.sql`

## Global Constraints

- Phase 2A ships first. No real matches before backup works.
- **No schema change is needed.** `SCHEMA_VERSION` stays 1.
- `src/domain/` imports neither React nor Tauri. All writes go through `db.batch`.
- The database does not check growing lists, so `src/domain/matches/values.ts` does: statuses `scheduled, completed, cancelled, postponed, abandoned, suspended, forfeit`; surfaces `grass, turf, indoor, other`.
- Dates show as MM/DD/YYYY in tables and are written out in reports. Times are the match's local time.
- One new permission: `core:webview:allow-print`.
- Speed of entry is a goal: a typical assignment must be loggable with the keyboard alone.
- No em dashes in interface text. Commits end with the session's attribution lines.

## Decisions (my calls; say if any is wrong)

| Topic | Decision |
|---|---|
| Second caution | Saved as two entries: the second yellow with its own reason, and a red `2CT` linked to the first yellow. The app offers this when the same player gets a second yellow. |
| Score and goals disagree | A warning, never a block. Many leagues do not record scorers. |
| Reports | Copy as text, or print (which can also save a PDF). The app does not send anything to a league. |
| Edited after finalizing | The report shows "Match changed since this report was finalized". Nothing is locked. |
| Missing required items | Block "Mark final", not saving a draft. |
| Duplicate assignment | Same date, time and field as another match: a warning. |

## Not in This Plan

Fees and payment filters (phase 3), match workouts and half times (phases 4 and 5), sending reports, importing schedules from ArbiterSports or similar.

## Review Focus

1. A match on a clock-change weekend, or entered while traveling: the kickoff shown must be the one typed (Task 1).
2. Player number "00" and "07": kept as typed, and "7" is not "07" (Task 4).
3. Deleting a venue, field, crew member or match with history: refused or spelled out, never silent (Tasks 2 and 3).
4. A template edited after a report was started: the report keeps its own copy (Task 5).
5. A filter that hides everything: says so and offers "Clear filters", rather than looking like lost data (Task 7).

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

Rules: a card needs a team, a color, a code of that color, and a name or number. A red card asks for a narrative and warns without one. Order is period, minute, added minute, then entry order. Numbers are text. The same player means same side and same number, or same name when neither has a number.

- [ ] **Step 1: Write the failing tests:** `parseMinute` for `38`, `45+2`, `90 + 4`, and null for `abc`, `45+`, `-3`; `7`, `07` and `00` are three different players; a second yellow offers "Second caution for home #7. Also record the red card?" and accepting writes both rows in one batch with the red linked to the first yellow; declining writes only the yellow; deleting the first yellow leaves the red; a red code cannot be picked for a yellow; own goal tally; period penalties are not counted as goals; saving an event updates the match's `updated_at`; archived codes still show on old cards.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add match events".

---

### Task 5: Report rules and text

**Files:** Create `src/domain/reports/definition.ts`, `missing.ts`, `render.ts`, `src/db/reports.ts`, with tests.

**Interfaces:**

```ts
export type Requirement = 'kickoff' | 'venue' | 'half_time_score' | 'final_score' | 'full_crew' | 'crew_emails'
  | 'weather' | 'player_names_on_cards' | 'red_card_narratives' | 'yellow_card_narratives' | 'injury_narratives'
export type ReportField = { id: string; label: string; required: boolean } & (
  | { kind: 'text' | 'long_text' | 'number' | 'yes_no' } | { kind: 'choice'; options: string[] })
export type ReportDefinition = { version: 1; requires: Requirement[]; sections: { id: string; title: string; fields: ReportField[] }[] }
export const STANDARD: ReportDefinition      // requires kickoff, venue, final_score, player_names_on_cards, red_card_narratives; one section "Comments"
export function pickTemplate(templates: Template[], match: { leagueId: number | null; ageGroupId: number | null }): Template | null
export type Missing = { where: 'match' | 'events' | 'report'; text: string }
export function missingItems(def: ReportDefinition, facts: MatchFacts, values: Record<string, string>): Missing[]
export function renderReport(def: ReportDefinition, facts: MatchFacts, values: Record<string, string>): string
export function startReport / saveReport / setReportStatus / isStale
```

`pickTemplate` prefers league and age group, then league, then age group, then a template for any match, then `STANDARD`. `MatchFacts` is everything about one match with names already looked up, from `getMatchFacts(db, id)`.

- [ ] **Step 1: Write the failing tests:** template choice for each of the five cases; each requirement produces its message and clears when met ("Red card for home #7 needs a narrative"); a cancelled match needs no score; `renderReport` equals a complete expected text for one match with a caution, a second caution, a send-off, two goals and an abandoned half; the report keeps its copy after the template changes; `isStale` turns true after an event is edited; unknown requirement names in stored JSON are ignored, not fatal.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add report rules".

---

### Task 6: Report builder and template editor

**Files:** Create `src/features/reports/ReportPanel.tsx`, `ReportPrint.tsx`, `TemplatesPage.tsx`, `TemplateEditor.tsx`, with tests. Modify `capabilities/default.json`; add "Report Templates" to Settings.

The match page has three tabs: Details, Events, Report. The Report tab shows the template's fields on the left and the live report text on the right, with missing items above as links to the place that fixes each one.

- [ ] **Step 1: Write the failing tests:** typing saves the draft and it is there after leaving and returning; "Mark final" is disabled while items are missing and says how many; clicking a missing card narrative opens that event; Copy puts exactly `renderReport`'s text on the clipboard; Print calls `window.print`; a template can be created from the standard one, given a league, extended with a required choice field and reordered; two templates for the same league and age group are refused; an in-use template can be archived, and old reports still open.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** Save drafts 500 ms after typing stops and on leaving. Print styles are black on white and hide everything but the report. **Step 4: Run, build, and screenshot at both sizes, plus the print view.** Expected: PASS.
- [ ] **Step 5: Commit** as "Add report builder".

---

### Task 7: Filter bar and dashboard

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

### Task 8: Run it for real

- [ ] **Step 1: In the packaged Linux build,** log a match with crew, a second caution and a send-off; finalize its report; quit; reopen; filter to "Red card issued"; confirm it is there.
- [ ] **Step 2: Back up, import, and confirm** the match, events, crew and report all return.
- [ ] **Step 3: Load 1,500 generated matches** with 6,000 events and confirm the list and dashboard each appear in under 300 ms.
- [ ] **Step 4: Run all tests, clippy and the build; commit.**
- [ ] **Step 5: Owner's check, on the Mac.** Log one real match from last season start to finish, print its report to PDF, and compare it with what the league asks for.
