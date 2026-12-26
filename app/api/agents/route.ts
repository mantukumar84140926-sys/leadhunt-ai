import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { getSql } from "@/lib/db";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";
import { reserveFreeUsage, releaseFreeUsage } from "@/lib/free-usage";
import { buildBuyerStrategy } from "@/lib/buyer-intelligence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function isPrivateAddress(address: string) {
  const value = address.toLowerCase();
  if (value.includes(":")) {
    return value === "::" || value === "::1" || value.startsWith("fc") || value.startsWith("fd")
      || /^fe[89ab]/.test(value) || value.startsWith("ff") || value.startsWith("::ffff:");
  }
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b, c] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168))
    || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    || (a === 203 && b === 0 && c === 113);
}
async function isPublicCandidateUrl(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!["http:", "https:"].includes(url.protocol) || (url.port && !["80", "443"].includes(url.port))
      || url.username || url.password || !host.includes(".")
      || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
      || host.endsWith(".internal") || host.endsWith(".test") || isIP(host)) return false;
    const records = await lookup(host, { all: true, verbatim: true });
    return records.length > 0 && records.every(record => !isPrivateAddress(record.address));
  } catch { return false; }
}

function normalizedCompany(value: string) { return value.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim(); }
function normalizedWebsite(value: string) { try { return value.trim() ? new URL(value).hostname.toLowerCase().replace(/^www\./, "") : ""; } catch { return ""; } }

const excludedBuyerHosts = /(^|\.)(linkedin|facebook|instagram|youtube|tiktok|wikipedia|google|tavily|apis|crunchbase|producthunt|g2|capterra|trustpilot|medium|substack|futurepedia|theresanaiforthat|toolify|aitoptools|altern|flippa|acquire|microns|empireflippers|motioninvest|freelancer|upwork|fiverr|trustmrr|acquiry|aventis-advisors|cbinsights|buy-startups|buysellstartups|rejigg|foundersold)(\.|$)/i;
const editorialPath = /\/(blog|blogs|news|press|resources|resource|guides?|articles?|insights?|stories|updates|events|webinars?|podcasts?|directory|directories|marketplace|listings?)(\/|$)/i;
const editorialTitle = /\b(how to|what is|what are|guide|complete guide|ultimate guide|top \d+|best \d+|alternatives?|risks? of|for sale|businesses for sale|directory|list of|checklist|explained|overview|definition|vs\.?|comparison|buyers:|active buyers|acquisition of a business|startup acquisition:)\b/i;
const editorialSnippet = /\b(read our guide|complete guide|in this article|this article|blog post|editorial|listicle|top \d+|best \d+|directory of|marketplace for|browse listings|businesses for sale)\b/i;
const acquisitionSignal = /\b(acqui(?:re|res|red|ring|sition|sitions)|business acquisitions|mergers?\s*(?:and|&)\s*acquisitions|m\s*&\s*a|portfolio companies|add[- ]on acquisitions|roll[- ]up|holding compan(?:y|ies)|search fund|buy[- ]and[- ]build|investment thesis|invests in businesses)\b/i;
const operatorSignal = /\b(venture studio|startup studio|product studio|software studio|digital holding|business holding|portfolio operator|website investor|digital asset investor|domain investor|domain portfolio|software group|technology group)\b/i;
function buyerEvidence(text: string, saleType: string) {
  const value = text.toLowerCase();
  const acquisition = acquisitionSignal.test(value);
  const operator = operatorSignal.test(value);
  const category = saleType === "repository"
    ? /\b(software|saas|developer tools?|codebase|source code|intellectual property|product studio|engineering)\b/i.test(value)
    : saleType === "website"
      ? /\b(website|digital asset|content site|online business|publisher|web property|portfolio)\b/i.test(value)
      : saleType === "domain"
        ? /\b(domain|brandable name|premium name|domain portfolio|naming)\b/i.test(value)
        : /\b(software|saas|internet business|digital business|online business|technology|portfolio|brand)\b/i.test(value);
  return { acquisition, operator, category, evidenceScore: Math.min(100, (acquisition ? 55 : 0) + (operator ? 30 : 0) + (category ? 25 : 0)) };
}

