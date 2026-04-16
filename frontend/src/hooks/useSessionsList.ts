import { useState, useEffect, useCallback } from 'react';

export interface SessionListItem {
  id: string;
  name: string;
  started_at: string;
  ended_at: string | null;
  mic_device_name: string;
  recorded_count: number;
  skipped_count: number;
  remaining_count: number;
  total_duration_seconds: number;
  is_ended: boolean;
  last_activity_at: string;
}

export function useSessionsList() {
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      console.log('[Sessions] Fetching sessions...');
      const response = await fetch('/api/sessions');
      console.log('[Sessions] Response status:', response.status);
      if (!response.ok) {
        const text = await response.text();
        console.error('[Sessions] Error response:', text);
        throw new Error(`Failed to load sessions: ${response.status}`);
      }
      const data = await response.json();
      console.log('[Sessions] Loaded', data?.length || 0, 'sessions');
      setSessions(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('[Sessions] Error loading sessions:', err);
      setError(err instanceof Error ? err.message : 'Unknown error');
      setSessions([]); // Ensure sessions is always an array
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const endSession = useCallback(async (sessionId: string) => {
    try {
      const response = await fetch(`/api/session/${sessionId}/end`, {
        method: 'POST'
      });
      if (!response.ok) {
        throw new Error('Failed to end session');
      }
      // Refresh the list
      await loadSessions();
      return true;
    } catch (err) {
      console.error('Failed to end session:', err);
      return false;
    }
  }, [loadSessions]);

  const deleteSession = useCallback(async (sessionId: string) => {
    try {
      const response = await fetch(`/api/session/${sessionId}`, {
        method: 'DELETE'
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Failed to delete session: ${text}`);
      }
      const result = await response.json();
      console.log(`[Sessions] Deleted session ${sessionId}, removed ${result.filesRemoved} files`);
      // Refresh the list
      await loadSessions();
      return true;
    } catch (err) {
      console.error(`[Sessions] Error deleting session: ${err}`);
      return false;
    }
  }, [loadSessions]);

  return {
    sessions,
    loading,
    error,
    refresh: loadSessions,
    endSession,
    deleteSession
  };
}
