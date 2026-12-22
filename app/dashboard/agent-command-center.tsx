"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Agent = { key: string; name: string; availability?: "connected" | "not_connected" };
type Task = { id: string; workflow_id: string; agent_key: string; status: string; input: Record<string, unknown>; output: Record<string, unknown>; error_message: string; attempt_count: number; created_at: string; finished_at: string | null };
type Activity = { id: number; agent_key: string; event_type: string; message: string; details: Record<string, unknown>; created_at: string };
type Reply = { id: string; customer_name: string; customer_message: string; reply_draft: string; status: string; sender_email: string; created_at: string };
type Snapshot = { agents: Agent[]; tasks: Task[]; events: Activity[]; replies: Reply[]; prospects: { total: number; verified: number; average_lead_score: number; average_completeness: number }; freeUsage?: { prospects: number; drafts: number; analyses: number }; freeLimits?: { prospects: number; drafts: number; analyses: number } };
type GmailStatus = { connected: boolean; email?: string | null };

export default function AgentCommandCenter({ cloudToken, website, profile, onProspectsChanged }: { cloudToken: string; website: string; profile?: { businessName?: string; industry?: string; description?: string }; onProspectsChanged?: () => Promise<void> }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [gmailStatus, setGmailStatus] = useState<GmailStatus | null>(null);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [replySyncBusy, setReplySyncBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!cloudToken) return;
    try {
      const headers = { Authorization: "Bearer " + cloudToken };
      const [response, gmailResponse] = await Promise.all([fetch("/api/agents", { headers, cache: "no-store" }), fetch("/api/gmail/connect", { headers, cache: "no-store" })]);
      const data = await response.json();
      if (response.ok && data.ok) setSnapshot(data as Snapshot);
      else setError(data.error || "Could not load live agent activity.");
      if (gmailResponse.ok) { const gmail = await gmailResponse.json(); setGmailStatus({ connected: !!gmail.connected, email: gmail.email || null }); }
    } catch { setError("Live agent activity is temporarily unavailable."); }
  }, [cloudToken]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 8000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function connectGmail() {
    if (!cloudToken || gmailBusy) return;
    setGmailBusy(true); setError(""); setMessage("Preparing secure Gmail authorization...");
    try {
      const response = await fetch("/api/gmail/connect", { method: "POST", headers: { Authorization: "Bearer " + cloudToken } });
      const data = await response.json();
      if (!response.ok || typeof data.authorizationUrl !== "string") throw new Error(data.error || "Could not start Gmail authorization.");
      window.location.assign(data.authorizationUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gmail authorization could not start.");
      setGmailBusy(false);
    }
  }

  async function syncGmailReplies() {
    if (!cloudToken || !gmailStatus?.connected || replySyncBusy) return;
    setReplySyncBusy(true); setError(""); setMessage("Checking replies in previously sent Gmail threads...");
    try {
      const response = await fetch("/api/gmail/sync-replies", {
        method: "POST",
        headers: { Authorization: "Bearer " + cloudToken, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Gmail reply sync failed.");
      setMessage("Checked " + data.threadsChecked + " sent threads · saved " + data.repliesSaved + " new replies · suppressed " + data.optOutsSuppressed + " opt-outs.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gmail reply sync failed.");
    } finally { setReplySyncBusy(false); }
  }

  const runResearch = useCallback(async () => {
    if (!cloudToken || !website || busy) return;
    setBusy(true); setError(""); setMessage("Starting live public-web research...");
    try {
      const response = await fetch("/api/agents", {
        method: "POST",
        headers: { Authorization: "Bearer " + cloudToken, "Content-Type": "application/json" },
        body: JSON.stringify({ website, profile })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The agent workflow failed.");
      setMessage(data.message + " Added " + data.savedProspects + " prospects and " + data.draftsCreated + " drafts.");
      await onProspectsChanged?.();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The agent workflow failed.");
      await refresh();
    } finally { setBusy(false); }
  }, [cloudToken, website, busy, profile, onProspectsChanged, refresh]);

  const autoStartedFor = useRef<string>("");

  useEffect(() => {
    if (!website || !cloudToken || !snapshot || busy || autoStartedFor.current === website) return;
    let currentHost = "";
    try { currentHost = new URL(website).hostname.toLowerCase().replace(/^www\\./, ""); } catch { return; }
    const alreadyResearched = snapshot.tasks.some(task => {
      if (task.agent_key !== "lead_finder" || !["completed", "running"].includes(task.status) || typeof task.input?.website !== "string") return false;
      try { return new URL(task.input.website).hostname.toLowerCase().replace(/^www\\./, "") === currentHost; }
      catch { return false; }
    });
    if (alreadyResearched) return;
    autoStartedFor.current = website;
    void runResearch();
  }, [website, cloudToken, snapshot, busy, runResearch]);

  const latestByAgent = (key: string) => snapshot?.tasks.find(task => task.agent_key === key);
  const formatTime = (value: string) => new Date(value).toLocaleString();

  return (
    <section className="panel" id="agent-command-center">
      <div className="panel-title"><div><span className="panel-icon purple">✦</span><div><h2>AI Agent Command Center</h2><p>Live task and event records from your Neon workspace. Refreshes every 8 seconds.</p></div></div><span className="step-pill">{snapshot ? "LIVE DATABASE" : "CONNECTING"}</span></div>
      <div className="buyer-plan-intro">
        <div><span className="analysis-kicker">RESEARCH WORKFLOW</span><b>{website || "Add your business website above first"}</b><small>LeadHut uses your website to guide global prospect research. Outbound delivery activates when Gmail send permission is connected; reply sync activates when Gmail read permission is connected.</small></div>
      </div>
      <div className="buyer-plan-note"><b>Gmail connection:</b> {gmailStatus?.connected ? "Connected as " + gmailStatus.email + ". Secure OAuth tokens are stored encrypted; approved email drafts can be sent individually." : "Not connected. Connect an authorized Gmail account to enable approved email delivery."} <button type="button" className="btn btn-small btn-outline" onClick={connectGmail} disabled={!cloudToken || gmailBusy || !!gmailStatus?.connected}>{gmailBusy ? "Connecting..." : gmailStatus?.connected ? "Gmail connected" : "Connect Gmail →"}</button></div>
      <div className="buyer-search-controls">
        <button type="button" className="btn btn-primary" onClick={runResearch} disabled={!cloudToken || !website || busy}>{busy ? "Agents are working..." : "Run live research workflow →"}</button>
        <button type="button" className="btn btn-outline" onClick={syncGmailReplies} disabled={!cloudToken || !gmailStatus?.connected || replySyncBusy}>{replySyncBusy ? "Syncing replies..." : "Check Gmail replies now →"}</button><span className="stat-foot">Scheduled reply checks rotate through sent threads every five minutes after the scheduler is deployed. Replies are saved for review only; no automatic response is sent.</span>
      </div>
      {message && <p className="buyer-plan-note" role="status">{message}</p>}
      {error && <p className="buyer-search-error" role="alert">{error}</p>}
      <div className="buyer-segment-grid">
        {(snapshot?.agents || [
          { key: "lead_finder", name: "Lead Finder" },
          { key: "lead_enrichment", name: "Lead Enrichment" },
          { key: "lead_scoring", name: "Lead Scoring" },
          { key: "outreach", name: "Outreach Drafts", availability: "connected" },
          { key: "outbound_delivery", name: "Outbound Delivery", availability: "not_connected" },
          { key: "reply_followup", name: "Reply & Follow-up", availability: "not_connected" }
        ]).map(agent => {
          const task = latestByAgent(agent.key);
          return <article className="buyer-segment" key={agent.key}>
            <span className="buyer-segment-number">{agent.key.replaceAll("_", " ").toUpperCase()}</span>
            <h3>{agent.name}</h3>
            <p>{task ? task.status === "completed" ? "Latest task completed" : task.status === "failed" ? "Latest task failed" : task.status : agent.availability === "not_connected" ? "Not connected — no live execution" : "Waiting for a real workflow run"}</p>
            <small>{task ? "Last run: " + formatTime(task.created_at) : agent.availability === "not_connected" ? "Requires an authorized messaging / inbox integration" : "No task recorded yet"}</small>
            {task?.error_message && <p className="buyer-search-error">{task.error_message}</p>}
          </article>;
        })}
      </div>
      <div className="buyer-plan-note"><b>Free plan this month:</b> {snapshot?.freeUsage ? `${snapshot.freeUsage.prospects}/${snapshot.freeLimits?.prospects ?? 20} prospects · ${snapshot.freeUsage.drafts}/${snapshot.freeLimits?.drafts ?? 10} drafts` : "Loading monthly usage…"} <small>Allowance renews automatically at the start of each calendar month. Editing saved drafts does not use another draft slot.</small></div>
      <div className="pipeline"><div><span>Saved prospects</span><strong>{snapshot?.prospects.total ?? "—"}</strong></div><div><span>Public contact evidence</span><strong>{snapshot?.prospects.verified ?? "—"}</strong></div><div><span>Agent tasks</span><strong>{snapshot?.tasks.length ?? "—"}</strong></div><div><span>Activity events</span><strong>{snapshot?.events.length ?? "—"}</strong></div><div><span>Avg. lead score</span><strong>{snapshot?.prospects.average_lead_score ?? "—"}/100</strong></div><div><span>Avg. record completeness</span><strong>{snapshot?.prospects.average_completeness ?? "—"}%</strong></div></div>
      <div className="buyer-live-results"><b>Gmail reply review</b>{snapshot?.replies?.length ? snapshot.replies.map(reply => <article key={reply.id}><b>{reply.sender_email || reply.customer_name} · {reply.status}</b><p>{reply.customer_message}</p><small>Suggested response: {reply.reply_draft}</small><small>{formatTime(reply.created_at)}</small></article>) : <p>No synced replies yet. Connect Gmail and choose Sync Gmail replies to check threads previously sent by LeadHut.</p>}</div>
      <div className="buyer-live-results"><b>Real activity log</b>{snapshot?.events.length ? snapshot.events.slice(0, 12).map(item => <article key={item.id}><b>{item.agent_key.replaceAll("_", " ")}</b><p>{item.message}</p><small>{item.event_type} · {formatTime(item.created_at)}</small></article>) : <p>No agent events have been recorded yet.</p>}</div>
      <div className="buyer-plan-note">Important: this workflow does not invent contact details or mark search results verified. Emails remain drafts until you approve them and explicitly choose Send via Gmail. Reply sync reads only threads previously sent by LeadHut, classifies replies for review, and suppresses future email to contacts who opt out. It does not send automatic replies or follow-ups.</div>
    </section>
  );
}
