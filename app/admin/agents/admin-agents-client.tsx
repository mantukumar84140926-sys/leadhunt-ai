"use client";

import { useCallback, useEffect, useState } from "react";

type Agent = { agent_key: string; display_name: string; responsibility: string; enabled: boolean; approval_required: boolean };
type Run = { id: string; agent_key: string; status: string; output: Record<string, unknown>; error_message: string; created_at: string };
type Snapshot = { agents: Agent[]; runs: Run[]; events: Array<{ id: number; agent_key: string; event_type: string; message: string; created_at: string }> };

export default function AdminAgentsClient() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [masterReport, setMasterReport] = useState<Record<string, unknown> | null>(null);
  const [agentReports, setAgentReports] = useState<Record<string, Record<string, unknown>>>({});
  const [runningAgent, setRunningAgent] = useState("");

  const refresh = useCallback(async () => {
    const response = await fetch("/api/admin/agents", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load internal agents.");
    setSnapshot(data as Snapshot);
  }, []);

  useEffect(() => { void refresh().catch(err => setError(err instanceof Error ? err.message : "Could not load internal agents.")); }, [refresh]);

  async function runMasterReview() {
    if (busy) return;
    setBusy(true); setError(""); setMessage("Master CEO Agent is reviewing internal operations and preparing priorities.");
    try {
      const response = await fetch("/api/admin/agents/orchestrate", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Master review failed.");
      setMasterReport(data.report as Record<string, unknown>);
      setMessage("Master CEO review completed. It made no external changes.");
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Master review failed."); }
    finally { setBusy(false); }
  }

  async function runInternalAgent(agentKey: string) {
    if (busy) return;
    setBusy(true); setRunningAgent(agentKey); setError(""); setMessage("Internal agent is executing its operational workflow. External actions remain disabled.");
    try {
      const response = await fetch("/api/admin/agents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agentKey, action: "run" }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Internal agent execution failed.");
      setAgentReports(current => ({ ...current, [agentKey]: data.report as Record<string, unknown> }));
      setMessage("Agent run completed and its report was saved. No external message, payment or publishing action was performed.");
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Internal agent execution failed."); }
    finally { setBusy(false); setRunningAgent(""); }
  }

  async function runSeoAudit() {
    if (busy) return;
    setBusy(true); setError(""); setMessage("Master SEO Agent is checking the public site. This is read-only.");
    try {
      const response = await fetch("/api/admin/agents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agentKey: "master_seo", action: "run_read_only_audit" }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "SEO audit failed.");
      setReport(data.report as Record<string, unknown>);
      setMessage("SEO audit completed. No website content or settings were changed.");
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "SEO audit failed."); }
    finally { setBusy(false); }
  }

  const latestFor = (key: string) => snapshot?.runs.find(run => run.agent_key === key);
  const masterAgent = snapshot?.agents.find(agent => agent.agent_key === "ceo_orchestrator");
  const businessAgents = snapshot?.agents.filter(agent => agent.agent_key !== "ceo_orchestrator") || [];
  const summary = report?.summary as { pagesChecked?: number; high?: number; medium?: number; low?: number } | undefined;
  const findings = Array.isArray(report?.findings) ? report.findings as Array<{ severity: string; code: string; message: string; url: string }> : [];

  return <main className="dashboard-shell">
    <section className="panel">
      <div className="panel-title"><div><span className="panel-icon purple">✦</span><div><h2>LeadHut Internal AI Operations</h2><p>Owner-only control room · 1 master + 12 internal agents · 6 customer agents are separate</p></div></div><span className="step-pill">INTERNAL</span></div>
      <div className="buyer-plan-note"><b>System boundary:</b> These agents operate LeadHut AI itself. They cannot read customer workspaces or send customer campaigns.</div>
      {error && <p className="buyer-search-error" role="alert">{error}</p>}
      {message && <p className="buyer-plan-note" role="status">{message}</p>}
      <div className="buyer-plan-note"><b>Master Agent · 01</b><p>{masterAgent?.responsibility || "Master orchestrator definition is loading."}</p><small>Read-only coordination runtime enabled · external actions remain approval-gated.</small><button type="button" className="btn btn-primary" onClick={runMasterReview} disabled={busy}>{busy ? "Reviewing..." : "Run Master operations review →"}</button></div>
      <h3>12 Internal Business Agents</h3>
      <div className="buyer-segment-grid">
        {businessAgents.map((agent, index) => {
          const run = latestFor(agent.agent_key);
          const savedReport = agentReports[agent.agent_key] || run?.output;
          return <article className="buyer-segment" key={agent.agent_key}>
            <span className="buyer-segment-number">INTERNAL AGENT {String(index + 1).padStart(2, "0")}</span>
            <h3>{agent.display_name}</h3>
            <p>{agent.responsibility}</p>
            <small>{run ? "Latest run: " + run.status : "Not connected · setup pending"}</small>
            {agent.agent_key === "master_seo"
              ? <button type="button" className="btn btn-primary" onClick={runSeoAudit} disabled={busy}>{busy ? "Auditing..." : "Run read-only SEO audit →"}</button>
              : <button type="button" className="btn btn-primary" onClick={() => runInternalAgent(agent.agent_key)} disabled={busy}>{runningAgent === agent.agent_key ? "Running..." : "Run agent →"}</button>}
            {savedReport && Object.keys(savedReport).length > 0 && <details><summary>Latest execution report</summary><pre className="buyer-agent-report">{JSON.stringify(savedReport, null, 2)}</pre></details>}
          </article>;
        })}
      </div>
      {masterReport && <div className="buyer-live-results"><b>Master CEO Orchestrator — operations report</b><p>Configured: {(masterReport.internalAgents as { configured?: number } | undefined)?.configured ?? 0} · with recorded runs: {(masterReport.internalAgents as { withRecordedRuns?: number } | undefined)?.withRecordedRuns ?? 0}</p><b>Priority action plan</b>{(Array.isArray(masterReport.priorities) ? masterReport.priorities : []).map((item, index) => { const task = item as { priority: string; task: string; reason: string }; return <article key={task.priority + index}><b>{task.priority} · {task.task}</b><p>{task.reason}</p></article>; })}<small>Read-only report; no customer workflow or external channel was triggered.</small></div>}
      {report && <div className="buyer-live-results">
        <b>Master SEO Agent — latest report</b>
        <p>{summary?.pagesChecked ?? 0} pages checked · {summary?.high ?? 0} high · {summary?.medium ?? 0} medium · {summary?.low ?? 0} low findings</p>
        {findings.length ? findings.slice(0, 30).map((item, index) => <article key={item.code + item.url + index}><b>{item.severity.toUpperCase()} · {item.code}</b><p>{item.message}</p><small>{item.url}</small></article>) : <p>No technical findings were detected in the checked pages.</p>}
        <small>Read-only report. Search Console integration is not connected yet.</small>
      </div>}
      <div className="buyer-live-results"><b>Internal activity log</b>{snapshot?.events?.length ? snapshot.events.slice(0, 15).map(item => <article key={item.id}><b>{item.agent_key.replaceAll("_", " ")} · {item.event_type}</b><p>{item.message}</p><small>{new Date(item.created_at).toLocaleString()}</small></article>) : <p>No internal agent activity recorded yet.</p>}</div>
    </section>
  </main>;
}
