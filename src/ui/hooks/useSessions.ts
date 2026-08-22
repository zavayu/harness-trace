import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { DiagnosticPageResponse, DiagnosticSeverity, DiagnosticSort } from "../../shared/diagnostics";
import type { SessionDetail, SessionResponse, SessionSummary, SessionsResponse, TranscriptEntryKind, TranscriptPageResponse } from "../../shared/trace";

interface SessionsState {
  sessions: SessionSummary[];
  attentionSessionIds: string[];
  version: string | null;
  loading: boolean;
  error: string | null;
}

export function useSessions(pollMs = 5_000) {
  const [state, setState] = useState<SessionsState>({ sessions: [], attentionSessionIds: [], version: null, loading: true, error: null });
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
        return { sessions: data.sessions, attentionSessionIds: data.attentionSessionIds, version: data.version, loading: false, error: null };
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
  const [session, setSession] = useState<SessionDetail | null>(null);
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
    const isRefreshingCurrent = session?.id === sessionId;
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
        if (!isRefreshingCurrent) setSession(null);
        setError(error instanceof Error ? error.message : "Unable to load this session.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [sessionId, version]);

  return { session, loading, error };
}

const PAGE_SIZES = [10, 25, 50, 100] as const;

interface TranscriptState {
  data: TranscriptPageResponse | null;
  loading: boolean;
  error: string | null;
}

export function useTranscript(sessionId: string | null, sessionVersion: string | null) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [kinds, setKinds] = useState<Set<TranscriptEntryKind>>(() => new Set());
  const [failedToolsOnly, setFailedToolsOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(25);
  const [focusTurnId, setFocusTurnId] = useState<string | null>(null);
  const [state, setState] = useState<TranscriptState>({ data: null, loading: false, error: null });
  const kindsKey = useMemo(() => [...kinds].sort().join(","), [kinds]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 150);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setQuery("");
    setDebouncedQuery("");
    setKinds(new Set());
    setFailedToolsOnly(false);
    setPage(1);
    setPageSize(25);
    setFocusTurnId(null);
    setState({ data: null, loading: false, error: null });
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || !sessionVersion) return;
    const controller = new AbortController();
    setState((previous) => ({ ...previous, loading: true, error: null }));
    const search = new URLSearchParams({
      id: sessionId,
      query: debouncedQuery,
      kinds: kindsKey,
      failedToolsOnly: String(failedToolsOnly),
      page: String(page),
      pageSize: String(pageSize),
    });
    if (focusTurnId) search.set("focusTurnId", focusTurnId);
    void (async () => {
      try {
        const response = await fetch(`/api/transcript?${search.toString()}`, { signal: controller.signal });
        if (response.status === 404) throw new Error("This session is no longer available.");
        if (!response.ok) throw new Error(`Transcript request failed (${response.status}).`);
        const data = await response.json() as TranscriptPageResponse;
        setState({ data, loading: false, error: null });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState((previous) => ({ ...previous, loading: false, error: error instanceof Error ? error.message : "Unable to load this transcript page." }));
      }
    })();
    return () => controller.abort();
  }, [debouncedQuery, failedToolsOnly, focusTurnId, kindsKey, page, pageSize, sessionId, sessionVersion]);

  const toggleKind = useCallback((kind: TranscriptEntryKind) => {
    setKinds((current) => {
      const next = new Set(current);
      next.has(kind) ? next.delete(kind) : next.add(kind);
      return next;
    });
    setPage(1);
  }, []);
  const toggleFailedTools = useCallback(() => {
    setFailedToolsOnly((value) => !value);
    setPage(1);
  }, []);
  const changeQuery = useCallback((value: string) => {
    setQuery(value);
    setPage(1);
  }, []);
  const changePageSize = useCallback((value: number) => {
    if (!PAGE_SIZES.includes(value as (typeof PAGE_SIZES)[number])) return;
    setPageSize(value as (typeof PAGE_SIZES)[number]);
    setPage(1);
  }, []);
  const focusTurn = useCallback((turnId: string | null) => {
    setQuery("");
    setDebouncedQuery("");
    setKinds(new Set());
    setFailedToolsOnly(false);
    setPage(1);
    setFocusTurnId(turnId);
  }, []);

  return {
    ...state,
    query,
    kinds,
    failedToolsOnly,
    page,
    pageSize,
    setPage,
    setQuery: changeQuery,
    toggleKind,
    toggleFailedTools,
    setPageSize: changePageSize,
    focusTurn,
  };
}

export function useDiagnostics(sessionId: string | null, reportVersion: string | null) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [severities, setSeverities] = useState<Set<DiagnosticSeverity>>(() => new Set());
  const [sort, setSort] = useState<DiagnosticSort>("priority");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(25);
  const [state, setState] = useState<{ data: DiagnosticPageResponse | null; loading: boolean; error: string | null }>({ data: null, loading: false, error: null });
  const severityKey = useMemo(() => [...severities].sort().join(","), [severities]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 150);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setQuery(""); setDebouncedQuery(""); setSeverities(new Set()); setSort("priority"); setPage(1); setPageSize(25);
    setState({ data: null, loading: false, error: null });
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || !reportVersion) return;
    const controller = new AbortController();
    setState((previous) => ({ ...previous, loading: true, error: null }));
    const params = new URLSearchParams({ id: sessionId, query: debouncedQuery, severities: severityKey, sort, page: String(page), pageSize: String(pageSize) });
    void (async () => {
      try {
        const response = await fetch(`/api/diagnostics?${params.toString()}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`Diagnostics request failed (${response.status}).`);
        setState({ data: await response.json() as DiagnosticPageResponse, loading: false, error: null });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState((previous) => ({ ...previous, loading: false, error: error instanceof Error ? error.message : "Unable to load diagnostics." }));
      }
    })();
    return () => controller.abort();
  }, [debouncedQuery, page, pageSize, reportVersion, sessionId, severityKey, sort]);

  return {
    ...state, query, severities, sort, page, pageSize, setPage,
    setQuery: (value: string) => { setQuery(value); setPage(1); },
    toggleSeverity: (severity: DiagnosticSeverity) => { setSeverities((current) => { const next = new Set(current); next.has(severity) ? next.delete(severity) : next.add(severity); return next; }); setPage(1); },
    setSort: (value: DiagnosticSort) => { setSort(value); setPage(1); },
    setPageSize: (value: number) => { if (PAGE_SIZES.includes(value as (typeof PAGE_SIZES)[number])) { setPageSize(value as (typeof PAGE_SIZES)[number]); setPage(1); } },
  };
}
