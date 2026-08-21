import { useCallback, useEffect, useRef, useState } from "react";

import type { SessionResponse, SessionSummary, SessionsResponse, TraceSession } from "../../shared/trace";

interface SessionsState {
  sessions: SessionSummary[];
  version: string | null;
  loading: boolean;
  error: string | null;
}

export function useSessions(pollMs = 5_000) {
  const [state, setState] = useState<SessionsState>({ sessions: [], version: null, loading: true, error: null });
  const versionRef = useRef<string | null>(null);

  const refetch = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/sessions", { signal });
      if (!response.ok) throw new Error(`Session history request failed (${response.status}).`);
      const data = await response.json() as SessionsResponse;
      setState((previous) => {
        versionRef.current = data.version;
        if (previous.version === data.version) {
          return { ...previous, loading: false, error: null };
        }
        return { sessions: data.sessions, version: data.version, loading: false, error: null };
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setState((previous) => ({ ...previous, loading: false, error: error instanceof Error ? error.message : "Unable to reach local session history." }));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refetch(controller.signal);
    const interval = window.setInterval(() => void refetch(), pollMs);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [pollMs, refetch]);

  return { ...state, refetch, versionRef };
}

export function useSessionDetail(sessionId: string | null, version: string | null) {
  const [session, setSession] = useState<TraceSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId || !version) {
      setSession(null);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const response = await fetch(`/api/session?id=${encodeURIComponent(sessionId)}`, { signal: controller.signal });
        if (response.status === 404) throw new Error("This session is no longer available.");
        if (!response.ok) throw new Error(`Session request failed (${response.status}).`);
        const data = await response.json() as SessionResponse;
        setSession(data.session);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setSession(null);
        setError(error instanceof Error ? error.message : "Unable to load this session.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [sessionId, version]);

  return { session, loading, error };
}
