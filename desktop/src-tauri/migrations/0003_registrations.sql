CREATE TABLE registrations (                             -- with an association; these are the current dates
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  member_no TEXT, grade TEXT, website TEXT, notes TEXT,
  starts_on TEXT CHECK (starts_on IS date(starts_on)),
  expires_on TEXT CHECK (expires_on IS date(expires_on)), -- the last day it is valid
  renew_from TEXT CHECK (renew_from IS date(renew_from)), -- when renewal opens
  term_months INTEGER CHECK (term_months > 0),           -- pre-fills the next dates
  fee_cents INTEGER CHECK (fee_cents >= 0),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
) STRICT;

CREATE TABLE registration_terms (                        -- earlier periods, added by a renewal
  id INTEGER PRIMARY KEY,
  registration_id INTEGER NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  member_no TEXT, grade TEXT, starts_on TEXT, expires_on TEXT, fee_cents INTEGER
) STRICT;
CREATE INDEX registration_terms_registration ON registration_terms(registration_id);

CREATE TABLE requirements (                              -- a course, background check or test
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  expires_on TEXT CHECK (expires_on IS date(expires_on)),
  website TEXT, notes TEXT
) STRICT;

CREATE TABLE registration_requirements (                 -- one can count towards several
  registration_id INTEGER NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  PRIMARY KEY (registration_id, requirement_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE league_registrations (                      -- what you need to work in a league
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  registration_id INTEGER NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  PRIMARY KEY (league_id, registration_id)
) STRICT, WITHOUT ROWID;
