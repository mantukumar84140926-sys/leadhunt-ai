"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Agent = { key: string; name: string; availability?: "connected" | "not_connected" };
type Task = { id: string; workflow_id: string; agent_key: string; status: string; input: Record<string, unknown>; output: Record<string, unknown>; error_message: string; attempt_count: number; created_at: string; finished_at: string | null };
type Activity = { id: number; agent_key: string; event_type: string; message: string; details: Record<string, unknown>; created_at: string };
type Reply = { id: string; customer_name: string; customer_message: string; reply_draft: string; status: string; sender_email: string; created_at: string };
type Snapshot = { agents: Agent[]; tasks: Task[]; events: Activity[]; replies: Reply[]; prospects: { total: number; verified: number; average_lead_score: number; average_completeness: number }; freeUsage?: { prospects: number; drafts: number; analyses: number }; freeLimits?: { prospects: number; drafts: number; analyses: number } };
type GmailStatus = { connected: boolean; email?: string | null };

export default function AgentCommandCenter({ cloudToken, website, runId, profile, onProspectsChanged }: { cloudToken: string; website: string; runId: number; profile?: { businessName?: string; pageTitle?: string; industry?: string; description?: string; keywords?: string[]; saleType?: "domain" | "website" | "repository" | "full_business"; askingPrice?: number; priceCurrency?: string }; onProspectsChanged?: () => Promise<void> }) {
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
        body: JSON.stringify({ website, profile, saleType: profile?.saleType || "full_business", askingPrice: profile?.askingPrice, priceCurrency: profile?.priceCurrency || "INR" })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The agent workflow failed.");
      const summary = typeof data.candidatesFound === "number"
        ? " Found " + data.candidatesFound + " candidates, saved " + data.savedProspects + ", skipped " + data.duplicatesSkipped + " duplicates, and prepared " + data.draftsCreated + " drafts."
        : " Added " + data.savedProspects + " prospects and " + data.draftsCreated + " drafts.";
      setMessage(data.message + summary + (data.prospectLimitReached || data.draftLimitReached ? " Your current plan limit was reached." : ""));
      await onProspectsChanged?.();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The agent workflow failed.");
      await refresh();
    } finally { setBusy(false); }
  }, [cloudToken, website, busy, profile, onProspectsChanged, refresh]);

  const autoStartedFor = useRef(0);

  useEffect(() => {
    if (!runId || !website || !cloudToken || !snapshot || busy || autoStartedFor.current === runId) return;
    autoStartedFor.current = runId;
    void runResearch();
  }, [runId, website, cloudToken, snapshot, busy, runResearch]);

  const latestByAgent = (key: string) => snapshot?.tasks.find(task => task.agent_key === key);

  const steps = [
    { key: "lead_finder", title: "Finding potential buyers", description: "Searching for likely acquirers" },
    { key: "lead_enrichment", title: "Researching business details", description: "Checking public company and contact information" },
    { key: "lead_scoring", title: "Prioritizing leads", description: "Scoring fit and available evidence" },
    { key: "outreach", title: "Preparing outreach drafts", description: "Creating messages for your review" },
    { key: "outbound_delivery", title: "Outbound delivery", description: "Connect Gmail to send messages only after your approval" },
    { key: "reply_followup", title: "Reply & follow-up", description: "Connect Gmail to sync replies for your review", integration: true },
  ];
  const outreachDraftCount = latestByAgent("outreach")?.output?.draftsCreated;
  const stepState = (key: string) => {
    if (!website) return "waiting";
    if (key === "outbound_delivery" || key === "reply_followup") {
      const task = latestByAgent(key);
      if (task && ["running", "failed", "completed"].includes(task.status)) return task.status;
      return snapshot?.agents.find(agent => agent.key === key)?.availability === "connected" ? "ready" : "integration";
    }
    const task = latestByAgent(key);
    if (!task) return key === "lead_finder" ? "running" : "waiting";
    return task.status;
  };
  return (
    <section className="simple-workflow-card" id="agent-command-center" aria-live="polite">
      <div className="simple-workflow-head">
        <div><span className="eyebrow">AUTOMATIC RESEARCH</span><h2>{busy || snapshot?.tasks.some(task => task.status === "running") ? "LeadHut is working on it" : website ? "Your buyer research progress" : "Ready when you are"}</h2><p>{website ? "You do not need to configure agents. LeadHut researches potential acquirers and prepares drafts below." : "Paste your website above and click Start. The workflow will begin automatically."}</p></div>
        <span className="simple-live-dot">{snapshot ? "LIVE" : "CONNECTING"}</span>
      </div>
      <ol className="simple-step-list">
        {steps.map((step, index) => {
          const state = stepState(step.key);
          const completed = state === "completed";
          const failed = state === "failed";
          const running = state === "running" || state === "pending" || state === "queued";
          const integrationNeeded = state === "integration";
          const integrationReady = state === "ready";
          return <li key={step.key} className={completed ? "is-complete" : failed ? "is-failed" : running ? "is-running" : "is-waiting"}>
            <span className="simple-step-number">{completed ? "✓" : index + 1}</span>
            <span className="simple-step-copy"><b>{step.title}</b><small>{failed ? "This step needs attention. Please retry later." : completed ? "Completed" : integrationNeeded || integrationReady ? step.description : running ? "In progress" : step.description}</small></span>
            <span className="simple-step-status">{completed ? "Done" : failed ? "Issue" : running ? "Working" : integrationNeeded ? "Gmail needed" : integrationReady ? "Ready after approval" : "Waiting"}</span>
          </li>;
        })}
      </ol>
      {(() => {
        const finder = latestByAgent("lead_finder");
        const segments = Array.isArray(finder?.output?.buyerSegments)
          ? finder.output.buyerSegments.filter((value): value is string => typeof value === "string")
          : [];
        const searches = Array.isArray(finder?.output?.searches)
          ? finder.output.searches as Array<{ segment?: string; resultsFound?: number }>
          : [];
        const rationale = typeof finder?.output?.rationale === "string" ? finder.output.rationale : "";
        const businessModel = typeof finder?.output?.businessModel === "string" ? finder.output.businessModel : "";
        if (!segments.length && !rationale) return null;
        return <details className="simple-optional-settings buyer-strategy-panel" open>
          <summary>Buyer strategy LeadHut identified</summary>
          {businessModel && <p><b>Business model:</b> {businessModel}</p>}
          {rationale && <p>{rationale}</p>}
          {segments.length > 0 && <ul>{segments.map((segment) => {
            const search = searches.find((item) => item.segment === segment);
            return <li key={segment}>{segment}{typeof search?.resultsFound === "number" ? " · " + search.resultsFound + " search results" : ""}</li>;
          })}</ul>}
        </details>;
      })()}
      {message && <p className="simple-workflow-message" role="status">{message}</p>}
      {error && <p className="buyer-search-error" role="alert">{error}</p>}
      <div className="simple-workflow-foot">
        <span>{snapshot?.prospects.total ?? 0} potential buyers found</span>
        <span>{typeof outreachDraftCount === "number" ? outreachDraftCount + " outreach drafts prepared" : "Outreach drafts will appear here after research"}</span>
      </div>
      <details className="simple-optional-settings">
        <summary>Optional: connect Gmail to send approved messages</summary>
        <p>{gmailStatus?.connected ? "Gmail connected as " + gmailStatus.email + ". Messages still require your approval and send action." : "Gmail is only needed when you want to send an outreach draft. Lead research does not require it."}</p>
        <button type="button" className="btn btn-small btn-outline" onClick={connectGmail} disabled={!cloudToken || gmailBusy || !!gmailStatus?.connected}>{gmailBusy ? "Connecting..." : gmailStatus?.connected ? "Gmail connected" : "Connect Gmail"}</button>
        {gmailStatus?.connected && <button type="button" className="btn btn-small btn-outline" onClick={syncGmailReplies} disabled={replySyncBusy}>{replySyncBusy ? "Checking…" : "Check replies"}</button>}
      </details>
      <p className="simple-safety-note">LeadHut prepares research and drafts automatically. It never sends emails or replies without your explicit approval.</p>
    </section>
  );
}
