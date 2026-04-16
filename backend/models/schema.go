package models

const Schema = `
CREATE TABLE IF NOT EXISTS prompts (
  id INTEGER PRIMARY KEY,
  text TEXT NOT NULL,
  source TEXT,
  category TEXT,
  word_count INTEGER,
  added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  retired_at TIMESTAMP,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  name TEXT,                       -- Human-readable name, defaults to ID
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ended_at TIMESTAMP,
  mic_device_name TEXT,
  mic_device_id TEXT,
  detected_sample_rate INTEGER,
  detected_channels INTEGER,
  user_agent TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY,
  prompt_id INTEGER NOT NULL REFERENCES prompts(id),
  session_id TEXT NOT NULL REFERENCES sessions(id),
  filename TEXT NOT NULL,
  duration_seconds REAL NOT NULL,
  sample_rate INTEGER NOT NULL,
  status TEXT NOT NULL,
  rejection_reason TEXT,
  rms_energy REAL,
  peak_amplitude REAL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  superseded_by TEXT REFERENCES recordings(id)
);

CREATE TABLE IF NOT EXISTS skips (
  id INTEGER PRIMARY KEY,
  prompt_id INTEGER NOT NULL REFERENCES prompts(id),
  session_id TEXT NOT NULL REFERENCES sessions(id),
  reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_recordings_prompt ON recordings(prompt_id);
CREATE INDEX IF NOT EXISTS idx_recordings_session ON recordings(session_id);
CREATE INDEX IF NOT EXISTS idx_recordings_status ON recordings(status);
`

const SeedPrompts = `
INSERT INTO prompts (text, source, category, word_count) VALUES
('The quick brown fox jumps over the lazy dog.', 'generic', 'general', 9),
('Please call Stella. Ask her to bring these things with her from the store.', 'generic', 'general', 13),
('How much wood would a woodchuck chuck if a woodchuck could chuck wood?', 'generic', 'general', 14),
('She sells seashells by the seashore.', 'generic', 'general', 6),
('In 2024, the company reported record earnings of 3.5 billion dollars.', 'generic', 'technical', 11),
('The meeting is scheduled for 2:30 PM in conference room B.', 'generic', 'technical', 10),
('Temperatures will drop to minus five degrees overnight.', 'generic', 'technical', 8),
('Please confirm your appointment by replying yes or no.', 'generic', 'general', 9);
`
