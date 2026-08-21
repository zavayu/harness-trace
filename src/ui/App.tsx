export function App() {
  return (
    <div className="app-shell">
      <aside className="session-rail" aria-label="Application navigation">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">HT</div>
          <div>
            <div className="brand-name">Harness Trace</div>
            <div className="local-status"><span /> LOCAL · CODEX</div>
          </div>
        </div>

        <div className="rail-section">
          <div className="rail-label">SESSIONS</div>
          <label className="search-field">
            <span className="search-icon" aria-hidden="true">⌕</span>
            <input disabled aria-label="Search sessions" placeholder="Search sessions" />
          </label>
        </div>

        <div className="rail-footer">
          <span className="footer-dot" />
          Read-only local trace viewer
        </div>
      </aside>

      <main className="empty-state">
        <div className="eyebrow">LOCAL TRACE VIEWER</div>
        <h1>Select a Codex session</h1>
        <p>
          Harness Trace will reconstruct locally stored sessions into a clear,
          inspectable record of the work that happened.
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
      </main>
    </div>
  );
}
