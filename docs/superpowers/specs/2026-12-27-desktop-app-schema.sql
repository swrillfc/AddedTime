-- Added Time Desktop: migration 0001
-- Conventions
--   Money       integer cents.            Mileage rates  integer mills (72.5 cents = 725).
--   Instants    integer Unix ms, UTC.     Calendar dates TEXT 'YYYY-MM-DD', local to the match.
--   Booleans    integer 0/1.              Telemetry      SI units (m, m/s); convert only for display.
--   foreign_keys is switched on per connection by sqlx, so no PRAGMA is needed here.
--   Names       NOCASE, so "Derby" and "derby" are the same name everywhere.
--   Growing lists (match status, league type, role family, surface, workout source) are validated by
--   the app, not by CHECK: changing a CHECK means rebuilding the table, and dropping a parent table
--   inside a migration cascades to its children. See desktop/README.md before altering a table.
--   STRICT makes a wrongly typed bind (e.g. JS true instead of 1) fail instead of being stored.

------------------------------------------------------------------ settings
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL CHECK (json_valid(value))      -- speed zones, HR zones, units, theme
) STRICT;

------------------------------------------------------------------ taxonomies (all user-editable)
CREATE TABLE assigners (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  email TEXT, phone TEXT, notes TEXT,
  issues_1099 INTEGER NOT NULL DEFAULT 0 CHECK (issues_1099 IN (0,1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE leagues (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  kind TEXT NOT NULL DEFAULT 'league',
  default_assigner_id INTEGER REFERENCES assigners(id) ON DELETE SET NULL,
  default_platform_id INTEGER REFERENCES payout_platforms(id) ON DELETE SET NULL,
  pay_lag_days INTEGER CHECK (pay_lag_days >= 0),     -- pre-fills the expected pay date
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE age_groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  half_minutes INTEGER NOT NULL DEFAULT 45 CHECK (half_minutes BETWEEN 5 AND 60),
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE roles (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL COLLATE NOCASE UNIQUE,                          -- CR, AR1, AR2, 4TH
  name TEXT NOT NULL,
  family TEXT NOT NULL,                               -- center, assistant, fourth, other: Center vs. AR comparisons
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE tags (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  color TEXT,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE misconduct_codes (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL COLLATE NOCASE,
  card TEXT NOT NULL CHECK (card IN ('yellow','red')),
  label TEXT NOT NULL,
  edition TEXT NOT NULL COLLATE NOCASE DEFAULT '',                   -- code sheets change by season
  is_second_caution INTEGER NOT NULL DEFAULT 0 CHECK (is_second_caution IN (0,1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  UNIQUE (code, card, edition),
  UNIQUE (id, card)                                   -- target of the composite FK on match_events
) STRICT;

CREATE TABLE payout_platforms (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  issues_1099 INTEGER NOT NULL DEFAULT 0 CHECK (issues_1099 IN (0,1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE seasons (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  starts_on TEXT NOT NULL CHECK (starts_on IS date(starts_on)),
  ends_on   TEXT NOT NULL CHECK (ends_on IS date(ends_on)),
  CHECK (ends_on >= starts_on)
) STRICT;

------------------------------------------------------------------ places and calibration
CREATE TABLE venues (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  address TEXT, lat REAL, lng REAL,
  round_trip_miles REAL CHECK (round_trip_miles >= 0),   -- pre-fills new trips
  notes TEXT,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE fields (                                    -- one complex, many pitches
  id INTEGER PRIMARY KEY,
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE DEFAULT 'Main',
  surface TEXT NOT NULL DEFAULT 'grass',                 -- grass, turf, indoor, other
  UNIQUE (venue_id, name)
) STRICT;

CREATE TABLE pitch_calibrations (
  id INTEGER PRIMARY KEY,
  field_id INTEGER NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('corners','estimated')),
  -- corners in order around the pitch: A=(0,0) B=(L,0) C=(L,W) D=(0,W)
  a_lat REAL NOT NULL, a_lng REAL NOT NULL, b_lat REAL NOT NULL, b_lng REAL NOT NULL,
  c_lat REAL NOT NULL, c_lng REAL NOT NULL, d_lat REAL NOT NULL, d_lng REAL NOT NULL,
  length_m REAL NOT NULL CHECK (length_m BETWEEN 30 AND 130),
  width_m  REAL NOT NULL CHECK (width_m BETWEEN 20 AND 100),
  rms_error_m REAL NOT NULL,                             -- how far the corners are from a true rectangle
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX ix_calibrations_field ON pitch_calibrations(field_id, created_at DESC);

------------------------------------------------------------------ matches
CREATE TABLE matches (
  id INTEGER PRIMARY KEY,
  external_ref TEXT,                                     -- league game number / assigner ID
  status TEXT NOT NULL DEFAULT 'scheduled',
    -- scheduled, completed, cancelled, postponed, abandoned, suspended, forfeit
  match_date TEXT NOT NULL CHECK (match_date IS date(match_date)),
  kickoff_at INTEGER,                                    -- UTC ms; NULL while TBD
  timezone TEXT NOT NULL,                                -- IANA name
  league_id INTEGER REFERENCES leagues(id) ON DELETE RESTRICT,
  assigner_id INTEGER REFERENCES assigners(id) ON DELETE RESTRICT,
  age_group_id INTEGER REFERENCES age_groups(id) ON DELETE RESTRICT,
  my_role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  field_id INTEGER REFERENCES fields(id) ON DELETE RESTRICT,
  surface TEXT,                                          -- copied from field, overridable
  calibration_id INTEGER REFERENCES pitch_calibrations(id) ON DELETE SET NULL,  -- NULL = newest for field
  home_team TEXT NOT NULL, away_team TEXT NOT NULL,
  half_minutes INTEGER CHECK (half_minutes BETWEEN 5 AND 60),  -- overrides the age group
  ht_home INTEGER, ht_away INTEGER,                      -- half time
  ft_home INTEGER, ft_away INTEGER,                      -- after regulation
  et_home INTEGER, et_away INTEGER,                      -- after extra time, cumulative
  pk_home INTEGER, pk_away INTEGER,
  weather TEXT, temperature_f REAL, field_conditions TEXT,
  stoppage_reason TEXT, stopped_minute INTEGER,          -- abandoned / suspended
  notes TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX ix_matches_date     ON matches(match_date);
CREATE INDEX ix_matches_kickoff  ON matches(kickoff_at);
CREATE INDEX ix_matches_league   ON matches(league_id, match_date);
CREATE INDEX ix_matches_assigner ON matches(assigner_id, match_date);
CREATE INDEX ix_matches_field    ON matches(field_id);

CREATE TABLE match_periods (                             -- real clock times drive the half filter
  id INTEGER PRIMARY KEY,
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  period TEXT NOT NULL CHECK (period IN ('1H','2H','ET1','ET2','PK')),
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('manual','detected','watch')),
  UNIQUE (match_id, period),
  CHECK (ended_at > started_at)
) STRICT;

CREATE TABLE officials (                                 -- crew address book
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, email TEXT, phone TEXT, notes TEXT
) STRICT;

CREATE TABLE match_crew (                                -- everyone else; your role is matches.my_role_id
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  official_id INTEGER NOT NULL REFERENCES officials(id) ON DELETE RESTRICT,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  PRIMARY KEY (match_id, official_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE match_tags (
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (match_id, tag_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX ix_match_tags_tag ON match_tags(tag_id);

------------------------------------------------------------------ events and reports
CREATE TABLE match_events (
  id INTEGER PRIMARY KEY,
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('card','goal','substitution','injury','incident')),
  period TEXT CHECK (period IN ('1H','HT','2H','ET1','ET2','PK','PRE','POST')),
  minute INTEGER CHECK (minute BETWEEN 0 AND 150),
  added_minute INTEGER CHECK (added_minute BETWEEN 0 AND 60),   -- 45+2 is minute 45, added 2
  side TEXT CHECK (side IN ('home','away')),
  person_name TEXT, person_number TEXT,                  -- number is text: "00" is legal
  person_kind TEXT NOT NULL DEFAULT 'player' CHECK (person_kind IN ('player','substitute','team_official','other')),
  -- card
  card TEXT CHECK (card IN ('yellow','red')),
  misconduct_code_id INTEGER,
  first_caution_id INTEGER REFERENCES match_events(id) ON DELETE SET NULL,  -- on a second-caution red
  -- goal
  goal_kind TEXT CHECK (goal_kind IN ('open_play','penalty','free_kick','own_goal')),
  -- substitution: person_* is the player coming on
  off_name TEXT, off_number TEXT,
  narrative TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (misconduct_code_id, card) REFERENCES misconduct_codes(id, card) ON DELETE RESTRICT,
  CHECK ((type = 'card') = (card IS NOT NULL)),
  CHECK (misconduct_code_id IS NULL OR type = 'card'),
  CHECK (goal_kind IS NULL OR type = 'goal')
) STRICT;
CREATE INDEX ix_events_match ON match_events(match_id, minute, added_minute);
CREATE INDEX ix_events_card  ON match_events(card, match_id) WHERE card IS NOT NULL;
CREATE INDEX ix_events_code  ON match_events(misconduct_code_id) WHERE misconduct_code_id IS NOT NULL;

CREATE TABLE report_templates (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  league_id INTEGER REFERENCES leagues(id) ON DELETE CASCADE,         -- NULL = any
  age_group_id INTEGER REFERENCES age_groups(id) ON DELETE CASCADE,   -- NULL = any
  definition TEXT NOT NULL CHECK (json_valid(definition)),  -- sections, fields, required flags
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE match_reports (
  id INTEGER PRIMARY KEY,
  match_id INTEGER NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
  template_id INTEGER REFERENCES report_templates(id) ON DELETE SET NULL,
  definition_snapshot TEXT NOT NULL CHECK (json_valid(definition_snapshot)),  -- later template edits do not alter old reports
  field_values TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(field_values)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','final','submitted')),
  submitted_at INTEGER,
  updated_at INTEGER NOT NULL
) STRICT;

------------------------------------------------------------------ income
CREATE TABLE fee_schedules (                             -- most specific match wins; NULL = any
  id INTEGER PRIMARY KEY,
  league_id INTEGER REFERENCES leagues(id) ON DELETE CASCADE,
  age_group_id INTEGER REFERENCES age_groups(id) ON DELETE CASCADE,
  role_id INTEGER REFERENCES roles(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  effective_from TEXT NOT NULL DEFAULT '2000-01-01' CHECK (effective_from IS date(effective_from)),
  effective_to TEXT CHECK (effective_to IS date(effective_to)),
  CHECK (effective_to >= effective_from)
) STRICT;
CREATE UNIQUE INDEX ux_fee_schedule ON fee_schedules
  (ifnull(league_id,0), ifnull(age_group_id,0), ifnull(role_id,0), effective_from);

CREATE TABLE fees (
  id INTEGER PRIMARY KEY,
  match_id INTEGER REFERENCES matches(id) ON DELETE RESTRICT,   -- NULL = income not tied to one match
  kind TEXT NOT NULL DEFAULT 'game' CHECK (kind IN ('game','travel','bonus','cancellation','other')),
  description TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  is_override INTEGER NOT NULL DEFAULT 0 CHECK (is_override IN (0,1)),  -- 1 = never re-priced from schedule
  assigner_id INTEGER REFERENCES assigners(id) ON DELETE RESTRICT,
  platform_id INTEGER REFERENCES payout_platforms(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','disputed','written_off')),
  expected_on TEXT CHECK (expected_on IS date(expected_on)),
  paid_on TEXT CHECK (paid_on IS date(paid_on)),
  paid_cents INTEGER CHECK (paid_cents >= 0),
  payout_ref TEXT,                                       -- same value on fees paid in one deposit
  is_taxable INTEGER NOT NULL DEFAULT 1 CHECK (is_taxable IN (0,1)),
  on_1099 INTEGER NOT NULL DEFAULT 0 CHECK (on_1099 IN (0,1)),  -- pre-filled from assigner/platform
  notes TEXT,
  -- A pending or disputed fee may be partly paid; paid_cents counts as income in the year of paid_on.
  CHECK ((paid_on IS NULL) = (paid_cents IS NULL)),
  CHECK (status <> 'paid' OR paid_on IS NOT NULL)
) STRICT;
CREATE INDEX ix_fees_match  ON fees(match_id);
CREATE INDEX ix_fees_status ON fees(status, expected_on);
CREATE INDEX ix_fees_paid   ON fees(paid_on) WHERE paid_on IS NOT NULL;

------------------------------------------------------------------ mileage
CREATE TABLE mileage_rates (                             -- by date, not year: 2026 changed on July 1
  effective_from TEXT PRIMARY KEY CHECK (effective_from IS date(effective_from)),
  rate_mills INTEGER NOT NULL CHECK (rate_mills > 0),
  source TEXT
) STRICT;

CREATE TABLE mileage_trips (
  id INTEGER PRIMARY KEY,
  trip_date TEXT NOT NULL CHECK (trip_date IS date(trip_date)),
  origin TEXT NOT NULL, destination TEXT NOT NULL, purpose TEXT NOT NULL,
  miles REAL NOT NULL CHECK (miles > 0),                 -- total for the trip, return included
  is_deductible INTEGER NOT NULL DEFAULT 1 CHECK (is_deductible IN (0,1)),
  notes TEXT
) STRICT;
CREATE INDEX ix_trips_date ON mileage_trips(trip_date);

CREATE TABLE trip_matches (                              -- one drive can serve several matches
  trip_id INTEGER NOT NULL REFERENCES mileage_trips(id) ON DELETE CASCADE,
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  PRIMARY KEY (trip_id, match_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX ix_trip_matches_match ON trip_matches(match_id);

------------------------------------------------------------------ expenses and tax
CREATE TABLE expense_categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  schedule_c_line TEXT,
  deductible_pct INTEGER NOT NULL DEFAULT 100 CHECK (deductible_pct BETWEEN 0 AND 100),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE expenses (
  id INTEGER PRIMARY KEY,
  spent_on TEXT NOT NULL CHECK (spent_on IS date(spent_on)),
  category_id INTEGER NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  match_id INTEGER REFERENCES matches(id) ON DELETE SET NULL,
  vendor TEXT, description TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  business_pct INTEGER NOT NULL DEFAULT 100 CHECK (business_pct BETWEEN 0 AND 100),
  deductible_pct INTEGER NOT NULL CHECK (deductible_pct BETWEEN 0 AND 100),  -- copied from category
  notes TEXT
) STRICT;
CREATE INDEX ix_expenses_date     ON expenses(spent_on);
CREATE INDEX ix_expenses_category ON expenses(category_id, spent_on);

CREATE TABLE attachments (                               -- receipts, league PDFs
  id INTEGER PRIMARY KEY,
  expense_id INTEGER REFERENCES expenses(id) ON DELETE CASCADE,
  match_id INTEGER REFERENCES matches(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL UNIQUE,                         -- relative to the app data directory
  original_name TEXT NOT NULL, mime TEXT NOT NULL,
  bytes INTEGER NOT NULL, sha256 TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  CHECK ((expense_id IS NULL) <> (match_id IS NULL))
) STRICT;
CREATE INDEX ix_attachments_expense ON attachments(expense_id);
CREATE INDEX ix_attachments_match   ON attachments(match_id);

CREATE TABLE tax_years (
  year INTEGER PRIMARY KEY,
  ss_wage_base_cents INTEGER NOT NULL,
  w2_ss_wages_cents INTEGER NOT NULL DEFAULT 0,          -- day-job wages use up the SS cap first
  income_tax_reserve_bp INTEGER NOT NULL DEFAULT 0,      -- optional federal+state set-aside, basis points
  notes TEXT
) STRICT;

CREATE TABLE estimated_payments (
  id INTEGER PRIMARY KEY,
  tax_year INTEGER NOT NULL REFERENCES tax_years(year) ON DELETE RESTRICT,
  quarter INTEGER NOT NULL CHECK (quarter BETWEEN 1 AND 4),
  jurisdiction TEXT NOT NULL CHECK (jurisdiction IN ('federal','state')),
  paid_on TEXT NOT NULL CHECK (paid_on IS date(paid_on)),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0)
) STRICT;

------------------------------------------------------------------ workouts and telemetry
CREATE TABLE workouts (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,                                  -- strava, fit, gpx, tcx
  external_id TEXT,                                      -- Strava activity id
  name TEXT, device TEXT,
  started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL,
  distance_m REAL, avg_hr REAL, max_hr REAL, calories REAL,
  has_gps INTEGER NOT NULL DEFAULT 0 CHECK (has_gps IN (0,1)),
  imported_at INTEGER NOT NULL,
  UNIQUE (source, external_id),
  CHECK (ended_at >= started_at)
) STRICT;
CREATE INDEX ix_workouts_time ON workouts(started_at, ended_at);

CREATE TABLE workout_files (                             -- original kept, so it can be re-parsed
  id INTEGER PRIMARY KEY,
  workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN ('fit','gpx','tcx')),
  rel_path TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  sha256 TEXT NOT NULL UNIQUE,                           -- blocks importing the same file twice
  parser_version INTEGER NOT NULL
) STRICT;
CREATE INDEX ix_workout_files_workout ON workout_files(workout_id);

CREATE TABLE telemetry_points (                          -- raw values; cleaning happens on read
  workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  t_ms INTEGER NOT NULL CHECK (t_ms >= 0),               -- offset from workouts.started_at
  lat REAL, lng REAL, altitude_m REAL,
  speed_mps REAL, distance_m REAL, hr INTEGER, cadence INTEGER,
  PRIMARY KEY (workout_id, t_ms)
) STRICT, WITHOUT ROWID;

CREATE TABLE match_workouts (                            -- one long recording may cover several matches
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  workout_id INTEGER NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  linked_by TEXT NOT NULL CHECK (linked_by IN ('suggested','manual')),
  is_primary INTEGER NOT NULL DEFAULT 1 CHECK (is_primary IN (0,1)),
  PRIMARY KEY (match_id, workout_id)
) STRICT, WITHOUT ROWID;
CREATE UNIQUE INDEX ux_primary_workout ON match_workouts(match_id) WHERE is_primary = 1;
CREATE INDEX ix_match_workouts_workout ON match_workouts(workout_id);

CREATE TABLE match_metrics (                             -- cache for season charts; safe to delete
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  period TEXT NOT NULL CHECK (period IN ('ALL','1H','2H','ET1','ET2')),
  algo_version INTEGER NOT NULL,
  duration_s REAL NOT NULL, distance_m REAL, top_speed_mps REAL,
  sprint_count INTEGER, avg_hr REAL, max_hr REAL,
  speed_zone_s TEXT CHECK (json_valid(speed_zone_s)),    -- seconds per zone
  hr_zone_s TEXT CHECK (json_valid(hr_zone_s)),
  PRIMARY KEY (match_id, period)
) STRICT, WITHOUT ROWID;

------------------------------------------------------------------ seed data (all editable in Settings)
INSERT INTO roles (code,name,family,sort_order) VALUES
  ('CR','Centre Referee','center',1),('AR1','Assistant Referee 1','assistant',2),
  ('AR2','Assistant Referee 2','assistant',3),('4TH','4th Official','fourth',4);

INSERT INTO age_groups (name,half_minutes,sort_order) VALUES      -- confirm half lengths per league
  ('U12',30,12),('U13',35,13),('U14',35,14),('U15',40,15),('U16',40,16),
  ('U17',45,17),('U18',45,18),('U19',45,19),('Adult',45,30),('Semi-Pro',45,40);

INSERT INTO misconduct_codes (code,card,label,is_second_caution) VALUES
  ('UB','yellow','Unsporting behaviour',0),
  ('DT','yellow','Dissent by word or action',0),
  ('PI','yellow','Persistent infringement (newer sheets: PO, persistent offences)',0),
  ('D','yellow','Delaying the restart of play (US Soccer sheets: DR)',0),
  ('FRD','yellow','Failure to respect the required distance',0),
  ('SFP','red','Serious foul play',0),
  ('VC','red','Violent conduct',0),
  ('DOGSO','red','Denying a goal or an obvious goal-scoring opportunity',0),
  ('AL','red','Offensive, insulting or abusive language or gestures',0),
  ('2CT','red','Second caution in the same match',1);

INSERT INTO payout_platforms (name) VALUES
  ('ArbiterPay'),('RefPay'),('Venmo'),('Zelle'),('Cash'),('Check'),('Direct Deposit');

INSERT INTO expense_categories (name,schedule_c_line,deductible_pct) VALUES   -- lines to be confirmed against the current form
  ('Uniforms & Gear','27 Other expenses',100),
  ('Whistles, Cards & Comm Systems','22 Supplies',100),
  ('Certification, Clinic & Background Check','27 Other expenses',100),
  ('Tournament Hotels','24a Travel',100),
  ('Tournament Meals','24b Deductible meals',50),
  ('Tech & Subscriptions','27 Other expenses',100),
  ('Field Supplies','22 Supplies',100),
  ('Payout Platform Fees','10 Commissions and fees',100);

INSERT INTO mileage_rates (effective_from,rate_mills,source) VALUES
  ('2025-01-01',700,'IRS 2025 rate'),
  ('2026-01-01',725,'IRS Notice 2026-10'),
  ('2026-07-01',760,'IRS Announcement 2026-11');         -- add 2027 once published

INSERT INTO tax_years (year,ss_wage_base_cents) VALUES (2026,18450000),(2027,19230000);

INSERT INTO tags (name) VALUES ('Overtime/PKs'),('Weather Delay'),('Referee Abuse'),('Assessed');

------------------------------------------------------------------ views
CREATE VIEW v_trip_deductions AS
SELECT t.*, r.rate_mills,
       CASE WHEN t.is_deductible = 1
            THEN CAST(round(t.miles * r.rate_mills / 10.0) AS INTEGER) ELSE 0 END AS deduction_cents
FROM mileage_trips t
LEFT JOIN mileage_rates r ON r.effective_from =
  (SELECT max(effective_from) FROM mileage_rates WHERE effective_from <= t.trip_date);

CREATE VIEW v_expense_deductions AS
SELECT e.*, CAST(round(e.amount_cents * e.business_pct * e.deductible_pct / 10000.0) AS INTEGER) AS deduction_cents
FROM expenses e;
