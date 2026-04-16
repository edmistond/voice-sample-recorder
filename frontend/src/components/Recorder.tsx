import { useState, useCallback, useRef, useEffect } from 'react';
import { initAudio, startRecording, stopRecording, cleanupAudio, enumerateDevices } from '../hooks/useAudio';
import { useKeyboard } from '../hooks/useKeyboard';
import { useSession } from '../hooks/useSession';
import { encodeWAV } from '../utils/wavEncoder';

interface Prompt {
  id: number;
  text: string;
  session_id: string;
}

interface ValidationResult {
  duration_seconds: number;
  rms_energy: number;
  peak_amplitude: number;
  issues: string[] | null;
  accepted: boolean;
}

interface RecordingResponse {
  recording_id: string;
  status: string;
  validation: ValidationResult;
}

interface Stats {
  recorded_count: number;
  skipped_count: number;
  total_duration_seconds: number;
  prompts_remaining_in_session: number;
}

interface RecorderProps {
  sessionId: string | null;
  mode: 'new' | 'resume';
  onEndSession: () => void;
}

export function Recorder({ sessionId, mode, onEndSession }: RecorderProps) {
  const [isReady, setIsReady] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [status, setStatus] = useState<string>('Initializing...');
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [lastRecordingId, setLastRecordingId] = useState<string | null>(null);
  const [sessionName, setSessionName] = useState<string>('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const { session, createSession } = useSession();

  // Use refs to always access current state in callbacks
  const sessionRef = useRef(session);
  const promptRef = useRef(prompt);

  useEffect(() => { sessionRef.current = session; }, [session]);
  useEffect(() => { promptRef.current = prompt; }, [prompt]);

  // Guard to prevent double initialization in StrictMode
  const hasInitialized = useRef(false);

  // Initialize audio and session on mount
  useEffect(() => {
    if (hasInitialized.current) return;
    hasInitialized.current = true;

    const setup = async () => {
      setStatus('Requesting microphone access...');

      // Initialize audio first
      const success = await initAudio(handleAudioData);
      if (!success) {
        setStatus('Failed to access microphone');
        return;
      }

      // Get device info
      const devices = await enumerateDevices();
      const audioDevice = devices.find(d => d.kind === 'audioinput');

      // Get stream settings for sample rate
      const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const track = tempStream.getAudioTracks()[0];
      const settings = track.getSettings();
      tempStream.getTracks().forEach(t => t.stop());

      let sessionData;

      if (mode === 'resume' && sessionId) {
        // Resume existing session
        setStatus('Resuming session...');
        // Fetch session details
        const response = await fetch(`/api/session?id=${sessionId}`);
        if (!response.ok) {
          setStatus('Failed to load session');
          return;
        }
        const sessionDetails = await response.json();
        setSessionName(sessionDetails.name);
        sessionData = { id: sessionId, ...sessionDetails };
      } else {
        // Create new session
        setStatus('Creating session...');
        sessionData = await createSession(
          audioDevice?.label || 'Unknown Microphone',
          audioDevice?.deviceId || 'unknown',
          settings.sampleRate || 48000,
          settings.channelCount || 1
        );
        if (sessionData) {
          setSessionName(sessionData.name);
        }
      }

      if (sessionData) {
        setIsReady(true);
        setStatus('Ready! Press Spacebar to record');
        loadNextPrompt(sessionData.id);
        loadStats(); // Load initial stats
      }
    };

    setup();

    return () => {
      cleanupAudio();
    };
  }, [createSession, mode, sessionId]);

  // Load stats after recording or on demand - no polling
  const loadStats = useCallback(async () => {
    if (!session) return;
    try {
      const response = await fetch(`/api/stats?session_id=${session.id}`);
      if (response.ok) {
        const data = await response.json();
        setStats(data);
      }
    } catch (err) {
      console.error('Failed to load stats:', err);
    }
  }, [session]);

  const loadNextPrompt = async (sessionId: string) => {
    try {
      const response = await fetch(`/api/next-prompt?session_id=${sessionId}`);
      if (response.ok) {
        const data = await response.json();
        setPrompt(data);
        setValidationResult(null);
        setStatus(data.id ? 'Press Spacebar to record' : 'No more prompts!');
      }
    } catch (err) {
      setStatus('Failed to load prompt');
    }
  };

  const handleAudioData = useCallback(async (buffer: Float32Array, sampleRate: number) => {
    console.log('[Recorder] handleAudioData called, buffer length:', buffer.length, 'sampleRate:', sampleRate);

    // Use refs to get current values (avoid stale closure)
    const currentSession = sessionRef.current;
    const currentPrompt = promptRef.current;

    console.log('[Recorder] session:', currentSession?.id, 'prompt:', currentPrompt?.id);

    if (!currentSession || !currentPrompt) {
      console.error('[Recorder] Missing session or prompt, cannot upload');
      setStatus('Error: Session or prompt not available');
      setIsRecording(false);
      return;
    }

    setStatus('Processing audio...');

    // Encode to WAV
    const wavBlob = encodeWAV(buffer, sampleRate);

    // Upload
    const formData = new FormData();
    formData.append('audio', wavBlob, 'recording.wav');
    formData.append('prompt_id', currentPrompt.id.toString());
    formData.append('session_id', currentSession.id);

    try {
      console.log('[Recorder] Uploading audio...');
      const response = await fetch('/api/recording', {
        method: 'POST',
        body: formData
      });

      console.log('[Recorder] Upload response status:', response.status);

      if (!response.ok) {
        const errorText = await response.text();
        console.error('[Recorder] Upload failed:', errorText);
        setStatus(`Upload failed: ${errorText.slice(0, 100)}`);
        setIsRecording(false);
        return;
      }

      const result: RecordingResponse = await response.json();
      console.log('[Recorder] Upload success:', result);
      setLastRecordingId(result.recording_id);
      setValidationResult(result.validation);

      if (result.status === 'active') {
        setStatus('Recording saved! Press Spacebar for next or P to play back');
        loadStats(); // Update stats after successful save
        // Auto-advance after short delay
        setTimeout(() => loadNextPrompt(currentSession.id), 1500);
      } else {
        const issues = result.validation.issues?.join(', ') || 'unknown issue';
        setStatus(`Recording rejected: ${issues}. Press Spacebar to retry`);
      }
    } catch (err) {
      console.error('[Recorder] Upload error:', err);
      setStatus(`Failed to upload: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setIsRecording(false);
    }
  }, []); // Empty deps - uses refs for current values

  const toggleRecording = useCallback(() => {
    if (!isReady || !prompt?.id) return;

    if (isRecording) {
      setStatus('Stopping...');
      stopRecording();
    } else {
      setValidationResult(null);
      setStatus('Recording...');
      setIsRecording(true);
      startRecording();
    }
  }, [isReady, isRecording, prompt]);

  const handleSkip = useCallback(async () => {
    if (!session || !prompt?.id) return;

    try {
      await fetch(`/api/skip/${prompt.id}?session_id=${session.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: '' })
      });
      setStatus('Skipped');
      loadStats(); // Update stats after skip
      loadNextPrompt(session.id);
    } catch (err) {
      setStatus('Failed to skip');
    }
  }, [session, prompt, loadStats]);

  const handleRedo = useCallback(async () => {
    if (!session || !lastRecordingId) return;

    try {
      const response = await fetch(`/api/recording/${lastRecordingId}/redo`, {
        method: 'POST'
      });

      if (response.ok) {
        const data = await response.json();
        setPrompt({ id: data.prompt_id, text: data.text, session_id: data.session_id });
        setValidationResult(null);
        setStatus('Re-recording. Press Spacebar to start');
      }
    } catch (err) {
      setStatus('Failed to redo');
    }
  }, [session, lastRecordingId]);

  const handlePlay = useCallback(() => {
    if (!session || !lastRecordingId || !prompt) return;

    // Construct the filename path
    const filename = `${String(prompt.id).padStart(6, '0')}_${lastRecordingId}.wav`;
    const audioUrl = `/data/audio/${session.id}/${filename}`;

    if (audioRef.current) {
      audioRef.current.src = audioUrl;
      audioRef.current.play();
      setStatus('Playing back...');
    }
  }, [session, lastRecordingId, prompt]);

  // Keyboard handlers
  useKeyboard({
    onSpacebar: toggleRecording,
    onS: handleSkip,
    onArrowRight: handleSkip,
    onR: handleRedo,
    onP: handlePlay
  });

  const handleEndSession = async () => {
    if (session && confirm('End this session? You can resume it later from the home page.')) {
      await fetch(`/api/session/${session.id}/end`, { method: 'POST' });
      onEndSession();
    }
  };

  return (
    <div className="recorder">
      <header>
        <div className="header-left">
          <h1>Voice Sample Recorder</h1>
          {session && (
            <div className="session-info">
              {sessionName} | {session.micDeviceName}
            </div>
          )}
        </div>
        <button className="btn-end-session" onClick={handleEndSession}>
          End Session
        </button>
      </header>

      {stats && (
        <div className="stats">
          <span>Recorded: {stats.recorded_count}</span>
          <span>Skipped: {stats.skipped_count}</span>
          <span>Remaining: {stats.prompts_remaining_in_session}</span>
          <span>Duration: {Math.round(stats.total_duration_seconds)}s</span>
        </div>
      )}

      <main>
        <div className={`prompt-card ${isRecording ? 'recording' : ''}`}>
          {prompt?.text ? (
            <>
              <div className="prompt-id">Prompt #{prompt.id}</div>
              <div className="prompt-text">{prompt.text}</div>
            </>
          ) : (
            <div className="prompt-text">{status}</div>
          )}
        </div>

        {validationResult && (
          <div className={`validation ${validationResult.accepted ? 'accepted' : 'rejected'}`}>
            <h3>{validationResult.accepted ? 'Accepted' : 'Rejected'}</h3>
            <div>Duration: {validationResult.duration_seconds.toFixed(2)}s</div>
            <div>RMS: {validationResult.rms_energy.toFixed(4)}</div>
            <div>Peak: {validationResult.peak_amplitude.toFixed(4)}</div>
            {validationResult.issues && validationResult.issues.length > 0 && (
              <div className="issues">Issues: {validationResult.issues.join(', ')}</div>
            )}
          </div>
        )}

        <div className="controls">
          <div className="status">{status}</div>
          <div className="indicator">
            <div className={`record-light ${isRecording ? 'on' : ''}`} />
            <span>{isRecording ? 'Recording' : 'Ready'}</span>
          </div>
        </div>

        <div className="shortcuts">
          <div className="shortcut"><kbd>Space</kbd> Toggle Record</div>
          <div className="shortcut"><kbd>S</kbd> or <kbd>→</kbd> Skip</div>
          <div className="shortcut"><kbd>R</kbd> Redo Last</div>
          <div className="shortcut"><kbd>P</kbd> Play Back</div>
        </div>
      </main>

      <audio ref={audioRef} onEnded={() => setStatus('Playback finished')} />

      <style>{`
        .recorder {
          max-width: 800px;
          margin: 0 auto;
          padding: 20px;
          font-family: system-ui, -apple-system, sans-serif;
        }

        header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
          padding-bottom: 15px;
          border-bottom: 1px solid #e0e0e0;
        }

        .header-left {
          text-align: left;
        }

        h1 {
          margin: 0 0 5px 0;
          font-size: 1.3em;
        }

        .session-info {
          font-size: 0.8em;
          color: #666;
        }

        .btn-end-session {
          padding: 8px 16px;
          background: #f5f5f5;
          border: 1px solid #ddd;
          border-radius: 6px;
          cursor: pointer;
          font-size: 0.85em;
          color: #666;
        }
        .btn-end-session:hover {
          background: #e0e0e0;
          color: #333;
        }

        .stats {
          display: flex;
          justify-content: center;
          gap: 20px;
          margin-bottom: 20px;
          padding: 10px;
          background: #f5f5f5;
          border-radius: 8px;
          font-size: 0.9em;
        }

        .prompt-card {
          background: #fff;
          border: 2px solid #ddd;
          border-radius: 12px;
          padding: 40px;
          text-align: center;
          min-height: 150px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          transition: border-color 0.2s;
        }

        .prompt-card.recording {
          border-color: #ff4444;
          background: #fff5f5;
        }

        .prompt-id {
          font-size: 0.8em;
          color: #666;
          margin-bottom: 10px;
        }

        .prompt-text {
          font-size: 1.5em;
          line-height: 1.4;
        }

        .validation {
          margin-top: 20px;
          padding: 15px;
          border-radius: 8px;
          text-align: center;
        }

        .validation.accepted {
          background: #d4edda;
          color: #155724;
        }

        .validation.rejected {
          background: #f8d7da;
          color: #721c24;
        }

        .validation h3 {
          margin: 0 0 10px 0;
        }

        .issues {
          margin-top: 10px;
          font-weight: bold;
        }

        .controls {
          margin-top: 30px;
          text-align: center;
        }

        .status {
          font-size: 0.9em;
          color: #666;
          margin-bottom: 15px;
        }

        .indicator {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
        }

        .record-light {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: #ccc;
          transition: background 0.2s;
        }

        .record-light.on {
          background: #ff4444;
          animation: pulse 1s infinite;
        }

        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }

        .shortcuts {
          margin-top: 30px;
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 15px;
          font-size: 0.8em;
          color: #666;
        }

        .shortcut {
          display: flex;
          align-items: center;
          gap: 5px;
        }

        kbd {
          background: #f0f0f0;
          border: 1px solid #ccc;
          border-radius: 4px;
          padding: 2px 6px;
          font-family: inherit;
          font-size: 0.9em;
        }
      `}</style>
    </div>
  );
}
