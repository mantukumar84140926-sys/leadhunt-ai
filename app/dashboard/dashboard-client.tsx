"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import BuyerDiscovery from "./buyer-discovery";
import OutreachDraftBuilder from "./outreach-draft-builder";
import AgentCommandCenter from "./agent-command-center";

type WebsiteAnalysis = {
  url: string; title: string; description: string; siteName: string;
  headings: string[]; keywords: string[]; wordCount: number; language: string; category: string;
};

type Prospect = {
  id: string;
  company: string;
  contact: string;
  website: string;
  email: string;
  phone?: string;
  emailSourceUrl?: string;
  contactSourceUrl?: string;
  enrichmentStatus?: string;
  enrichedAt?: string | null;
  notes: string;
  sourceUrl: string;
  verification: "Unverified" | "Verified";
  status: "New" | "Qualified" | "Contacted" | "In conversation";
  createdAt: string;
  leadScore: number;
  completenessScore: number;
  scoreBand: string;
};

const STORAGE_KEY = "buyer-hunter-prospects-v1";

function normalizedCompany(value: string) { return value.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim(); }
function websiteHost(value: string) { try { return value.trim() ? new URL(value).hostname.toLowerCase().replace(/^www\./, "") : ""; } catch { return ""; } }
function recordCompleteness(item: Prospect) { return Number.isFinite(item.completenessScore) ? item.completenessScore : (item.website ? 25 : 0) + (item.email ? 25 : 0) + (item.contact ? 20 : 0) + (item.notes ? 30 : 0); }
function qualificationScore(item: Pick<Prospect, "contact" | "website" | "email" | "notes" | "sourceUrl" | "verification"> & { leadScore?: number }) { return typeof item.leadScore === "number" && Number.isFinite(item.leadScore) ? item.leadScore : (item.website ? 20 : 0) + (item.email ? 15 : 0) + (item.contact ? 10 : 0) + (item.notes ? 10 : 0) + (item.sourceUrl ? 25 : 0) + (item.verification === "Verified" ? 20 : 0); }
function qualificationPriority(item: Prospect) { const score = qualificationScore({ ...item, sourceUrl: item.sourceUrl || "", verification: item.verification || "Unverified" }); return score >= 75 ? "High" : score >= 45 ? "Medium" : "Low"; }
function normalizeProspect(value: unknown): Prospect | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.company !== "string" || !item.company.trim()) return null;
  const allowedStatuses: Prospect["status"][] = ["New", "Qualified", "Contacted", "In conversation"];
  return {
    id: typeof item.id === "string" && item.id ? item.id : crypto.randomUUID(),
    company: item.company.slice(0, 100),
    contact: typeof item.contact === "string" ? item.contact.slice(0, 100) : "",
    website: typeof item.website === "string" ? item.website.slice(0, 300) : "",
    email: typeof item.email === "string" ? item.email.slice(0, 254) : "",
    phone: typeof item.phone === "string" ? item.phone.slice(0, 40) : "",
    emailSourceUrl: typeof item.emailSourceUrl === "string" ? item.emailSourceUrl.slice(0, 500) : "",
    contactSourceUrl: typeof item.contactSourceUrl === "string" ? item.contactSourceUrl.slice(0, 500) : "",
    enrichmentStatus: typeof item.enrichmentStatus === "string" ? item.enrichmentStatus : "pending",
    enrichedAt: typeof item.enrichedAt === "string" ? item.enrichedAt : null,
    notes: typeof item.notes === "string" ? item.notes.slice(0, 500) : "",
    sourceUrl: typeof item.sourceUrl === "string" ? item.sourceUrl.slice(0, 500) : "",
    verification: item.verification === "Verified" ? "Verified" : "Unverified",
    status: allowedStatuses.includes(item.status as Prospect["status"]) ? item.status as Prospect["status"] : "New",
    createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
    leadScore: typeof item.leadScore === "number" ? item.leadScore : (typeof item.website === "string" && item.website ? 20 : 0) + (typeof item.email === "string" && item.email ? 15 : 0) + (typeof item.contact === "string" && item.contact ? 10 : 0) + (typeof item.notes === "string" && item.notes ? 10 : 0) + (typeof item.sourceUrl === "string" && item.sourceUrl ? 25 : 0) + (item.verification === "Verified" ? 20 : 0),
    completenessScore: typeof item.completenessScore === "number" ? item.completenessScore : (typeof item.website === "string" && item.website ? 25 : 0) + (typeof item.email === "string" && item.email ? 25 : 0) + (typeof item.contact === "string" && item.contact ? 20 : 0) + (typeof item.notes === "string" && item.notes ? 30 : 0),
    scoreBand: typeof item.scoreBand === "string" ? item.scoreBand : "cold",
  };
}

