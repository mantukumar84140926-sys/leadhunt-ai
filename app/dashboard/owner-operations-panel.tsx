"use client";

import { useCallback, useEffect, useState } from "react";

type AgentReport = {
  agentKey: string;
  name: string;
  enabled: boolean;
  runsLast24Hours: number;
  failuresLast24Hours: number;
  currentlyRunning: number;
  lastFinishedAt: string | null;
};
type Report = {
  internalAgentsExpected: number;
  internalAgentsRegistered: number;
  enabledAgents: number;
  runsLast24Hours: number;
  failuresLast24Hours: number;
  pendingApprovals: number;
  agents: AgentReport[];
};

export default function OwnerOperationsPanel() {
  const [report, setReport] = useState<Report | null>(null);
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/internal-agents/ceo", { cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        setHidden(true);
        return;
      }
      const data = await response.json() as { report?: Report; error?: string };
      if (!response.ok || !data.report) throw new Error(data.error || "Operations report is not available.");
      setReport(data.report);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Operations report is not available.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 30_000);
    return () => window.clearInterval(interval);
  }, [refresh]);
  if (hidden) return null;

  return (
    <section className="panel owner-operations-panel" aria-labelledby="owner-operations-title">
      <div className="panel-title">
        <div><div><h2 id="owner-operations-title">Master CEO · Internal operations</h2><p>Read-only report for the 12 internal business agents.</p></div></div>
        <button type="button" className="help-button" onClick={() => void refresh()} disabled={loading}>{loading ? "Refreshing..." : "Refresh report"}</button>
      </div>
      {error && <p role="status">{error}</p>}
      {report && <>
        <div className="stat-grid">
          <div className="stat-card"><span>Agents enabled</span><strong>{report.enabledAgents} / {report.internalAgentsExpected}</strong></div>
          <div className="stat-card"><span>Runs in 24 hours</span><strong>{report.runsLast24Hours}</strong></div>
          <div className="stat-card"><span>Failures in 24 hours</span><strong>{report.failuresLast24Hours}</strong></div>
          <div className="stat-card"><span>Running now</span><strong>{report.agents.reduce((total, agent) => total + agent.currentlyRunning, 0)}</strong></div>
          <div className="stat-card"><span>Pending approvals</span><strong>{report.pendingApprovals}</strong></div>
        </div>
        <div className="owner-agent-list">
          {report.agents.map((agent) => <div className="usage-row" key={agent.agentKey}>
            <span>{agent.name}</span>
            <strong>{agent.enabled ? "Enabled" : "Paused"} · {agent.runsLast24Hours} runs · {agent.failuresLast24Hours} failures · {agent.currentlyRunning} running</strong>
            <small>{agent.lastFinishedAt ? "Last completed: " + new Date(agent.lastFinishedAt).toLocaleString() : "No completed run recorded yet"}</small>
          </div>)}
        </div>
      </>}
      <p className="billing-usage-note">This report does not dispatch agents or send emails, social posts, or payments. External actions remain approval-gated.</p>
    </section>
  );
}
