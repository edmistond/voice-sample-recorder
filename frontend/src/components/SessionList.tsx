import { useState } from 'react';
import { useSessionsList, SessionListItem } from '../hooks/useSessionsList';
import { DeleteConfirmModal } from './DeleteConfirmModal';

interface SessionListProps {
  onNewSession: () => void;
  onResumeSession: (sessionId: string) => void;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}m ${secs}s`;
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function SessionCard({ session, onResume, onEnd, onDelete }: {
  session: SessionListItem;
  onResume: (id: string) => void;
  onEnd: (id: string) => void;
  onDelete: (session: SessionListItem) => void;
}) {
  const progress = session.recorded_count + session.skipped_count;
  const total = progress + session.remaining_count;
  const progressPercent = total > 0 ? (progress / total) * 100 : 0;

  return (
    <div className={`session-card ${session.is_ended ? 'ended' : 'active'}`}>
      <div className="session-header">
        <h3 className="session-name">{session.name}</h3>
        <span className={`session-badge ${session.is_ended ? 'ended' : 'active'}`}>
          {session.is_ended ? 'Ended' : 'Active'}
        </span>
      </div>

      <div className="session-meta">
        <div>Started: {formatDate(session.started_at)}</div>
        <div>Mic: {session.mic_device_name || 'Unknown'}</div>
        {session.is_ended && session.ended_at && (
          <div>Ended: {formatDate(session.ended_at)}</div>
        )}
      </div>

      <div className="session-stats">
        <div className="stat">
          <span className="stat-value">{session.recorded_count}</span>
          <span className="stat-label">Recorded</span>
        </div>
        <div className="stat">
          <span className="stat-value">{session.skipped_count}</span>
          <span className="stat-label">Skipped</span>
        </div>
        <div className="stat">
          <span className="stat-value">{session.remaining_count}</span>
          <span className="stat-label">Remaining</span>
        </div>
        <div className="stat">
          <span className="stat-value">{formatDuration(session.total_duration_seconds)}</span>
          <span className="stat-label">Duration</span>
        </div>
      </div>

      <div className="progress-bar">
        <div
          className="progress-fill"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <div className="session-actions">
        <button
          className="btn-primary"
          onClick={() => onResume(session.id)}
          disabled={session.remaining_count === 0}
        >
          {session.recorded_count === 0 ? 'Start' : 'Resume'}
        </button>
        {!session.is_ended && (
          <button
            className="btn-secondary"
            onClick={() => onEnd(session.id)}
          >
            End Session
          </button>
        )}
        <button
          className="btn-delete"
          onClick={() => onDelete(session)}
          title="Permanently delete this session and all its recordings"
        >
          Delete
        </button>
      </div>

      <style>{`
        .session-card {
          background: #fff;
          border: 2px solid #e0e0e0;
          border-radius: 12px;
          padding: 20px;
          margin-bottom: 16px;
          transition: border-color 0.2s;
        }
        .session-card.active {
          border-color: #4CAF50;
        }
        .session-card.ended {
          opacity: 0.8;
        }
        .session-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 12px;
        }
        .session-name {
          margin: 0;
          font-size: 1.2em;
          word-break: break-all;
        }
        .session-badge {
          padding: 4px 12px;
          border-radius: 12px;
          font-size: 0.8em;
          font-weight: bold;
        }
        .session-badge.active {
          background: #4CAF50;
          color: white;
        }
        .session-badge.ended {
          background: #9e9e9e;
          color: white;
        }
        .session-meta {
          font-size: 0.85em;
          color: #666;
          margin-bottom: 16px;
        }
        .session-meta div {
          margin-bottom: 4px;
        }
        .session-stats {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 12px;
          margin-bottom: 16px;
        }
        .stat {
          text-align: center;
          padding: 8px;
          background: #f5f5f5;
          border-radius: 8px;
        }
        .stat-value {
          display: block;
          font-size: 1.5em;
          font-weight: bold;
          color: #333;
        }
        .stat-label {
          display: block;
          font-size: 0.75em;
          color: #666;
          margin-top: 4px;
        }
        .progress-bar {
          height: 8px;
          background: #e0e0e0;
          border-radius: 4px;
          overflow: hidden;
          margin-bottom: 16px;
        }
        .progress-fill {
          height: 100%;
          background: #4CAF50;
          transition: width 0.3s;
        }
        .session-actions {
          display: flex;
          gap: 12px;
        }
        .btn-primary, .btn-secondary {
          padding: 10px 20px;
          border: none;
          border-radius: 6px;
          cursor: pointer;
          font-size: 0.9em;
          transition: opacity 0.2s;
        }
        .btn-primary {
          background: #2196F3;
          color: white;
          flex: 1;
        }
        .btn-primary:hover:not(:disabled) {
          background: #1976D2;
        }
        .btn-primary:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .btn-secondary {
          background: #f5f5f5;
          color: #333;
        }
        .btn-secondary:hover {
          background: #e0e0e0;
        }
        .btn-delete {
          padding: 10px 20px;
          background: #ffcdd2;
          color: #c62828;
          border: 1px solid #ef5350;
          border-radius: 6px;
          cursor: pointer;
          font-size: 0.9em;
          transition: background 0.2s;
        }
        .btn-delete:hover {
          background: #ef5350;
          color: white;
        }
      `}</style>
    </div>
  );
}

export function SessionList({ onNewSession, onResumeSession }: SessionListProps) {
  const { sessions, loading, error, endSession, refresh, deleteSession } = useSessionsList();
  const [sessionToDelete, setSessionToDelete] = useState<SessionListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const activeSessions = sessions.filter(s => !s.is_ended);
  const endedSessions = sessions.filter(s => s.is_ended);

  const handleEnd = async (sessionId: string) => {
    if (confirm('End this session? You can resume it later.')) {
      await endSession(sessionId);
    }
  };

  const handleDeleteClick = (session: SessionListItem) => {
    setSessionToDelete(session);
  };

  const handleConfirmDelete = async () => {
    if (!sessionToDelete) return;
    setIsDeleting(true);
    const success = await deleteSession(sessionToDelete.id);
    setIsDeleting(false);
    if (success) {
      setSessionToDelete(null);
    }
  };

  const handleCancelDelete = () => {
    setSessionToDelete(null);
  };

  return (
    <div className="session-list">
      <header>
        <h1>Voice Sample Recorder</h1>
        <div className="header-actions">
          <button className="btn-refresh" onClick={refresh} title="Refresh list">
            ↻
          </button>
          <button className="btn-new-session" onClick={onNewSession}>
            + Start New Session
          </button>
        </div>
      </header>

      {sessionToDelete && (
        <DeleteConfirmModal
          sessionId={sessionToDelete.id}
          sessionName={sessionToDelete.name}
          onConfirm={handleConfirmDelete}
          onCancel={handleCancelDelete}
          isDeleting={isDeleting}
        />
      )}

      {loading && <div className="loading">Loading sessions...</div>}
      {error && <div className="error">Error: {error}</div>}

      {!loading && !error && (
        <>
          {activeSessions.length > 0 && (
            <section>
              <h2>Active Sessions ({activeSessions.length})</h2>
              {activeSessions.map(session => (
                <SessionCard
                  key={session.id}
                  session={session}
                  onResume={onResumeSession}
                  onEnd={handleEnd}
                  onDelete={handleDeleteClick}
                />
              ))}
            </section>
          )}

          {endedSessions.length > 0 && (
            <section className="ended-section">
              <h2>Recent Sessions ({endedSessions.length})</h2>
              {endedSessions.slice(0, 10).map(session => (
                <SessionCard
                  key={session.id}
                  session={session}
                  onResume={onResumeSession}
                  onEnd={handleEnd}
                  onDelete={handleDeleteClick}
                />
              ))}
            </section>
          )}

          {sessions.length === 0 && (
            <div className="empty-state">
              <p>No sessions yet.</p>
              <p>Click "Start New Session" to begin recording.</p>
            </div>
          )}
        </>
      )}

      <style>{`
        .session-list {
          max-width: 800px;
          margin: 0 auto;
          padding: 20px;
          font-family: system-ui, -apple-system, sans-serif;
        }
        header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 30px;
          padding-bottom: 20px;
          border-bottom: 2px solid #e0e0e0;
        }
        .header-actions {
          display: flex;
          gap: 10px;
          align-items: center;
        }
        h1 {
          margin: 0;
          font-size: 1.5em;
        }
        h2 {
          font-size: 1.1em;
          color: #666;
          margin: 20px 0 12px 0;
        }
        .btn-refresh {
          padding: 12px 16px;
          background: #f5f5f5;
          border: 1px solid #ddd;
          border-radius: 6px;
          font-size: 1em;
          cursor: pointer;
          transition: background 0.2s;
        }
        .btn-refresh:hover {
          background: #e0e0e0;
        }
        .btn-new-session {
          padding: 12px 24px;
          background: #4CAF50;
          color: white;
          border: none;
          border-radius: 6px;
          font-size: 1em;
          cursor: pointer;
          transition: background 0.2s;
        }
        .btn-new-session:hover {
          background: #45a049;
        }
        .loading, .error, .empty-state {
          text-align: center;
          padding: 40px;
          color: #666;
        }
        .error {
          color: #f44336;
        }
        .ended-section {
          margin-top: 30px;
          padding-top: 20px;
          border-top: 1px solid #e0e0e0;
        }
      `}</style>
    </div>
  );
}