export default function DashboardClient() {
  const [drafts] = useState<{ id: number; company: string; type: string; text: string; initials: string; color: string }[]>([]);
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [cloudToken, setCloudToken] = useState("");
  const [cloudStatus, setCloudStatus] = useState("Connecting secure cloud workspace...");
  const [notice, setNotice] = useState("Paste your business website link to start. LeadHut AI will handle the research workflow.");
  const [url, setUrl] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<WebsiteAnalysis | null>(null);
  const [analysisError, setAnalysisError] = useState("");
  const [company, setCompany] = useState("");
  const [contact, setContact] = useState("");
  const [email, setEmail] = useState("");
  const [prospectWebsite, setProspectWebsite] = useState("");
  const [notes, setNotes] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [verified, setVerified] = useState(false);
  const [priorityFilter, setPriorityFilter] = useState<"All" | "High" | "Medium" | "Low">("All");
  const [statusFilter, setStatusFilter] = useState<"All" | Prospect["status"]>("All");
  const [prospectSearch, setProspectSearch] = useState("");
  const [editingProspectId, setEditingProspectId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function initializeWorkspace() {
      let localProspects: Prospect[] = [];
      try {
        const savedAnalysis = window.localStorage.getItem("buyer-hunter-website-analysis-v1");
        if (savedAnalysis) {
          const parsedAnalysis: unknown = JSON.parse(savedAnalysis);
          if (parsedAnalysis && typeof parsedAnalysis === "object" && "url" in parsedAnalysis) {
            setAnalysis(parsedAnalysis as WebsiteAnalysis);
            setUrl((parsedAnalysis as WebsiteAnalysis).url);
            setSubmitted(true);
          }
        }
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed)) localProspects = parsed.map(normalizeProspect).filter((item): item is Prospect => item !== null).slice(0, 500);
        }
      } catch {
        setNotice("Saved prospect data could not be read. You can still add prospects in this session.");
      }
      try {
        let token = window.localStorage.getItem("leadhunt-workspace-token-v1") || "";
        if (!token) {
          const created = await fetch("/api/workspace", { method: "POST" });
          const createdData = await created.json();
          if (!created.ok || typeof createdData.token !== "string") throw new Error("Cloud workspace setup is not available yet.");
          token = createdData.token;
          window.localStorage.setItem("leadhunt-workspace-token-v1", token);
        }
        const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
        const loaded = await fetch("/api/prospects", { headers });
        const loadedData = await loaded.json();
        if (!loaded.ok || !Array.isArray(loadedData.prospects)) throw new Error(loadedData.error || "Could not load cloud prospects.");
        let remote = loadedData.prospects as Prospect[];
        if (remote.length === 0 && localProspects.length > 0) {
          for (const item of localProspects) {
            const savedRemote = await fetch("/api/prospects", { method: "POST", headers, body: JSON.stringify(item) });
            const savedData = await savedRemote.json();
            if (!savedRemote.ok) throw new Error(savedData.error || "Could not migrate a saved prospect.");
          }
          const refreshed = await fetch("/api/prospects", { headers });
          const refreshedData = await refreshed.json();
          if (!refreshed.ok || !Array.isArray(refreshedData.prospects)) throw new Error("Could not confirm migrated prospects.");
          remote = refreshedData.prospects as Prospect[];
        }
        if (!active) return;
        setCloudToken(token);
        setProspects(remote);
        setCloudStatus("Cloud workspace connected · prospects sync across sessions");
        setNotice("Your LeadHunt cloud workspace is connected.");
      } catch (error) {
        if (!active) return;
        setCloudStatus("Local browser mode · cloud connection needs deployment");
        setNotice(error instanceof Error ? error.message : "Cloud workspace is not available yet. Your browser data remains available.");
        setProspects(localProspects);
      } finally {
        if (active) setStorageReady(true);
      }
    }
    void initializeWorkspace();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prospects));
    } catch {
      setNotice("Browser storage is unavailable. Your current session still works, but changes may not persist.");
    }
  }, [prospects, storageReady]);

  async function analyze(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!url.trim() || analyzing) return;
    setAnalyzing(true);
    setAnalysisError("");
    setAnalysis(null);
    setSubmitted(false);
    setNotice("Fetching the public website and extracting its visible business information...");
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "We could not analyze this website.");
      const result = payload.analysis as WebsiteAnalysis;
      setAnalysis(result);
      setSubmitted(true);
      setNotice("Website analysis complete. Review the extracted details before using them.");
      try {
        window.localStorage.setItem("buyer-hunter-website-analysis-v1", JSON.stringify(result));
      } catch {
        setNotice("Analysis complete, but browser storage is unavailable. Keep this page open to view the result.");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Website analysis failed. Please try again.";
      setAnalysisError(message);
      setNotice("Website analysis could not be completed.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function addProspect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!company.trim()) return;
    const companyKey = normalizedCompany(company);
    const emailKey = email.trim().toLowerCase();
    const hostKey = websiteHost(prospectWebsite);
    const duplicate = prospects.find((item) => item.id !== editingProspectId && ((companyKey && normalizedCompany(item.company) === companyKey) || (emailKey && item.email.trim().toLowerCase() === emailKey) || (hostKey && websiteHost(item.website) === hostKey)));
    if (duplicate) { setNotice("Possible duplicate: " + duplicate.company + " is already in your pipeline. Check the existing record before adding another."); return; }
    const existing = editingProspectId ? prospects.find((item) => item.id === editingProspectId) : undefined;
    const calculatedLeadScore = (prospectWebsite.trim() ? 20 : 0) + (email.trim() ? 15 : 0) + (contact.trim() ? 10 : 0) + (notes.trim() ? 10 : 0) + (sourceUrl.trim() ? 25 : 0) + (verified && sourceUrl.trim() ? 20 : 0);
    const calculatedCompleteness = (prospectWebsite.trim() ? 25 : 0) + (email.trim() ? 25 : 0) + (contact.trim() ? 20 : 0) + (notes.trim() ? 30 : 0);
    const next: Prospect = {
      id: existing?.id || crypto.randomUUID(),
      company: company.trim(),
      contact: contact.trim(),
      website: prospectWebsite.trim(),
      email: email.trim(),
      notes: notes.trim(),
      sourceUrl: sourceUrl.trim(),
      verification: verified && sourceUrl.trim() ? "Verified" : "Unverified",
      status: existing?.status || "New",
      createdAt: existing?.createdAt || new Date().toISOString(),
      leadScore: calculatedLeadScore,
      completenessScore: calculatedCompleteness,
      scoreBand: calculatedLeadScore >= 75 ? "hot" : calculatedLeadScore >= 45 ? "warm" : "cold",
    };
    if (cloudToken) {
      try {
        const response = await fetch("/api/prospects", { method: existing ? "PATCH" : "POST", headers: { Authorization: "Bearer " + cloudToken, "Content-Type": "application/json" }, body: JSON.stringify(next) });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Cloud save failed.");
        const savedProspect = payload.prospect as Prospect;
        setProspects((items) => existing ? items.map((item) => item.id === existing.id ? savedProspect : item) : [savedProspect, ...items]);
        setCloudStatus("Cloud workspace connected · changes saved");
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Cloud save failed. Your browser copy is retained.");
        return;
      }
    } else {
      setProspects((items) => existing ? items.map((item) => item.id === existing.id ? next : item) : [next, ...items]);
    }
    setEditingProspectId(null);
    setCompany("");
    setContact("");
    setEmail("");
    setProspectWebsite("");
    setNotes("");
    setSourceUrl("");
    setVerified(false);
    setNotice((existing ? "Prospect updated" : "Prospect added") + " in your local pipeline as " + next.verification + ". Verify contact details and follow applicable consent rules.");
  }

  async function updateStatus(id: string, status: Prospect["status"]) {
    const item = prospects.find((prospect) => prospect.id === id);
    if (!item) return;
    const updated = { ...item, status };
    if (cloudToken) {
      try {
        const response = await fetch("/api/prospects", { method: "PATCH", headers: { Authorization: "Bearer " + cloudToken, "Content-Type": "application/json" }, body: JSON.stringify(updated) });
        if (!response.ok) throw new Error("Cloud status update failed.");
      } catch {
        setNotice("Could not sync the status change. Please try again.");
        return;
      }
    }
    setProspects((items) => items.map((prospect) => prospect.id === id ? updated : prospect));
  }

  function exportProspects() {
    if (prospects.length === 0) {
      setNotice("There are no prospects to export yet.");
      return;
    }
    const columns: (keyof Prospect)[] = ["company", "contact", "email", "website", "notes", "sourceUrl", "verification", "status", "createdAt"];
    const escapeCell = (value: unknown) => {
      let text = String(value ?? "");
      if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const csv = [columns.join(","), ...prospects.map((item) => columns.map((key) => escapeCell(item[key])).join(","))].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = "leadhunt-ai-prospects.csv";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
    setNotice("Prospect CSV exported. Store the file securely and use contact details only with appropriate permission.");
  }

  function prepareProspectResearch(segmentName: string, reason: string) {
    setNotes((current) => current ? current + " · " + segmentName + ": " + reason : segmentName + ": " + reason);
    setNotice("Research segment added to your notes. Find a real company and verify its details before saving.");
    document.getElementById("prospect-company")?.focus();
    document.getElementById("leads")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function editProspect(item: Prospect) {
    setEditingProspectId(item.id);
    setCompany(item.company);
    setContact(item.contact);
    setEmail(item.email);
    setProspectWebsite(item.website);
    setNotes(item.notes);
    setSourceUrl(item.sourceUrl || "");
    setVerified(item.verification === "Verified");
    setNotice("Editing " + item.company + ". Save changes using the form above.");
    document.getElementById("leads")?.scrollIntoView({ behavior: "smooth", block: "start" });
    document.getElementById("prospect-company")?.focus();
  }

  function cancelProspectEdit() {
    setEditingProspectId(null);
    setCompany("");
    setContact("");
    setEmail("");
    setProspectWebsite("");
    setNotes("");
    setSourceUrl("");
    setVerified(false);
    setNotice("Prospect editing cancelled.");
  }

  async function deleteProspect(id: string) {
    if (cloudToken) {
      try {
        const response = await fetch("/api/prospects", { method: "DELETE", headers: { Authorization: "Bearer " + cloudToken, "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
        if (!response.ok) throw new Error("Cloud delete failed.");
      } catch {
        setNotice("Could not delete the cloud record. Please try again.");
        return;
      }
    }
    if (editingProspectId === id) cancelProspectEdit();
    setProspects((items) => items.filter((item) => item.id !== id));
    setNotice("Prospect removed from your workspace.");
  }

  const visibleProspects = prospects
    .filter((item) => priorityFilter === "All" || qualificationPriority(item) === priorityFilter)
    .filter((item) => statusFilter === "All" || item.status === statusFilter)
    .filter((item) => {
      const query = prospectSearch.trim().toLowerCase();
      return !query || [item.company, item.contact, item.email, item.website, item.notes, item.sourceUrl].some((value) => (value || "").toLowerCase().includes(query));
    })
    .sort((a, b) => qualificationScore({ ...b, sourceUrl: b.sourceUrl || "", verification: b.verification || "Unverified" }) - qualificationScore({ ...a, sourceUrl: a.sourceUrl || "", verification: a.verification || "Unverified" }));

  const counts = {
    New: prospects.filter((item) => item.status === "New").length,
    Qualified: prospects.filter((item) => item.status === "Qualified").length,
    Contacted: prospects.filter((item) => item.status === "Contacted").length,
    "In conversation": prospects.filter((item) => item.status === "In conversation").length,
  };

  return (
    <main className="dashboard-shell">
      <aside className="sidebar">
        <Link className="brand side-brand" href="/"><span className="brand-mark">LH</span><span>Lead<span className="brand-accent">Hunt</span> AI</span></Link>
        <div className="workspace-label">WORKSPACE</div>
        <Link className="side-link active" href="/dashboard"><span>▦</span> Overview</Link>
        <a className="side-link" href="#leads"><span>◎</span> Prospects <small>{prospects.length}</small></a>
        <a className="side-link" href="#approvals"><span>✉</span> Approvals <small>{drafts.length}</small></a>
        <a className="side-link" href="#website"><span>⌘</span> Business profile</a>
        <div className="sidebar-bottom"><div className="free-card"><span className="free-spark">✳</span><b>Workspace usage</b><p>{cloudStatus}.</p><div className="usage-row"><span>Prospects</span><b>{prospects.length} saved</b></div><div className="usage-row"><span>Saved drafts</span><b>Managed below</b></div><Link href="/#pricing">Compare plans →</Link></div><div className="user-mini"><div className="user-avatar">U</div><div><b>Your workspace</b><small>Cloud workspace</small></div><span>•••</span></div></div>
      </aside>

      <section className="dashboard-main">
        <header className="dash-topbar"><div><span className="crumb">Workspace</span><span className="crumb-sep">/</span><b>Overview</b></div><div className="top-actions"><span className="status-chip"><i /> {cloudStatus}</span><button type="button" className="help-button" onClick={() => setNotice("Prospect records are stored in your private cloud workspace when connected.")}>? Help</button></div></header>
        <div className="dash-content">
          <div className="welcome-row"><div><div className="eyebrow">YOUR NEXT CUSTOMER STARTS WITH RESEARCH</div><h1>Good to have you here.</h1><p>Paste one business link. Your AI agents research potential customers and prepare outreach for your review.</p></div><span className="welcome-mark">✳</span></div>
          <div className="notice-bar"><span>ⓘ</span>{notice}</div>
          <AgentCommandCenter cloudToken={cloudToken} website={analysis?.url || ""} profile={{ businessName: analysis?.siteName || "", industry: analysis?.category || "", description: analysis?.description || "" }} onProspectsChanged={async () => { try { const response = await fetch("/api/prospects", { headers: { Authorization: "Bearer " + cloudToken }, cache: "no-store" }); const data = await response.json(); if (response.ok && Array.isArray(data.prospects)) setProspects(data.prospects as Prospect[]); } catch { /* Keep the existing list visible if refresh is temporarily unavailable. */ } }} />
          <div className="stat-grid"><div className="stat-card"><span>Prospects in workspace</span><strong>{prospects.length}</strong><div className="stat-foot">Saved and discovered business records</div></div><div className="stat-card"><span>Agent workflow</span><strong>Live</strong><div className="stat-foot">Watch the six-agent Command Center above</div></div><div className="stat-card"><span>Sending safeguard</span><strong>Approval required</strong><div className="stat-foot">Email sends only after approval and your explicit action</div></div><div className="stat-card"><span>Reply handling</span><strong>Review first</strong><div className="stat-foot">Gmail replies are classified for review, never auto-replied</div></div></div>

          <div className="dash-grid">
            <section className="panel website-panel" id="website"><div className="panel-title"><div><span className="panel-icon">⌘</span><div><h2>Business website</h2><p>Paste your business link. After analysis, the AI agents start researching potential customers.</p></div></div><span className="step-pill">STEP 01</span></div><form className="website-form" onSubmit={analyze}><label htmlFor="business-url">Business website URL</label><div className="url-input"><span>↗</span><input id="business-url" type="url" placeholder="https://yourbusiness.com" value={url} onChange={(e) => { setUrl(e.target.value); setAnalysis(null); setSubmitted(false); }} required /><button type="submit" disabled={analyzing}>{analyzing ? "Analyzing..." : "Analyze website →"}</button></div><small>LeadHut reads public website information, then starts the live lead-research workflow. No login-protected pages are accessed.</small>
              {analyzing && <div className="analysis-loading">Reading the public website and preparing its business profile...</div>}
              {analysisError && <div className="analysis-error" role="alert">{analysisError}</div>}
              {submitted && analysis && <div className="analysis-result">
                <div className="analysis-result-head"><div><span className="analysis-kicker">EXTRACTED BUSINESS PROFILE</span><h3>{analysis.siteName || analysis.title || "Website profile"}</h3></div><span className="analysis-category">{analysis.category}</span></div>
                <p className="analysis-description">{analysis.description || "No meta description was found on the homepage."}</p>
                <div className="analysis-facts"><span><b>{analysis.wordCount}</b> words scanned</span><span><b>{analysis.headings.length}</b> headings found</span><span><b>{analysis.language || "Not specified"}</b> language</span></div>
                {analysis.headings.length > 0 && <div className="analysis-block"><b>Page headings</b><ul>{analysis.headings.slice(0, 8).map((heading, index) => <li key={index}>{heading}</li>)}</ul></div>}
                {analysis.keywords.length > 0 && <div className="analysis-block"><b>Topic keywords</b><div className="keyword-list">{analysis.keywords.map((keyword) => <span key={keyword}>{keyword}</span>)}</div></div>}
                <div className="analysis-source">Source: <a href={analysis.url} target="_blank" rel="noreferrer">{analysis.url}</a> · Public-page extraction only; not an AI-generated assessment.</div>
              </div>}</form></section>
            <section className="panel setup-panel"><div className="panel-title"><div><span className="panel-icon purple">✦</span><div><h2>Your next steps</h2><p>A simple path to your first campaign.</p></div></div></div><div className="check-list"><div><span className="check-empty">1</span><div><b>Add your business website</b><small>Save the site you want to research.</small></div><span className="todo-tag">START HERE</span></div><div><span className="check-empty">2</span><div><b>Review discovered prospects</b><small>LeadHut researches and saves candidates automatically; add one manually only if needed.</small></div></div><div><span className="check-empty">3</span><div><b>Review outreach drafts</b><small>Nothing is sent automatically.</small></div></div></div></section>
          </div>

          {analysis && <BuyerDiscovery analysis={analysis} onPrepareProspect={prepareProspectResearch} cloudToken={cloudToken} />}

          <section className="panel prospects-panel" id="leads"><div className="panel-title"><div><span className="panel-icon green">◎</span><div><h2>Discovered prospects</h2><p>AI-researched businesses appear here automatically. You can also add a record manually.</p></div></div><span className="step-pill">{prospects.length} SAVED</span></div>
            <form className="website-form" onSubmit={addProspect}>
              <label htmlFor="prospect-company">Company / business name *</label><div className="url-input"><input id="prospect-company" type="text" placeholder="Example: Acme Retail" value={company} onChange={(e) => setCompany(e.target.value)} required maxLength={100} /></div>
              <div className="prospect-form-grid">
                <div><label htmlFor="prospect-contact">Contact person</label><input id="prospect-contact" type="text" placeholder="Name (optional)" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={100} /></div>
                <div><label htmlFor="prospect-email">Work email</label><input id="prospect-email" type="email" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} /></div>
                <div><label htmlFor="prospect-website">Website</label><input id="prospect-website" type="url" placeholder="https://company.com" value={prospectWebsite} onChange={(e) => setProspectWebsite(e.target.value)} maxLength={300} /></div>
                <div><label htmlFor="prospect-notes">Research notes / buyer-fit evidence</label><input id="prospect-notes" type="text" placeholder="Why this company may fit" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></div>
                <div><label htmlFor="prospect-source">Source page URL</label><input id="prospect-source" type="url" placeholder="https://source-page.com" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} maxLength={500} /></div>
              </div>
              <label className="verification-check"><input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} /> I checked the company and evidence at the source URL above.</label>
              <small>Only mark verified after checking the company website and source yourself. A score is a checklist aid, not proof of buying intent.</small>
              <button className="btn btn-primary" type="submit" >{editingProspectId ? "Save prospect changes →" : "Add prospect to pipeline →"}</button>
              {editingProspectId && <button className="btn btn-small btn-outline" type="button" onClick={cancelProspectEdit}>Cancel editing</button>}
              
            </form>
            <div className="prospect-filter-row" aria-label="Filter prospects">
              <label htmlFor="prospect-search">Search</label>
              <input id="prospect-search" type="search" value={prospectSearch} onChange={(e) => setProspectSearch(e.target.value)} placeholder="Company, contact, email..." />
              <label htmlFor="prospect-priority">Priority</label>
              <select id="prospect-priority" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as typeof priorityFilter)}><option>All</option><option>High</option><option>Medium</option><option>Low</option></select>
              <label htmlFor="prospect-status">Status</label>
              <select id="prospect-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}><option value="All">All</option><option>New</option><option>Qualified</option><option>Contacted</option><option>In conversation</option></select>
              <span>Showing {visibleProspects.length} of {prospects.length}</span>
            </div>
            <div className="prospect-export-row"><span>Export your locally saved prospect list for your own records.</span><button type="button" className="btn btn-small btn-outline" onClick={exportProspects} disabled={prospects.length === 0}>Export CSV ↓</button></div>\n            <div className="prospect-records">
              {prospects.length === 0 ? <div className="empty-queue"><b>Your research results will appear here.</b><p>Paste your business website above and let the Lead Finder, Enrichment and Scoring agents run. You can add a prospect manually if you already have one.</p></div> : visibleProspects.length === 0 ? <div className="empty-queue"><b>No matching prospects.</b><p>Try a different search or filter.</p></div> : visibleProspects.map((item) => <article className="prospect-record" key={item.id}><div className="prospect-record-main"><b>{item.company}</b><small>{item.contact || "No contact name"}{item.email ? " · " + item.email : ""}{item.phone ? " · " + item.phone : ""}</small>{item.website && <a href={item.website} target="_blank" rel="noreferrer">{item.website}</a>}{item.notes && <p>{item.notes}</p>}{item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer">Research source ↗</a>}{item.emailSourceUrl && <a href={item.emailSourceUrl} target="_blank" rel="noreferrer">Email evidence ↗</a>}{item.contactSourceUrl && <a href={item.contactSourceUrl} target="_blank" rel="noreferrer">Phone evidence ↗</a>}{item.enrichmentStatus && <small>Contact research: {item.enrichmentStatus.replaceAll("_", " ")}</small>}{(() => { const priority = qualificationPriority(item); return <span className={"lead-priority priority-" + priority.toLowerCase()}>{priority} priority</span>; })()}<div className="lead-qualification"><span>Qualification score</span><b>{qualificationScore({ ...item, sourceUrl: item.sourceUrl || "", verification: item.verification || "Unverified" })}/100 · {item.verification || "Unverified"}</b><i><span style={{ width: qualificationScore({ ...item, sourceUrl: item.sourceUrl || "", verification: item.verification || "Unverified" }) + "%" }} /></i></div><div className="lead-completeness"><span>Record completeness</span><b>{recordCompleteness(item)}%</b><i><span style={{ width: recordCompleteness(item) + "%" }} /></i></div></div><div className="prospect-record-actions"><select aria-label={"Status for " + item.company} value={item.status} onChange={(e) => updateStatus(item.id, e.target.value as Prospect["status"])}><option>New</option><option>Qualified</option><option>Contacted</option><option>In conversation</option></select><button type="button" className="btn btn-small btn-outline" onClick={() => editProspect(item)}>Edit</button><button type="button" className="btn btn-small btn-outline" onClick={() => deleteProspect(item.id)}>Remove</button></div></article>)}
            </div>
            <div className="approval-safety">Privacy note: prospect records and outreach drafts sync to your token-protected cloud workspace when connected, with browser copies retained. This is a lightweight token-based workspace, not full account authentication. Add only business contact details you are allowed to use.</div>
          </section>

          <OutreachDraftBuilder prospects={prospects} analysis={analysis} cloudToken={cloudToken} />

          <section className="panel approvals-panel" id="approvals"><div className="panel-title approval-title"><div><span className="panel-icon amber">✉</span><div><h2>Message approval queue</h2><p>Saved outreach drafts are managed in the workspace above.</p></div></div><span className="count-pill">Approval-first delivery</span></div><div className="empty-queue"><b>Review drafts before outreach.</b><p>Connect Gmail to send an approved email with your explicit click. LinkedIn, WhatsApp and Instagram drafts remain drafts until their authorized delivery integrations are available.</p></div><div className="approval-safety">No messages are silently auto-sent. Replies are synced from LeadHut email threads and kept for review.</div></section>

          <section className="panel pipeline-panel"><div className="panel-title"><div><span className="panel-icon green">▤</span><div><h2>Pipeline overview</h2><p>Move prospects forward as you verify and contact them.</p></div></div></div><div className="pipeline"><div><span>New</span><strong>{counts.New}</strong></div><div><span>Qualified</span><strong>{counts.Qualified}</strong></div><div><span>Contacted</span><strong>{counts.Contacted}</strong></div><div><span>In conversation</span><strong>{counts["In conversation"]}</strong></div></div></section>
          <footer className="dash-footer">LeadHunt AI · Your workspace. <Link href="/">Back to website ↗</Link></footer>
        </div>
      </section>
    </main>
  );
}
