import { useMemo, useState } from "react";

import type { SessionSummary } from "../../shared/trace";

const INITIAL_SESSION_COUNT = 8;

interface SessionListProps {
  sessions: SessionSummary[];
  attentionSessionIds: string[];
  selectedId: string | null;
  loading: boolean;
  error: string | null;
  onSelect: (id: string) => void;
  onShowAttention: () => void;
  onRetry: () => void;
}

function basename(path: string | null): string {
  if (!path) return "Unknown workspace";
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

function relativeTime(startMs: number | null): string {
  if (!startMs) return "Unknown time";
  const seconds = Math.max(0, Math.floor((Date.now() - startMs) / 1_000));
  if (seconds < 60) return "just now";
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)}h ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
}

function duration(durationMs: number | null): string {
  if (durationMs === null) return "—";
  const seconds = Math.floor(durationMs / 1_000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function FolderIcon({ open }: { open: boolean }) {
  return open ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8.5h6l1.8 2h8.2l-2 8.5H4.5z" /><path d="M3.5 8.5V6.2h6.1l1.7 2.3" /></svg> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.3h6l1.8 2h9.2v8.5H3.5z" /><path d="M3.5 7.3V5.5h6.1l1.7 1.8" /></svg>;
}

export function SessionList({ sessions, attentionSessionIds, selectedId, loading, error, onSelect, onShowAttention, onRetry }: SessionListProps) {
  const [query, setQuery] = useState("");
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(() => new Set());
  const [expandedSessionLists, setExpandedSessionLists] = useState<Set<string>>(() => new Set());
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return sessions;
    return sessions.filter((session) => `${session.title} ${session.cwd ?? ""}`.toLocaleLowerCase().includes(normalized));
  }, [query, sessions]);
  const groups = useMemo(() => {
    const grouped = new Map<string, SessionSummary[]>();
    filtered.forEach((session) => {
      const project = basename(session.cwd);
      const entries = grouped.get(project) ?? [];
      entries.push(session);
      grouped.set(project, entries);
    });
    return [...grouped.entries()];
  }, [filtered]);
  const attention = useMemo(() => {
    const byId = new Map(sessions.map((session) => [session.id, session]));
    return attentionSessionIds.map((id) => byId.get(id)).filter((session): session is SessionSummary => Boolean(session)).slice(0, 5);
  }, [attentionSessionIds, sessions]);
  const toggleProject = (project: string) => {
    setExpandedProjects((current) => {
      const next = new Set(current);
      next.has(project) ? next.delete(project) : next.add(project);
      return next;
    });
  };
  const showAllSessions = (project: string) => {
    setExpandedSessionLists((current) => new Set(current).add(project));
  };

  return (
    <div className="session-browser">
      {attention.length > 0 && <section className="rail-attention" aria-label="Needs Attention">
        <div className="rail-attention-heading"><span>NEEDS ATTENTION</span><button onClick={onShowAttention}>View all</button></div>
        {attention.map((session) => <button className="rail-attention-row" key={session.id} onClick={() => onSelect(session.id)}><span className={`state-dot is-${session.attention.highestSeverity ?? "information"}`} /><span>{session.title}</span><small>{session.attention.score}</small></button>)}
      </section>}
      <label className="search-field">
        <span className="search-icon" aria-hidden="true">⌕</span>
        <input aria-label="Search sessions" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search sessions" />
      </label>

      {loading && sessions.length === 0 && <div className="session-placeholder">Reading local history…</div>}
      {error && (
        <div className="rail-error" role="alert">
          <span>{error}</span>
          <button onClick={() => void onRetry()}>Retry</button>
        </div>
      )}
      {!loading && !error && sessions.length === 0 && <div className="session-placeholder">No Codex sessions found.</div>}
      {!loading && !error && sessions.length > 0 && filtered.length === 0 && <div className="session-placeholder">No matching sessions.</div>}

      <div className="session-list" aria-label="Recent Codex sessions">
        {groups.map(([project, projectSessions]) => {
          const expanded = expandedProjects.has(project);
          const revealAll = query.trim().length > 0 || expandedSessionLists.has(project);
          const visibleSessions = revealAll ? projectSessions : projectSessions.slice(0, INITIAL_SESSION_COUNT);
          const hiddenCount = projectSessions.length - visibleSessions.length;
          return (
          <section className="project-group" key={project}>
            <button className="project-group-toggle" aria-expanded={expanded} onClick={() => toggleProject(project)}>
              <span className="project-folder" aria-hidden="true"><FolderIcon open={expanded} /></span><span>{project}</span><small>{projectSessions.length}</small>
            </button>
            {expanded && visibleSessions.map((session) => (
              <button
                className={`session-row ${selectedId === session.id ? "is-selected" : ""}`}
                key={session.id}
                onClick={() => onSelect(session.id)}
              >
                <span className="session-row-top">
                  <span className="session-title">{session.title}</span>
                  <span className={`state-dot is-${session.state}`} title={session.state} />
                </span>
                <span className="session-meta"><span>{relativeTime(session.startMs)}</span><span>{duration(session.metrics?.durationMs ?? null)}</span></span>
                <span className="session-meta"><span>{session.metrics?.toolCount ?? 0} tool calls</span><span>{session.warningCount ? `${session.warningCount} warnings` : ""}</span></span>
              </button>
            ))}
            {expanded && hiddenCount > 0 && (
              <button className="show-more-sessions" onClick={() => showAllSessions(project)}>
                Show more ({hiddenCount})
              </button>
            )}
          </section>
        );
        })}
      </div>
    </div>
  );
}
