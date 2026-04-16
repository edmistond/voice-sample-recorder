# AGENTS.md — Voice Sample Recorder

## Quick Start

```bash
# Terminal 1 - Backend
cd backend && go run .

# Terminal 2 - Frontend
cd frontend && npm install && npm run dev

# Open http://localhost:5173
```

## Architecture

- **Backend**: Go + Chi router + SQLite (`modernc.org/sqlite`)
- **Frontend**: React + TypeScript + Vite
- **Audio**: Browser AudioWorklet → WAV → ffmpeg resample to 16kHz mono PCM16

## Key Directories

```
backend/
  db/          # Migrations + DB init
  handlers/    # HTTP handlers (prompts, recordings, sessions)
  models/      # Schema definitions
  main.go      # Entrypoint

frontend/
  src/
    hooks/     # useAudio.ts (AudioWorklet), useKeyboard.ts
    components/
    utils/     # wavEncoder.ts

data/
  recorder.db  # SQLite (auto-created)
  audio/       # WAV files organized by session_id
```

## Database

- SQLite with schema migrations in `backend/db/migrations.go`
- Migrations auto-run on startup via `db.Init()`
- **No ORM** — raw SQL with `database/sql`

### Common Operations

```bash
# Check prompt count
sqlite3 data/recorder.db "SELECT COUNT(*) FROM prompts;"

# Bulk import prompts from file
cat phrases.txt | while IFS= read -r line; do
  word_count=$(echo "$line" | wc -w | tr -d ' ')
  escaped_line=$(echo "$line" | sed "s/'/''/g")
  sqlite3 data/recorder.db "INSERT INTO prompts (text, source, category, word_count) VALUES ('$escaped_line', 'custom', 'general', $word_count);"
done
```

## Development Notes

- **ffmpeg required** for audio resampling — backend warns on startup if missing
- No tests exist yet — verify by manual recording + playback
- Frontend served at `:5173`, backend at `:8080` (CORS preconfigured)
- Soft-delete invariant: Recordings use `status` field (`active`/`superseded`/`rejected`)

## Audio Pipeline

1. Browser captures at native sample rate (~44.1/48kHz) via AudioWorklet
2. Client encodes to WAV (PCM16, mono, native rate)
3. Server resamples to 16kHz mono via ffmpeg
4. Stored in `data/audio/{session_id}/{prompt_id:06d}_{recording_id}.wav`

## API Endpoints

| Endpoint | Purpose |
|----------|---------|
| `GET /api/next-prompt` | Get unrecorded prompt |
| `POST /api/recording` | Upload WAV, returns validation result |
| `POST /api/recording/:id/redo` | Mark superseded, re-prompt |
| `POST /api/skip/:prompt_id` | Log skip with optional reason |
| `GET /api/stats` | Session progress |

## Keyboard Shortcuts (Frontend)

- `Spacebar` — Toggle record (200ms pre-roll, 300ms post-roll)
- `S` / `→` — Skip prompt
- `R` — Redo last recording
- `P` — Play back last recording

## Build

```bash
# Frontend (outputs to dist/)
cd frontend && npm run build

# Backend binary
cd backend && go build -o voice-recorder .
```

Backend auto-serves `../frontend/dist` for production.
