import { useEffect, useState } from "react";

import { SessionDetail } from "./components/SessionDetail";
import { SessionList } from "./components/SessionList";
import { useSessionDetail, useSessions } from "./hooks/useSessions";

export function App() {
  const { sessions, loading, error, refetch } = useSessions();
  const [theme, setTheme] = useState<"dark" | "light">(() => localStorage.getItem("harness-trace-theme") === "light" ? "light" : "dark");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const selectedSummary = sessions.find((session) => session.id === selectedId) ?? null;
  const detail = useSessionDetail(selectedId, selectedSummary?.sessionVersion ?? null);

  useEffect(() => {
    if (selectedId && !sessions.some((session) => session.id === selectedId)) {
      setSelectedId(null);
      setNotice("The selected session is no longer present in local history.");
    }
  }, [selectedId, sessions]);

  useEffect(() => {
    localStorage.setItem("harness-trace-theme", theme);
  }, [theme]);

  return (
    <div className="app-shell" data-theme={theme}>
      <aside className="session-rail" aria-label="Application navigation">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">HT</div>
          <div>
            <div className="brand-name">Harness Trace</div>
            <div className="local-status"><span /> LOCAL · CODEX</div>
          </div>
          <button className="theme-toggle" type="button" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}>
            <span aria-hidden="true">{theme === "dark" ? "☀" : "◐"}</span>
          </button>
        </div>

        <div className="rail-section">
          <div className="rail-label">SESSIONS</div>
          <SessionList sessions={sessions} selectedId={selectedId} loading={loading} error={error} onSelect={(id) => { setSelectedId(id); setNotice(null); }} onRetry={() => void refetch()} />
        </div>

        <div className="rail-footer">
          <span className="footer-dot" />
          Read-only local trace viewer
        </div>
      </aside>

      {detail.loading && (!detail.session || detail.session.id !== selectedId) && <main className="empty-state"><div className="eyebrow">LOCAL TRACE VIEWER</div><h1>Loading session…</h1></main>}
      {detail.error && <main className="empty-state"><div className="eyebrow">LOCAL TRACE VIEWER</div><h1>Session unavailable</h1><p>{detail.error}</p></main>}
      {!selectedId && !detail.loading && <main className="empty-state">
        <div className="eyebrow">LOCAL TRACE VIEWER</div>
        <h1>Select a Codex session</h1>
        <p>
          {notice ?? "Harness Trace reads local session history without uploading or modifying it."}
        </p>

        <div className="trace-preview" aria-hidden="true">
          <div className="preview-header">
            <span className="preview-status" />
            <span>WAITING FOR LOCAL HISTORY</span>
          </div>
          <div className="preview-row"><span /><i /><b /></div>
          <div className="preview-row"><span /><i /><b /></div>
          <div className="preview-row"><span /><i /><b /></div>
        </div>
      </main>}
      {detail.session && detail.session.id === selectedId && <SessionDetail key={detail.session.id} session={detail.session} refreshing={detail.loading} />}
    </div>
  );
}
