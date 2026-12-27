CREATE TABLE match_weather (                             -- looked up after the match; the report has its own fields
  match_id INTEGER PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  kickoff_at INTEGER NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,  -- what it was looked up for
  temperature_f REAL NOT NULL, feels_like_f REAL NOT NULL,
  code INTEGER NOT NULL,                                 -- WMO weather code at kickoff
  wind_mph REAL NOT NULL, gust_mph REAL NOT NULL,
  rain_in REAL NOT NULL,                                 -- over the two hours from kickoff
  storms INTEGER NOT NULL CHECK (storms IN (0,1)),
  fetched_at INTEGER NOT NULL
) STRICT;
