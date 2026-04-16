# Voice Sample Recorder — Spec

Goal: Web app that prompts you with sentences, records each as 16 kHz mono PCM16 WAV, and catalogs everything in SQLite. Audio files + DB are the canonical dataset; downstream Python scripts handle training-prep manifest generation.
Stack: React frontend, Go backend, SQLite, browser AudioWorklet for capture.

## Audio capture (browser)

Use AudioWorklet API for raw PCM access — not MediaRecorder (defaults to lossy Opus).
Request mic with { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } } to bypass VoIP-oriented browser audio processing.
Capture at device native rate (typically 44.1 or 48 kHz); resample to 16 kHz mono. Server-side resample (one ffmpeg call) is simpler than client-side; pick one and be consistent.
Pre-roll buffer: rolling ~200ms ring buffer, prepended on record-start to avoid clipped leading phonemes.
Post-roll: continue capturing ~300ms after stop key, to catch trailing voice.
Encode to WAV client-side: PCM16, mono, 16 kHz, standard 44-byte header. ~30 lines.

## Keyboard interaction

Spacebar: toggle record (less RSI than hold-to-record over long sessions).
R: redo last recording (marks superseded, re-presents same prompt).
S or →: skip current prompt (logged with optional reason).
←: go back one prompt to redo earlier.
P: play back the recording just made.
Ignore modifier keys to avoid clashes with browser shortcuts.

## Backend endpoints

GET /api/next-prompt → { id, text, session_id }.
POST /api/recording → multipart with audio + prompt_id; returns assigned recording_id and validation result.
POST /api/recording/:id/redo → marks superseded, returns same prompt.
POST /api/skip/:prompt_id → records skip with optional reason.
GET /api/stats → { recorded_count, skipped_count, total_duration_seconds, prompts_remaining_in_session }.
POST /api/session → starts new session, captures mic metadata from client.
POST /api/session/:id/end → marks session ended.

## SQLite schema

```sql
sqlCREATE TABLE prompts (
  id INTEGER PRIMARY KEY,
  text TEXT NOT NULL,
  source TEXT,           -- 'euphonia', 'common-voice', 'custom', etc.
  category TEXT,         -- 'general', 'technical', 'presentation', etc.
  word_count INTEGER,
  added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  retired_at TIMESTAMP,  -- NULL = active; soft-retire by setting
  notes TEXT
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,            -- ULID, also directory name
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ended_at TIMESTAMP,
  mic_device_name TEXT,
  mic_device_id TEXT,
  detected_sample_rate INTEGER,
  detected_channels INTEGER,
  user_agent TEXT,
  notes TEXT
);

CREATE TABLE recordings (
  id TEXT PRIMARY KEY,            -- ULID, also part of filename
  prompt_id INTEGER NOT NULL REFERENCES prompts(id),
  session_id TEXT NOT NULL REFERENCES sessions(id),
  filename TEXT NOT NULL,         -- relative path under data/audio/
  duration_seconds REAL NOT NULL,
  sample_rate INTEGER NOT NULL,   -- post-resample if applicable
  status TEXT NOT NULL,           -- 'active', 'superseded', 'rejected'
  rejection_reason TEXT,          -- 'silence', 'clipping', 'too_short', 'too_long'
  rms_energy REAL,                -- precomputed for downstream filtering
  peak_amplitude REAL,            -- precomputed for clipping detection
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  superseded_by TEXT REFERENCES recordings(id)
);

CREATE TABLE skips (
  id INTEGER PRIMARY KEY,
  prompt_id INTEGER NOT NULL REFERENCES prompts(id),
  session_id TEXT NOT NULL REFERENCES sessions(id),
  reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_recordings_prompt ON recordings(prompt_id);
CREATE INDEX idx_recordings_session ON recordings(session_id);
CREATE INDEX idx_recordings_status ON recordings(status);
```

## Filesystem layout

data/
  audio/
    {session_id}/
      {prompt_id:06d}_{recording_id}.wav
  recorder.db

ULIDs over UUIDs for sortable filenames. Filename pattern includes both prompt_id (sortable by prompt) and recording_id (no collisions on redo).
Server-side validation on upload
Reject and surface in UI (don't silently accept):

Duration < 0.5s (false start) or > 30s (forgot to stop).
RMS energy below threshold across whole clip (mic was muted/silence).
Sustained clipping (peak at ±32767 for many samples — input gain too high).

Compute and store rms_energy and peak_amplitude on every successful recording so downstream scripts can filter without re-scanning audio.
Session metadata to capture per session

Mic device name + ID from navigator.mediaDevices.enumerateDevices().
Detected sample rate and channel count.
Browser user-agent.
Optional free-text notes ("post-coffee, mild cold, HVAC running").

Soft-delete invariant
Never hard-delete recordings. Use status='superseded' for redoes (with superseded_by chain) and status='rejected' for validation failures. Canonical training set is WHERE status='active'. Keeps history intact for debugging "why did the model trained on session 5 perform worse."
Out of scope for v1

Prompt management UI / import (handle manually via SQL or extend later).
Manifest generation (separate Python script reads from DB).
Phoneme-balanced prompt scheduling.
Live spectrogram / level meter (nice-to-have, defer).
Bulk export endpoint (a tar command works fine for now).

Build order

End-to-end happy path: browser captures → backend validates → file written → DB row inserted → can load that WAV in Python and play it back at the right rate, no artifacts.
Keyboard interactions and prompt advancement.
Validation + rejection feedback in UI.
Stats endpoint and progress display.
Redo / skip / back-navigation.

Don't build past step 1 until step 1 is proven correct. Audio format bugs caught later are expensive to fix retroactively across hundreds of recordings.