type PublicContactEvidence = {
  email: string; phone: string; emailSourceUrl: string; contactSourceUrl: string;
  status: "enriched" | "no_public_contact" | "partial";
  sources: Array<{ url: string; emailFound: boolean; phoneFound: boolean }>;
};
function sameCompanyHost(candidateUrl: string, sourceHost: string) {
  try { const host = new URL(candidateUrl).hostname.toLowerCase().replace(/^www\./, ""); return host === sourceHost || host.endsWith("." + sourceHost); } catch { return false; }
}
function isSourceRelatedHost(candidateHost: string, sourceHost: string, sourceBrandCore: string) {
  if (candidateHost === sourceHost || candidateHost.endsWith("." + sourceHost)) return true;
  return Boolean(sourceBrandCore && candidateHost.split(".").slice(0, -1).some(label => label === sourceBrandCore));
}
function findPublicEmail(content: string, companyHost: string) {
  const matches = content.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  return matches.map(value => value.replace(/[.,;:!?)]+$/, "").toLowerCase()).find(value => {
    const [local, domain] = value.split("@");
    return !/^(noreply|no-reply|donotreply|example|test|admin|user)@/.test(value)
      && !/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(value)
      && !/^(company|example|domain|yourdomain|email)\.(com|net|org|io)$/i.test(domain || "")
      && Boolean(domain && (domain === companyHost || domain.endsWith("." + companyHost)))
      && Boolean(local && local.length >= 2);
  }) || "";
}
function findPublicPhone(content: string) {
  const matches = content.match(/(?:\+?\d[\d\s().-]{7,}\d)/g) || [];
  for (const match of matches) {
    const digits = match.replace(/\D/g, "");
    const position = content.indexOf(match);
    const context = content.slice(Math.max(0, position - 140), Math.min(content.length, position + match.length + 140));
    if (digits.length >= 8 && digits.length <= 15 && !/^0{8,}$/.test(digits) && /(phone|telephone|tel\.?|call|contact|mobile|whatsapp)/i.test(context)) {
      return match.trim().replace(/\s+/g, " ").slice(0, 40);
    }
  }
  return "";
}
async function fetchWithTransientRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  onRetry?: (attempt: number, reason: string) => Promise<void>,
) {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (response.status !== 429 && response.status < 500) return response;
      if (attempt === maxAttempts) return response;
      await onRetry?.(attempt + 1, "HTTP " + response.status);
    } catch (error) {
      if (attempt === maxAttempts) throw error;
      const reason = error instanceof Error ? error.name + ": " + error.message.slice(0, 120) : "Network error";
      await onRetry?.(attempt + 1, reason);
    }
    await new Promise(resolve => setTimeout(resolve, attempt * 700));
  }
  throw new Error("Tavily request failed after bounded retries.");
}

async function enrichPublicContacts(candidates: Array<{ company: string; website: string; sourceUrl: string; notes: string; searchScore: number }>, apiKey: string, onRetry?: (stage: string, company: string, attempt: number, reason: string) => Promise<void>) {
  const contactPages = await Promise.all(candidates.slice(0, 20).map(async candidate => {
    const host = normalizedWebsite(candidate.website), homepage = candidate.website;
    try {
      const response = await fetchWithTransientRetry("https://api.tavily.com/search", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
        body: JSON.stringify({ query: "site:" + host + " (contact OR about OR sales OR support) public business email phone", search_depth: "basic", max_results: 4, include_answer: false, include_raw_content: false })
      }, 12000, async (attempt, reason) => onRetry?.("contact_page_search", candidate.company, attempt, reason));
      if (!response.ok) return { host, urls: [homepage] };
      const data = await response.json() as { results?: Array<{ url?: unknown }> };
      const relevant = (data.results || []).flatMap(item => {
        if (typeof item.url !== "string" || !sameCompanyHost(item.url, host)) return [];
        try { const url = new URL(item.url); return ["http:", "https:"].includes(url.protocol) ? [url.toString()] : []; } catch { return []; }
      });
      const preferred = relevant.filter(url => /contact|about|sales|support|team|company/i.test(new URL(url).pathname));
      return { host, urls: Array.from(new Set([homepage, ...preferred.slice(0, 1)])).slice(0, 2) };
    } catch { return { host, urls: [homepage] }; }
  }));
  const urls = Array.from(new Set(contactPages.flatMap(item => item.urls))).slice(0, 40);
  const extracted = new Map<string, string>();
  if (urls.length) {
    try {
      const response = await fetchWithTransientRetry("https://api.tavily.com/extract", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
        body: JSON.stringify({ urls, extract_depth: "basic", format: "text", timeout: 25, include_images: false })
      }, 30000, async (attempt, reason) => onRetry?.("contact_extraction", "batch", attempt, reason));
      if (response.ok) {
        const data = await response.json() as { results?: Array<{ url?: unknown; raw_content?: unknown }> };
        for (const item of data.results || []) if (typeof item.url === "string" && typeof item.raw_content === "string") extracted.set(item.url, item.raw_content);
      }
    } catch { /* Contacts remain unverified if extraction fails. */ }
  }
  const output = new Map<string, PublicContactEvidence>();
  for (const item of contactPages) {
    const pages = item.urls.flatMap(url => { const content = extracted.get(url); return content ? [{ url, content }] : []; });
    let email = "", phone = "", emailSourceUrl = "", contactSourceUrl = "";
    const sources: PublicContactEvidence["sources"] = [];
    for (const page of pages) {
      const pageEmail = findPublicEmail(page.content, item.host), pagePhone = findPublicPhone(page.content);
      sources.push({ url: page.url, emailFound: Boolean(pageEmail), phoneFound: Boolean(pagePhone) });
      if (!email && pageEmail) { email = pageEmail; emailSourceUrl = page.url; }
      if (!phone && pagePhone) { phone = pagePhone; contactSourceUrl = page.url; }
    }
    const status = email || phone ? "enriched" : pages.length ? "no_public_contact" : "partial";
    output.set(item.host, { email, phone, emailSourceUrl, contactSourceUrl, status, sources });
  }
  return { output, attempted: contactPages.length, extractedPages: extracted.size };
}

