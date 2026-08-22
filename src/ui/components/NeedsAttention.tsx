import { useMemo, useState } from "react";

import type { DiagnosticSeverity } from "../../shared/diagnostics";
import type { SessionSummary } from "../../shared/trace";

interface NeedsAttentionProps {
  sessions: SessionSummary[];
  attentionSessionIds: string[];
  onSelect: (sessionId: string) => void;
}

type Period = "24h" | "7d" | "30d" | "all";

function repository(session: SessionSummary): string {
  return session.cwd?.split(/[\\/]/).filter(Boolean).at(-1) ?? "Unknown workspace";
}

function relativeTime(value: number | null): string {
  if (value === null) return "Unknown activity";
  const seconds = Math.max(0, Math.floor((Date.now() - value) / 1_000));
  if (seconds < 60) return "just now";
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)}h ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
}

function severityRank(severity: DiagnosticSeverity | null): number {
  return severity === "critical" ? 3 : severity === "warning" ? 2 : severity === "information" ? 1 : 0;
}

export function NeedsAttention({ sessions, attentionSessionIds, onSelect }: NeedsAttentionProps) {
  const [project, setProject] = useState("all");
  const [minimumSeverity, setMinimumSeverity] = useState<DiagnosticSeverity | "all">("all");
  const [period, setPeriod] = useState<Period>("all");
  const projects = useMemo(() => [...new Set(sessions.map(repository))].sort((left, right) => left.localeCompare(right)), [sessions]);
  const attention = useMemo(() => {
    const byId = new Map(sessions.map((session) => [session.id, session]));
    const earliest = period === "all" ? null : Date.now() - ({ "24h": 86_400_000, "7d": 604_800_000, "30d": 2_592_000_000 } as const)[period];
    return attentionSessionIds
      .map((id) => byId.get(id))
      .filter((session): session is SessionSummary => Boolean(session))
      .filter((session) => project === "all" || repository(session) === project)
      .filter((session) => minimumSeverity === "all" || severityRank(session.attention.highestSeverity) >= severityRank(minimumSeverity))
      .filter((session) => earliest === null || (session.startMs ?? session.mtimeMs) >= earliest);
  }, [attentionSessionIds, minimumSeverity, period, project, sessions]);

  return <main className="attention-workspace">
    <header className="attention-header">
      <div><span className="eyebrow">SESSION INVESTIGATION</span><h1>Needs Attention</h1><p>Deterministic findings from your local Codex session history. Sessions stay ranked by their recorded diagnostic score.</p></div>
      <span className="attention-count">{attention.length} session{attention.length === 1 ? "" : "s"}</span>
    </header>
    <section className="attention-filters" aria-label="Needs Attention filters">
      <label>Repository<select value={project} onChange={(event) => setProject(event.target.value)}><option value="all">All repositories</option>{projects.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label>Minimum severity<select value={minimumSeverity} onChange={(event) => setMinimumSeverity(event.target.value as DiagnosticSeverity | "all")}><option value="all">Any severity</option><option value="information">Information</option><option value="warning">Warning</option><option value="critical">Critical</option></select></label>
      <label>Activity<select value={period} onChange={(event) => setPeriod(event.target.value as Period)}><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="all">All time</option></select></label>
    </section>
    {attention.length === 0 ? <section className="attention-empty"><h2>No sessions need attention</h2><p>No local sessions match these filters. This is a filtered view, not a health score.</p></section> : <section className="attention-list" aria-label="Sessions needing attention">
      {attention.map((session) => <button className="attention-session" key={session.id} onClick={() => onSelect(session.id)}>
        <span className={`attention-level is-${session.attention.level ?? "none"}`}>{session.attention.level ?? "none"}</span>
        <span className="attention-session-main"><strong>{session.title}</strong><span>{repository(session)} · {relativeTime(session.startMs)}</span><em>{session.attention.leadingFindingTitle ?? "Diagnostic finding"}</em></span>
        <span className="attention-session-meta"><b>{session.attention.highestSeverity ?? "information"}</b><span>{session.attention.findingCount} finding{session.attention.findingCount === 1 ? "" : "s"}</span><span>score {session.attention.score}</span></span>
      </button>)}
    </section>}
  </main>;
}
