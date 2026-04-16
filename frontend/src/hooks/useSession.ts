import { useState, useCallback } from 'react';

interface SessionData {
  id: string;
  name: string;
  micDeviceName: string;
  micDeviceId: string;
  sampleRate: number;
  channels: number;
}

export function useSession() {
  const [session, setSession] = useState<SessionData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const createSession = useCallback(async (
    micDeviceName: string,
    micDeviceId: string,
    sampleRate: number,
    channels: number
  ) => {
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mic_device_name: micDeviceName,
          mic_device_id: micDeviceId,
          detected_sample_rate: sampleRate,
          detected_channels: channels,
          user_agent: navigator.userAgent,
          notes: ''
        })
      });

      if (!response.ok) {
        throw new Error('Failed to create session');
      }

      const data = await response.json();
      const sessionData: SessionData = {
        id: data.id,
        name: data.name,
        micDeviceName,
        micDeviceId,
        sampleRate,
        channels
      };

      setSession(sessionData);
      setError(null);
      return sessionData;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      return null;
    }
  }, []);

  const endSession = useCallback(async () => {
    if (!session) return;

    try {
      await fetch(`/api/session/${session.id}/end`, {
        method: 'POST'
      });
      setSession(null);
    } catch (err) {
      console.error('Failed to end session:', err);
    }
  }, [session]);

  return {
    session,
    error,
    createSession,
    endSession,
    isActive: session !== null
  };
}
