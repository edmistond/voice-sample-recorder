# Voice Sample Recorder

A web application for capturing voice samples from text prompts. Records at native sample rate, resamples to 16kHz mono PCM16 WAV, and catalogs everything in SQLite.

## Stack

- **Frontend**: React + TypeScript + Vite
- **Backend**: Go + Chi router + SQLite
- **Audio**: Browser AudioWorklet API for raw PCM capture, ffmpeg for resampling

## Prerequisites

- Go 1.21+
- Node.js 18+
- ffmpeg (for audio resampling)

## Quick Start

### 1. Start the Backend

```bash
cd backend
go run .
```

The backend will start on http://localhost:8080

### 2. Start the Frontend

In a new terminal:

```bash
cd frontend
npm install
npm run dev
```

The frontend will start on http://localhost:5173

### 3. Open in Browser

Navigate to http://localhost:5173

The app will:
1. Request microphone access
2. Detect your audio device and sample rate
3. Create a new session
4. Load the first prompt
5. Wait for you to press Spacebar to record

## Usage

### Keyboard Shortcuts

| Key | Action |
|-----|--------|
| **Spacebar** | Toggle recording (200ms pre-roll, 300ms post-roll) |
| **S** or **→** | Skip current prompt |
| **R** | Redo last recording |
| **P** | Play back last recording |

### Recording Flow

1. Read the displayed prompt
2. Press Spacebar to start recording (indicator turns red)
3. Speak the prompt text
4. Press Spacebar to stop (includes 300ms post-roll)
5. Audio is uploaded and validated
6. If accepted: auto-advances to next prompt
7. If rejected: shows validation issues, stay on same prompt to retry

### Validation

Recordings are validated server-side:
- **Duration**: Must be 0.5s - 30s
- **RMS Energy**: Must exceed silence threshold (~-60dB)
- **Clipping**: Rejected if >95% samples at max amplitude

Rejected recordings are marked with `status='rejected'` but kept for debugging.

## Data Storage

```
data/
├── audio/
│   └── {session_id}/
│       ├── {prompt_id:06d}_{recording_id}_original.wav  # Native sample rate
│       └── {prompt_id:06d}_{recording_id}.wav           # 16kHz mono resampled
└── recorder.db
```

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/session` | POST | Create new session |
| `/api/session/:id/end` | POST | End session |
| `/api/next-prompt` | GET | Get next unrecorded prompt |
| `/api/recording` | POST | Upload audio file |
| `/api/recording/:id/redo` | POST | Mark superseded, return same prompt |
| `/api/skip/:prompt_id` | POST | Log skip for prompt |
| `/api/stats` | GET | Get session statistics |

## Architecture

### Audio Capture

The frontend uses AudioWorklet API (not MediaRecorder) to capture raw PCM:
- Disables browser audio processing (echo cancellation, noise suppression, autoGainControl)
- Maintains 200ms pre-roll ring buffer
- Adds 300ms post-roll after stop
- Encodes to WAV at native sample rate
- Server resamples to 16kHz mono via ffmpeg

### Database Schema

See `backend/models/schema.go` for full schema. Key tables:
- `prompts`: Text prompts to record
- `sessions`: Recording sessions with mic metadata
- `recordings`: Audio files with validation data
- `skips`: Log of skipped prompts

Soft-delete invariant: Recordings are never hard-deleted. Use `status='superseded'` for redos.

## Adding Prompts

For now, add prompts directly to the database:

```sql
INSERT INTO prompts (text, source, category, word_count)
VALUES ('Your prompt text here', 'custom', 'general', 5);
```

### Importing Prompts from a File

To bulk import prompts from a text file (one prompt per line):

```bash
# First, clear existing test prompts if needed
sqlite3 data/recorder.db "DELETE FROM prompts WHERE source = 'generic';"

# Import from file, calculating word count for each line
cat harvard-phrases.txt | while IFS= read -r line; do
  word_count=$(echo "$line" | wc -w | tr -d ' ')
  escaped_line=$(echo "$line" | sed "s/'/''/g")
  sqlite3 data/recorder.db "INSERT INTO prompts (text, source, category, word_count) VALUES ('$escaped_line', 'harvard', 'general', $word_count);"
done
```

This will import each line as a prompt with `source='harvard'` and category `general`, calculating the word count automatically. Adjust the source/category values as needed for your dataset.

A prompt management UI is planned for a future update.

## Development

### Backend Development

```bash
cd backend
go run .
```

### Frontend Development

```bash
cd frontend
npm run dev
```

### Testing Audio Quality

After recording, verify the audio:

```python
import wave
import numpy as np

with wave.open('data/audio/{session_id}/{filename}.wav', 'rb') as f:
    print(f"Sample rate: {f.getframerate()}")
    print(f"Channels: {f.getnchannels()}")
    print(f"Sample width: {f.getsampwidth()}")
    data = np.frombuffer(f.readframes(f.getnframes()), dtype=np.int16)
    print(f"Duration: {len(data)/f.getframerate():.2f}s")
```

## Building for Production

### Frontend

```bash
cd frontend
npm run build
```

The backend serves the built frontend from `../frontend/dist` automatically.

### Backend

```bash
cd backend
go build -o voice-recorder .
```

## License

MIT
