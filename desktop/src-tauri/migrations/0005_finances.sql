-- The 2026 Schedule C uses line 27a for something else. Lines you changed stay as they are.
UPDATE expense_categories SET schedule_c_line = '27b Other expenses' WHERE schedule_c_line = '27 Other expenses';

ALTER TABLE expenses ADD COLUMN registration_id INTEGER REFERENCES registrations(id) ON DELETE SET NULL;
CREATE INDEX ix_expenses_registration ON expenses(registration_id);

CREATE TABLE registration_files (                        -- certificates and cards; as attachments, for these two
  id INTEGER PRIMARY KEY,
  registration_id INTEGER REFERENCES registrations(id) ON DELETE CASCADE,
  requirement_id INTEGER REFERENCES requirements(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL, mime TEXT NOT NULL,
  bytes INTEGER NOT NULL, sha256 TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  CHECK ((registration_id IS NULL) <> (requirement_id IS NULL))
) STRICT;
CREATE INDEX ix_registration_files_registration ON registration_files(registration_id);
CREATE INDEX ix_registration_files_requirement ON registration_files(requirement_id);
