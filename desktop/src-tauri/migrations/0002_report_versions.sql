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
  CHECK (minor = 0 OR length(trim(coalesce(reason, ''))) > 0)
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

-- British spellings for the lists that came with version 1, unless someone has changed them.
UPDATE roles SET name = 'Centre Referee' WHERE name = 'Center Referee';
UPDATE misconduct_codes SET label = 'Unsporting behaviour' WHERE label = 'Unsporting behavior';
UPDATE misconduct_codes SET label = 'Persistent infringement (newer sheets: PO, persistent offences)'
  WHERE label = 'Persistent infringement (newer sheets: PO, persistent offenses)';
UPDATE misconduct_codes SET label = 'Delaying the restart of play (some US sheets: DR)'
  WHERE label = 'Delaying the restart of play (US Soccer sheets: DR)';