const agents = [
  { key: "lead_finder", name: "Lead Finder" },
  { key: "lead_enrichment", name: "Lead Enrichment" },
  { key: "lead_scoring", name: "Lead Scoring" },
  { key: "outreach", name: "Outreach Drafts", availability: "connected" },
  { key: "outbound_delivery", name: "Outbound Delivery", availability: "not_connected" },
  { key: "reply_followup", name: "Reply & Follow-up", availability: "not_connected" },
];

async function authorize(request: Request) {
  if (!isSameOrigin(request)) return { response: NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 }) };
  if (!(process.env.LEADHUT_DATABASE_URL || process.env.DATABASE_URL)) return { response: NextResponse.json({ error: "Cloud database is not configured." }, { status: 503 }) };
  try {
    const workspaceId = await getWorkspaceId(request);
    if (!workspaceId) return { response: NextResponse.json({ error: "Workspace session is invalid or expired." }, { status: 401 }) };
    return { workspaceId };
  } catch {
    return { response: NextResponse.json({ error: "Workspace authorization failed." }, { status: 503 }) };
  }
}

async function event(sql: ReturnType<typeof getSql>, workspaceId: string, workflowId: string, taskId: string, agent: string, type: string, message: string, details: Record<string, unknown> = {}) {
  await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details) values (${workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, ${agent}, ${type}, ${message.slice(0, 500)}, ${JSON.stringify(details)}::jsonb)`;
}

async function beginTask(sql: ReturnType<typeof getSql>, workspaceId: string, workflowId: string, agent: string, input: Record<string, unknown>) {
  const rows = await sql`insert into agent_tasks (workspace_id, workflow_id, agent_key, status, input, started_at, attempt_count) values (${workspaceId}, ${workflowId}::uuid, ${agent}, 'running', ${JSON.stringify(input)}::jsonb, now(), 1) returning id`;
  const id = String(rows[0].id);
  await event(sql, workspaceId, workflowId, id, agent, "started", agents.find(item => item.key === agent)?.name + " started.", input);
  return id;
}

async function finishTask(sql: ReturnType<typeof getSql>, workspaceId: string, workflowId: string, taskId: string, agent: string, output: Record<string, unknown>, message: string) {
  await sql`update agent_tasks set status='completed', output=${JSON.stringify(output)}::jsonb, finished_at=now(), updated_at=now() where id=${taskId}::uuid and workspace_id=${workspaceId}`;
  await event(sql, workspaceId, workflowId, taskId, agent, "completed", message, output);
}

async function failTask(sql: ReturnType<typeof getSql>, workspaceId: string, workflowId: string, taskId: string, agent: string, error: string) {
  await sql`update agent_tasks set status='failed', error_message=${error.slice(0, 500)}, finished_at=now(), updated_at=now() where id=${taskId}::uuid and workspace_id=${workspaceId}`;
  await event(sql, workspaceId, workflowId, taskId, agent, "failed", error.slice(0, 500));
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const sql = getSql();
    const [tasks, events, counts, gmailRows, replies] = await Promise.all([
      sql`select id, workflow_id, agent_key, status, input, output, error_message, attempt_count, started_at, finished_at, created_at, updated_at from agent_tasks where workspace_id=${auth.workspaceId} order by created_at desc limit 40`,
      sql`select id, workflow_id, task_id, agent_key, event_type, message, details, created_at from agent_events where workspace_id=${auth.workspaceId} order by created_at desc, id desc limit 60`,
      sql`select count(*)::int as total, count(*) filter (where verification='verified')::int as verified, coalesce(round(avg(lead_score)),0)::int as average_lead_score, coalesce(round(avg(completeness_score)),0)::int as average_completeness from prospects where workspace_id=${auth.workspaceId}`,
      sql`select scope from workspace_gmail_connections where workspace_id=${auth.workspaceId} limit 1`,
      sql`select id, customer_name, customer_message, reply_draft, status, sender_email, created_at from workspace_sales_conversations where workspace_id=${auth.workspaceId} and gmail_message_id is not null order by created_at desc limit 12`
    ]);
    const usageRows = await sql`select feature, used from free_plan_usage where workspace_id=${auth.workspaceId} and month_start=date_trunc('month', now())::date`;
    const gmailScopes = String(gmailRows[0]?.scope || "").split(" ");
    const gmailCanSend = gmailScopes.includes("https://www.googleapis.com/auth/gmail.send");
    const gmailCanRead = gmailScopes.includes("https://www.googleapis.com/auth/gmail.readonly");
    const currentAgents = agents.map(agent => agent.key === "outbound_delivery" ? { ...agent, availability: gmailCanSend ? "connected" : "not_connected" } : agent.key === "reply_followup" ? { ...agent, availability: gmailCanRead ? "connected" : "not_connected" } : agent);
    const usage = { prospects: 0, drafts: 0, analyses: 0 };
    for (const row of usageRows) {
      const feature = String(row.feature);
      if (feature === "prospects" || feature === "drafts" || feature === "analyses") {
        usage[feature as keyof typeof usage] = Number(row.used || 0);
      }
    }
    return NextResponse.json({ ok: true, tasks, events, replies, prospects: counts[0] || { total: 0, verified: 0 }, agents: currentAgents, freeUsage: usage, freeLimits: { prospects: 20, drafts: 10 } });
  } catch {
    return NextResponse.json({ error: "Could not load agent activity." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Live discovery requires TAVILY_API_KEY in the hosting environment." }, { status: 503 });
  let body: { website?: unknown; saleType?: unknown; askingPrice?: unknown; priceCurrency?: unknown; profile?: { businessName?: unknown; pageTitle?: unknown; industry?: unknown; description?: unknown; keywords?: unknown; saleType?: unknown; askingPrice?: unknown; priceCurrency?: unknown } };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  if (typeof body.website !== "string" || body.website.length > 500) return NextResponse.json({ error: "Enter the business website first." }, { status: 400 });
  let source: URL;
  try { source = new URL(body.website); } catch { return NextResponse.json({ error: "Enter a valid website URL." }, { status: 400 }); }
  if (source.protocol !== "https:" || !source.hostname.includes(".") || source.username || source.password) return NextResponse.json({ error: "Use a public HTTPS business website." }, { status: 400 });
  const rawAskingPrice = body.askingPrice ?? body.profile?.askingPrice;
  const askingPrice = typeof rawAskingPrice === "number" && Number.isFinite(rawAskingPrice) && rawAskingPrice > 0 && rawAskingPrice <= 1_000_000_000_000 ? rawAskingPrice : null;
  const rawCurrency = body.priceCurrency ?? body.profile?.priceCurrency;
  const priceCurrency = typeof rawCurrency === "string" && ["INR", "USD", "GBP", "EUR"].includes(rawCurrency) ? rawCurrency : "INR";
  if (askingPrice === null) return NextResponse.json({ error: "Enter a valid expected selling price." }, { status: 400 });
  const profile = {
    businessName: typeof body.profile?.businessName === "string" ? body.profile.businessName.trim().slice(0, 120) : "",
    pageTitle: typeof body.profile?.pageTitle === "string" ? body.profile.pageTitle.trim().slice(0, 180) : "",
    industry: typeof body.profile?.industry === "string" ? body.profile.industry.trim().slice(0, 120) : "",
    description: typeof body.profile?.description === "string" ? body.profile.description.trim().slice(0, 400) : "",
    keywords: Array.isArray(body.profile?.keywords) ? body.profile.keywords.filter((value): value is string => typeof value === "string").map(value => value.trim().slice(0, 60)).filter(Boolean).slice(0, 10) : [],
    saleType: (["domain", "website", "repository", "full_business"] as const).includes((body.saleType || body.profile?.saleType) as "domain" | "website" | "repository" | "full_business") ? (body.saleType || body.profile?.saleType) as "domain" | "website" | "repository" | "full_business" : "full_business",
    askingPrice,
    priceCurrency,
  };
  const workflowId = randomUUID();
  const sql = getSql();
  let completed = 0;
  let saved = 0;
  let drafts = 0;
  let candidatesFound = 0;
  let duplicatesSkipped = 0;
  let publicEmailsFound = 0;
  let publicPhonesFound = 0;
  let prospectLimitReached = false;
  let draftLimitReached = false;
  const taskIds: Record<string, string> = {};

  try {
    const strategy = buildBuyerStrategy(profile, source.hostname);
    const askingPriceLabel = new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(askingPrice);
    const priceContext = `The seller asks ${priceCurrency} ${askingPriceLabel}. Prioritize credible buyers whose acquisition budgets or typical deal sizes could plausibly fit this asking price; do not assume the price is independently verified.`;
    const buyerResearchRules = "Research actual potential acquirers, not ordinary customers, vendors, competitors without acquisition signals, blog posts, news articles, listicles, review pages, directories, marketplaces or generic guides. Prefer official company websites and evidence on the company site of acquisitions, portfolio ownership, investment activity, domain/website buying, software asset acquisition, or a relevant operating portfolio. Return a company only when the result itself supports both asset-category fit and buyer/operator evidence. Never infer willingness to buy from industry similarity alone.";
    strategy.searchQueries = strategy.searchQueries.map(query => `${query} ${priceContext} ${buyerResearchRules}`);
    const finderTask = await beginTask(sql, auth.workspaceId, workflowId, "lead_finder", {
      website: source.toString(), profile, askingPrice, priceCurrency, buyerStrategy: strategy,
    });
    taskIds.lead_finder = finderTask;
    const sourceDomain = source.hostname.toLowerCase().replace(/^www\\./, "");
    const searchBatches = await Promise.all(strategy.searchQueries.map(async (query, index) => {
      const response = await fetchWithTransientRetry("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
        body: JSON.stringify({
          query,
          search_depth: "advanced",
          max_results: 8,
          exclude_domains: [sourceDomain],
          include_answer: false,
          include_raw_content: false,
        }),
      }, 20000, async (attempt, reason) => {
        await event(sql, auth.workspaceId, workflowId, finderTask, "lead_finder", "retry_scheduled",
          "Temporary search issue; retrying buyer segment research.",
          { segment: strategy.buyerSegments[index], attempt, reason });
        await sql`update agent_tasks set attempt_count=greatest(attempt_count, ${attempt}), updated_at=now() where id=${finderTask}::uuid and workspace_id=${auth.workspaceId}`;
      });
      if (!response.ok) throw new Error(response.status === 429
        ? "Tavily rate limit reached while researching buyer segments. Try again later."
        : "Tavily could not complete buyer segment research.");
      const payload = await response.json() as {
        results?: Array<{ title?: unknown; url?: unknown; content?: unknown; score?: unknown }>;
      };
      return {
        segment: strategy.buyerSegments[index],
        query,
        results: Array.isArray(payload.results) ? payload.results : [],
      };
    }));
    const raw = searchBatches.flatMap(batch =>
      batch.results.map(item => ({ ...item, buyerSegment: batch.segment }))
    );
    await finishTask(sql, auth.workspaceId, workflowId, finderTask, "lead_finder", {
      businessModel: strategy.businessModel,
      askingPrice, priceCurrency,
      buyerSegments: strategy.buyerSegments,
      rationale: strategy.rationale,
      searches: searchBatches.map(batch => ({ segment: batch.segment, query: batch.query, resultsFound: batch.results.length })),
      resultsFound: raw.length,
    }, `Built a buyer strategy with ${strategy.buyerSegments.length} segments and found ${raw.length} public search results.`);
    completed++;

    const enrichTask = await beginTask(sql, auth.workspaceId, workflowId, "lead_enrichment", { inputResults: raw.length });
    taskIds.lead_enrichment = enrichTask;
    const seenCandidateHosts = new Set<string>();
    const candidates = raw.flatMap(item => {
      if (typeof item.url !== "string" || typeof item.title !== "string") return [];
      try {
        const u = new URL(item.url);
        const host = u.hostname.toLowerCase().replace(/^www\./, "");
        const sourceHost = source.hostname.toLowerCase().replace(/^www\./, "");
        const sourceBrandCore = normalizedCompany(profile.businessName || "").split(" ").filter(word => word.length > 2 && !["the", "company", "business", "solutions", "technology", "directory", "platform"].includes(word))[0] || "";
        if (!["http:", "https:"].includes(u.protocol) || !host.includes(".") || isSourceRelatedHost(host, sourceHost, sourceBrandCore)) return [];
        if (excludedBuyerHosts.test(host) || editorialPath.test(u.pathname)) return [];
        if (/\.(pdf|docx?|xlsx?|pptx?|zip|png|jpe?g|gif|svg|mp4)$/i.test(u.pathname)) return [];
        const title = item.title.replace(/\s+[|–-]\s+.*$/, "").trim().slice(0, 140);
        const snippet = typeof item.content === "string" ? item.content.slice(0, 1200) : "";
        if (title.length < 3 || editorialTitle.test(title) || editorialSnippet.test(snippet)) return [];
        if (title.length < 3 || /^(home|homepage|about( us)?|contact( us)?|meet the team|our team|team|use cases?|case studies|pricing|docs?|documentation|api|blog|news|careers|solutions?)$/i.test(title)) return [];
        if (sourceBrandCore && normalizedCompany(title).includes(sourceBrandCore)) return [];
        const evidence = buyerEvidence([title, host, snippet].join(" "), profile.saleType);
        if (!evidence.category || (!evidence.acquisition && !evidence.operator)) return [];
        if (seenCandidateHosts.has(host)) return [];
        seenCandidateHosts.add(host);
        return [{
          company: title, website: u.origin, sourceUrl: u.toString(),
          notes: [snippet, "Buyer segment: " + String(item.buyerSegment || "General fit"),
            "Buyer evidence: " + [evidence.acquisition ? "acquisition activity/intent" : "", evidence.operator ? "relevant operator profile" : "", evidence.category ? "asset-category fit" : ""].filter(Boolean).join(", ")].filter(Boolean).join(" ").slice(0, 1200),
          searchScore: typeof item.score === "number" ? item.score : 0,
          buyerEvidenceScore: evidence.evidenceScore,
          buyerEvidence: { acquisition: evidence.acquisition, operator: evidence.operator, category: evidence.category },
        }];
      } catch { return []; }
    });
    const publiclyRoutable = await Promise.all(candidates.map(async candidate => ({
      candidate,
      allowed: await isPublicCandidateUrl(candidate.website),
    })));
    const safeCandidates = publiclyRoutable.filter(item => item.allowed).map(item => item.candidate);
    const rejectedPrivateHosts = candidates.length - safeCandidates.length;
    candidatesFound = safeCandidates.length;
    const enrichment = await enrichPublicContacts(safeCandidates, apiKey, async (stage, company, attempt, reason) => {
      await event(sql, auth.workspaceId, workflowId, enrichTask, "lead_enrichment", "retry_scheduled",
        "Temporary contact research issue; retrying " + stage + ".",
        { stage, company, attempt, reason });
      await sql`update agent_tasks set attempt_count=greatest(attempt_count, ${attempt}), updated_at=now() where id=${enrichTask}::uuid and workspace_id=${auth.workspaceId}`;
    });
    const contactEvidence = enrichment.output;
    const enrichedCount = Array.from(contactEvidence.values()).filter(item => item.status === "enriched").length;
    const emailCount = Array.from(contactEvidence.values()).filter(item => Boolean(item.email)).length;
    const phoneCount = Array.from(contactEvidence.values()).filter(item => Boolean(item.phone)).length;
    publicEmailsFound = emailCount;
    publicPhonesFound = phoneCount;
    for (const candidate of candidates) {
      const evidence = contactEvidence.get(normalizedWebsite(candidate.website));
      await event(sql, auth.workspaceId, workflowId, enrichTask, "lead_enrichment", "contact_checked",
        "Checked public contact details for " + candidate.company + ": " + (evidence?.status || "partial") + ".",
        { company: candidate.company, website: candidate.website, status: evidence?.status || "partial", emailFound: Boolean(evidence?.email), phoneFound: Boolean(evidence?.phone), emailSourceUrl: evidence?.emailSourceUrl || "", contactSourceUrl: evidence?.contactSourceUrl || "" });
    }
    await finishTask(sql, auth.workspaceId, workflowId, enrichTask, "lead_enrichment",
      { candidates: safeCandidates.length, rejectedUnsafeHosts: rejectedPrivateHosts, companiesChecked: enrichment.attempted, pagesExtracted: enrichment.extractedPages, publicEmailsFound: emailCount, publicPhonesFound: phoneCount, contactsWithEvidence: enrichedCount, note: "Only contact details extracted from the company's own website are recorded as publicly evidenced. No guessed emails or inferred people." },
      "Checked public company pages for " + enrichment.attempted + " companies; found " + emailCount + " public emails and " + phoneCount + " public phone numbers. Other records remain unverified.");
    completed++;

    const scoreTask = await beginTask(sql, auth.workspaceId, workflowId, "lead_scoring", { candidates: safeCandidates.length, rejectedUnsafeHosts: rejectedPrivateHosts });
    taskIds.lead_scoring = scoreTask;
    const scored = safeCandidates.map(item => {
      const evidence = contactEvidence.get(normalizedWebsite(item.website));
      const email = evidence?.email || "", phone = evidence?.phone || "";
      const verified = evidence?.status === "enriched";
      const score = Math.max(0, Math.min(100, Math.round(item.searchScore * 20 + (item.buyerEvidenceScore || 0) * 0.45 + (item.website ? 10 : 0) + (email ? 10 : 0) + (phone ? 5 : 0) + (verified ? 5 : 0))));
      const completeness = (item.website ? 25 : 0) + (email ? 25 : 0) + (phone ? 15 : 0) + (item.sourceUrl ? 20 : 0) + (item.notes ? 15 : 0);
      const scoreBand = score >= 70 ? "hot" : score >= 40 ? "warm" : "cold";
      return { ...item, email, phone, evidence, verified, score, completeness, scoreBand };
    }).sort((a,b)=>b.score-a.score);
    const savedRows: Array<{ id: string; company: string; website: string; source_url: string; notes: string; score: number; completeness: number; scoreBand: string }> = [];
    const existingProspects = await sql`select id, company, website from prospects where workspace_id=${auth.workspaceId}`;
    const knownCompanies = new Set(existingProspects.map(row => normalizedCompany(String(row.company || ""))).filter(Boolean));
    const knownWebsites = new Set(existingProspects.map(row => normalizedWebsite(String(row.website || ""))).filter(Boolean));
    for (const item of scored) {
      const companyKey = normalizedCompany(item.company);
      const websiteKey = normalizedWebsite(item.website);
      if ((companyKey && knownCompanies.has(companyKey)) || (websiteKey && knownWebsites.has(websiteKey))) {
        duplicatesSkipped++;
        await event(sql, auth.workspaceId, workflowId, scoreTask, "lead_scoring", "duplicate_skipped", `Skipped possible duplicate: ${item.company}.`, { company: item.company, website: item.website });
        continue;
      }
      const allowed = await reserveFreeUsage(sql, auth.workspaceId, "prospects", 20);
      if (!allowed) {
        prospectLimitReached = true;
        await event(sql, auth.workspaceId, workflowId, scoreTask, "lead_scoring", "free_limit_reached", "Free plan monthly prospect limit reached; remaining prospects were not saved.", { monthlyLimit: 20 });
        break;
      }
      const evidence = item.evidence;
      const evidenceJson = JSON.stringify({ sources: evidence?.sources || [], checkedAt: new Date().toISOString(), method: "Tavily public website extraction", publicContactEvidence: Boolean(item.verified), buyerEvidence: item.buyerEvidence || {}, buyerEvidenceScore: item.buyerEvidenceScore || 0, qualificationMethod: "rule-based public search evidence; not proof of willingness or ability to acquire" });
      const verification = item.verified ? "verified" : "unverified";
      const enrichmentStatus = evidence?.status || "partial";
      const notes = [item.notes || "Found through public web research.", item.email ? "Public email listed on company website: " + item.email : "", item.phone ? "Public phone listed on company website: " + item.phone : ""].filter(Boolean).join("\n").slice(0, 1800);
      try {
        const inserted = await sql`insert into prospects (workspace_id, company, website, email, phone, notes, source_url, email_source_url, contact_source_url, enrichment_status, enrichment_evidence, enriched_at, verification, status, lead_score, completeness_score, score_band) values (${auth.workspaceId}, ${item.company}, ${item.website}, ${item.email}, ${item.phone}, ${notes}, ${item.sourceUrl}, ${evidence?.emailSourceUrl || ""}, ${evidence?.contactSourceUrl || ""}, ${enrichmentStatus}, ${evidenceJson}::jsonb, now(), ${verification}, 'new', ${item.score}, ${item.completeness}, ${item.scoreBand}) on conflict (workspace_id, website_host_key) where website_host_key is not null do nothing returning id, company, website, email, phone, notes, source_url, email_source_url, contact_source_url, enrichment_status, verification`;
        if (!inserted.length) {
          await releaseFreeUsage(sql, auth.workspaceId, "prospects");
          duplicatesSkipped++;
          await event(sql, auth.workspaceId, workflowId, scoreTask, "lead_scoring", "duplicate_skipped", `Skipped concurrent duplicate: ${item.company}.`, { company: item.company, website: item.website, reason: "database_unique_domain_guard" });
          continue;
        }
        savedRows.push({ ...(inserted[0] as { id: string; company: string; website: string; source_url: string; notes: string }), score: item.score, completeness: item.completeness, scoreBand: item.scoreBand });
        if (companyKey) knownCompanies.add(companyKey);
        if (websiteKey) knownWebsites.add(websiteKey);
      } catch (error) {
        await releaseFreeUsage(sql, auth.workspaceId, "prospects");
        throw error;
      }
    }
    saved = savedRows.length;
    await finishTask(sql, auth.workspaceId, workflowId, scoreTask, "lead_scoring", { candidatesScored: scored.length, saved: savedRows.length, duplicatesSkipped, prospectLimitReached, topScores: savedRows.slice(0, 10).map(item => ({ company: item.company, score: item.score, scoreBand: item.scoreBand, completeness: item.completeness })), topCandidates: scored.slice(0, 10).map(item => ({ company: item.company, website: item.website, score: item.score, scoreBand: item.scoreBand, completeness: item.completeness, buyerEvidence: item.buyerEvidence, buyerEvidenceScore: item.buyerEvidenceScore, publicEmailFound: Boolean(item.email), contactStatus: item.evidence?.status || "partial", sourceUrl: item.sourceUrl })) }, `Scored ${scored.length} candidates, saved ${savedRows.length} new records, skipped ${duplicatesSkipped} duplicates${prospectLimitReached ? ", and stopped at the Free plan monthly limit" : ""}.`);
    completed++;

    const outreachTask = await beginTask(sql, auth.workspaceId, workflowId, "outreach", { prospectsToDraft: savedRows.length });
    taskIds.outreach = outreachTask;
    for (const item of savedRows) {
      const savedProspect = scored.find(candidate => candidate.website === item.website);
      if (!savedProspect?.email) {
        await event(sql, auth.workspaceId, workflowId, outreachTask, "outreach", "draft_skipped_no_verified_email", "No email draft created because no public company email was found.", { company: item.company, website: item.website });
        continue;
      }
      const allowed = await reserveFreeUsage(sql, auth.workspaceId, "drafts", 10);
      if (!allowed) {
        draftLimitReached = true;
        await event(sql, auth.workspaceId, workflowId, outreachTask, "outreach", "free_limit_reached", "Free plan monthly draft limit reached; remaining drafts were not created.", { monthlyLimit: 10 });
        break;
      }
      const saleLabel = profile.saleType === "domain" ? "domain name" : profile.saleType === "website" ? "website and domain" : profile.saleType === "repository" ? "software repository / source code" : "complete digital business";
      const bodyText = `Hi there,\n\nI’m reaching out because you may be interested in acquiring a ${saleLabel}. The opportunity is associated with ${source.hostname}, with an asking price of ${priceCurrency} ${askingPriceLabel}. If this fits your acquisition interests and budget, I can share further details for your review.\n\nWould you be open to a brief conversation?\n\nBest regards`;
      try {
        await sql`insert into outreach_drafts (workspace_id, prospect_id, company, channel, subject, body, status) values (${auth.workspaceId}, ${item.id}::uuid, ${item.company}, 'email', ${"Potential fit / partnership discussion"}, ${bodyText}, 'draft')`;
        drafts++;
      } catch (error) {
        await releaseFreeUsage(sql, auth.workspaceId, "drafts");
        throw error;
      }
    }
    await finishTask(sql, auth.workspaceId, workflowId, outreachTask, "outreach", { draftsCreated: drafts, delivery: "not_sent" }, `Created ${drafts} email drafts for review. No messages were sent.`);
    completed++;
    await sql`insert into agent_events (workspace_id, workflow_id, agent_key, event_type, message, details) values (${auth.workspaceId}, ${workflowId}::uuid, 'orchestrator', 'workflow_completed', 'Research workflow completed. Gmail is required for outbound delivery and reply sync; every email send requires explicit approval.', ${JSON.stringify({ completedAgents: completed, savedProspects: saved, draftsCreated: drafts, pendingIntegrations: ["authorized outbound email", "inbox reply sync"] })}::jsonb)`;
    return NextResponse.json({ ok: true, workflowId, completedAgents: completed, candidatesFound, savedProspects: saved, duplicatesSkipped, publicEmailsFound, publicPhonesFound, draftsCreated: drafts, prospectLimitReached, draftLimitReached, message: "Research completed. Review unverified prospects and drafts before use; nothing was sent." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Agent workflow failed.";
    for (const [agent, taskId] of Object.entries(taskIds)) {
      try {
        const rows = await sql`select status from agent_tasks where id=${taskId}::uuid and workspace_id=${auth.workspaceId}`;
        if (rows[0]?.status === "running") await failTask(sql, auth.workspaceId, workflowId, taskId, agent, message);
      } catch {}
    }
    try { await sql`insert into agent_events (workspace_id, workflow_id, agent_key, event_type, message) values (${auth.workspaceId}, ${workflowId}::uuid, 'orchestrator', 'workflow_failed', ${message.slice(0,500)})`; } catch {}
    return NextResponse.json({ error: message, workflowId }, { status: 502 });
  }
}
