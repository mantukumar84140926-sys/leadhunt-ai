import { getSql } from "@/lib/db";

type AgentKey =
  | "master_seo"
  | "growth_marketing"
  | "content_marketing"
  | "social_media"
  | "customer_acquisition"
  | "sales_conversion"
  | "payment_billing"
  | "customer_support"
  | "email_communications"
  | "finance_revenue"
  | "analytics_growth"
  | "security_qa_compliance";

type PageSnapshot = {
  path: string;
  url: string;
  status: number;
  title: string;
  description: string;
  h1: string;
  headers: Record<string, string>;
  error?: string;
};

const AGENT_KEYS: AgentKey[] = [
  "master_seo", "growth_marketing", "content_marketing", "social_media",
  "customer_acquisition", "sales_conversion", "payment_billing",
  "customer_support", "email_communications", "finance_revenue",
  "analytics_growth", "security_qa_compliance",
];

function textBetween(html: string, expression: RegExp) {
  return (html.match(expression)?.[1] || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function getBaseUrl() {
  const value = process.env.LEADHUT_CANONICAL_URL;
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    url.pathname = "/";
    url.search = "";
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

async function inspectPage(path: string): Promise<PageSnapshot> {
  const base = getBaseUrl();
  if (!base) return { path, url: "", status: 0, title: "", description: "", h1: "", headers: {}, error: "LEADHUT_CANONICAL_URL is not configured with a valid HTTPS URL." };
  const url = new URL(path, base);
  try {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": "LeadHutInternalOps/1.0 (+owner-authorized read-only check)" },
    });
    const headers: Record<string, string> = {};
    for (const key of ["content-security-policy", "strict-transport-security", "x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy", "content-type"]) {
      const value = response.headers.get(key);
      if (value) headers[key] = value;
    }
    const contentType = response.headers.get("content-type") || "";
    const html = contentType.includes("text/html") ? (await response.text()).slice(0, 700_000) : "";
    return {
      path, url: url.toString(), status: response.status,
      title: textBetween(html, /<title[^>]*>([\s\S]*?)<\/title>/i),
      description: textBetween(html, /<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i)
        || textBetween(html, /<meta\s+[^>]*content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i),
      h1: textBetween(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i),
      headers,
      ...(html ? {} : { error: "The route did not return an HTML document." }),
    };
  } catch (error) {
    return { path, url: url.toString(), status: 0, title: "", description: "", h1: "", headers: {}, error: error instanceof Error ? error.message.slice(0, 160) : "Request failed." };
  }
}

async function inspectSitePaths(paths: string[]) {
  return Promise.all(paths.map(inspectPage));
}

async function platformCounts() {
  const sql = getSql();
  const [workspaces, newWorkspaces, prospects, drafts, usage] = await Promise.all([
    sql`select count(*)::int as total from workspaces`,
    sql`select count(*)::int as total from workspaces where created_at >= now() - interval '30 days'`,
    sql`select count(*)::int as total from prospects`,
    sql`select count(*)::int as total from outreach_drafts`,
    sql`select feature, coalesce(sum(used), 0)::int as used from free_plan_usage where month_start >= date_trunc('month', current_date)::date group by feature order by feature`,
  ]);
  return {
    totalWorkspaces: Number(workspaces[0]?.total || 0),
    newWorkspacesLast30Days: Number(newWorkspaces[0]?.total || 0),
    storedProspectRecords: Number(prospects[0]?.total || 0),
    outreachDraftRecords: Number(drafts[0]?.total || 0),
    currentMonthUsage: usage.map((row) => ({ feature: String(row.feature), used: Number(row.used) })),
    privacy: "Aggregate counts only; no customer names, emails, lead records or message contents were read.",
  };
}

function makeSocialCalendar() {
  const topics = [
    ["Problem / solution", "Stop spending hours building prospect lists. Start with one business link and let LeadHut organize the research workflow.", "LinkedIn"],
    ["Product education", "A good lead list is more than company names. Completeness, evidence and fit matter before outreach.", "LinkedIn"],
    ["Founder story", "LeadHut AI is being built around a simple idea: less repetitive prospecting, more time for real conversations.", "Instagram"],
    ["Workflow explainer", "Discover → enrich → score → draft → review. Keep humans in control before any outbound message is sent.", "LinkedIn"],
    ["Practical tip", "Before contacting a prospect, verify the company website, public contact evidence and relevance to your offer.", "Instagram"],
    ["Feature spotlight", "One workspace to organize prospect research, lead quality and approval-ready outreach drafts.", "LinkedIn"],
    ["Community question", "What takes more time in your sales process: finding the right companies, verifying contacts or writing the first message?", "Instagram"],
  ];
  return topics.map((item, index) => ({
    day: index + 1,
    theme: item[0],
    channel: item[2],
    draft: item[1],
    callToAction: index === 6 ? "Tell us what slows your team down." : "Explore the LeadHut workflow.",
    status: "draft_only",
    approvalRequiredBeforePublishing: true,
  }));
}

function makeEmailSequence() {
  return [
    { day: 0, subject: "Welcome to LeadHut AI", body: "Hi {{first_name}}, welcome to LeadHut AI. Add a business website to begin organizing your prospect research. Review the evidence and lead quality before preparing any outreach.", purpose: "Activation", status: "draft_only" },
    { day: 2, subject: "A better way to review prospects", body: "Hi {{first_name}}, a useful prospect record should show why the company fits, what information is verified and what still needs research. Open your workspace to review lead completeness and next steps.", purpose: "Product education", status: "draft_only" },
    { day: 5, subject: "Ready for your next outreach step?", body: "Hi {{first_name}}, when your prospect research is ready, prepare an outreach draft and review it before sending. LeadHut keeps outbound actions approval-gated.", purpose: "Conversion", status: "draft_only" },
  ];
}

async function runGrowthMarketing() {
  const metrics = await platformCounts();
  return {
    agent: "Growth Marketing Agent",
    mode: "aggregate_product_metrics_and_experiment_planning",
    metrics,
    experiments: [
      { hypothesis: "A clear one-link onboarding promise will improve visitor-to-signup conversion.", experiment: "A/B test the homepage hero against a concrete three-step workflow.", metric: "Signup conversion rate", priority: "P1" },
      { hypothesis: "A guided first-run checklist will improve activation.", experiment: "Measure completion of first analysis, first saved prospect and first outreach draft.", metric: "First-session activation", priority: "P1" },
      { hypothesis: "Proof-led educational content will bring higher-intent visitors.", experiment: "Publish a weekly prospect-quality teardown with no fabricated customer results.", metric: "Qualified organic signups", priority: "P2" },
    ],
    caveat: "No ad platform or analytics connector was queried; recommendations are based on aggregate database counts only.",
  };
}

async function runContentMarketing() {
  const base = getBaseUrl();
  const pages = await inspectSitePaths(["/", "/pricing", "/signup", "/login"]);
  const sitemap = base ? await inspectPage("/sitemap.xml") : null;
  const brand = base?.hostname || "LeadHut AI";
  return {
    agent: "Content Marketing Agent",
    mode: "site_review_and_editorial_brief_generation",
    site: { hostname: brand, pages, sitemapStatus: sitemap?.status || 0 },
    editorialBriefs: [
      { title: "How to qualify B2B prospects before outreach", intent: "Informational", outline: ["Company fit signals", "Public contact evidence", "Lead completeness", "Human review before outreach"] },
      { title: "Lead scoring vs. lead completeness: what is the difference?", intent: "Informational", outline: ["What each score measures", "How to interpret missing fields", "Practical qualification workflow"] },
      { title: "A practical one-link prospect research workflow", intent: "Commercial investigation", outline: ["Start with a company website", "Research and verify", "Prioritize and draft", "Approve before sending"] },
      { title: "Responsible B2B outreach: consent, relevance and opt-outs", intent: "Informational", outline: ["Relevant targeting", "Public business data", "Suppression lists", "Respecting opt-outs"] },
      { title: "How sales teams can keep prospect research organized", intent: "Commercial investigation", outline: ["Centralized records", "Evidence and completeness", "Duplicate prevention", "Next-step visibility"] },
    ],
    nextStep: "Review and edit each brief before publishing; this agent does not change website content.",
  };
}

async function runSocialMedia() {
  return {
    agent: "Social Media Agent",
    mode: "weekly_content_calendar_generation",
    calendar: makeSocialCalendar(),
    safeguards: ["Drafts only; nothing was published.", "No social account was accessed.", "Human approval is required before publishing."],
  };
}

async function runCustomerAcquisition() {
  const pages = await inspectSitePaths(["/", "/pricing", "/signup"]);
  return {
    agent: "Customer Acquisition Agent",
    mode: "public_funnel_review_and_channel_plan",
    publicFunnel: pages.map(page => ({ path: page.path, status: page.status, title: page.title, description: page.description, error: page.error || null })),
    idealCustomerProfiles: [
      { segment: "Small B2B agencies", pain: "Manual company research and inconsistent prospect records", message: "Spend less time collecting basics and more time qualifying fit." },
      { segment: "Founder-led SaaS teams", pain: "No dedicated sales operations capacity", message: "A structured prospect workflow without adding repetitive admin." },
      { segment: "Lean outbound teams", pain: "Fragmented research, scoring and draft preparation", message: "Keep prospect research and reviewed outreach in one workflow." },
    ],
    acquisitionPlan: [
      { channel: "SEO", action: "Publish the five educational briefs from the Content Marketing Agent and link them to relevant product pages." },
      { channel: "Founder-led LinkedIn", action: "Share practical prospect qualification examples and product build notes." },
      { channel: "Partner referrals", action: "Approach sales consultants and small CRM implementation agencies with a reviewable product walkthrough." },
    ],
    safeguards: "No third-party people were scraped, no emails were sent and no customer lead data was accessed.",
  };
}

async function runSalesConversion() {
  const pages = await inspectSitePaths(["/", "/pricing", "/signup", "/login"]);
  const issues = pages.flatMap(page => {
    const items: string[] = [];
    if (page.status !== 200) items.push(page.path + " returned HTTP " + page.status + ".");
    if (!page.title) items.push(page.path + " has no detectable page title.");
    if (!page.description) items.push(page.path + " has no detectable meta description.");
    return items;
  });
  return {
    agent: "Sales Conversion Agent",
    mode: "public_conversion_path_diagnostics",
    routeChecks: pages.map(page => ({ path: page.path, status: page.status, title: page.title, h1: page.h1, error: page.error || null })),
    findings: issues,
    recommendations: [
      "Keep the primary CTA consistent from homepage to signup.",
      "Explain the free tier, monthly limits and paid upgrade trigger before signup.",
      "Show a short, truthful example of the output users receive after entering a business URL.",
      "Track signup, first analysis, first saved prospect and first approved draft as separate funnel events.",
    ],
    noChangesMade: true,
  };
}

async function runPaymentBilling() {
  const sql = getSql();
  const tables = await sql`select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' and (table_name ilike '%billing%' or table_name ilike '%payment%' or table_name ilike '%subscription%' or table_name ilike '%invoice%') order by table_name`;
  const providers = [
    { provider: "Stripe", configured: Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET) },
    { provider: "Razorpay", configured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) },
  ];
  return {
    agent: "Payment & Billing Agent",
    mode: "billing_integration_readiness_audit",
    providerReadiness: providers,
    billingTablesDetected: tables.map((row) => String(row.table_name)),
    status: providers.some(item => item.configured) && tables.length ? "partial_readiness_detected" : "not_connected",
    limitations: ["No payment was created, captured, refunded or modified.", "No webhook was called or verified.", "A provider secret being present does not prove a working integration; end-to-end verification is still required."],
    nextActions: ["Choose one payment provider.", "Implement signed webhook verification and idempotent event storage.", "Add subscription and invoice records before reporting MRR or churn."],
  };
}

async function runCustomerSupport() {
  const pages = await inspectSitePaths(["/", "/pricing"]);
  const supportEmail = process.env.SUPPORT_EMAIL || "";
  return {
    agent: "Customer Support Agent",
    mode: "support_readiness_and_faq_draft",
    supportContactConfigured: Boolean(supportEmail),
    publicPages: pages.map(page => ({ path: page.path, status: page.status, title: page.title })),
    faqDrafts: [
      { question: "What does LeadHut AI do?", answer: "LeadHut AI helps organize business prospect research, lead quality review and outreach preparation." },
      { question: "Do messages send automatically?", answer: "Outbound actions are designed to require review and approval before sending." },
      { question: "Can I use LeadHut for free?", answer: "A free tier is planned; current plan limits and availability should be confirmed on the pricing page." },
      { question: "How do I get help?", answer: supportEmail ? "Contact the support team at " + supportEmail + "." : "A verified support contact is not configured yet." },
    ],
    operationalGap: "There is no dedicated support-ticket table or connected helpdesk in the current database schema.",
  };
}

async function runEmailCommunications() {
  return {
    agent: "Email & Communications Agent",
    mode: "lifecycle_email_draft_generation",
    sequences: makeEmailSequence(),
    safeguards: ["No email was sent.", "No mailbox was accessed.", "Personalization placeholders must be populated and content approved before use."],
  };
}

async function runFinanceRevenue() {
  const sql = getSql();
  const tables = await sql`select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' and (table_name ilike '%billing%' or table_name ilike '%payment%' or table_name ilike '%subscription%' or table_name ilike '%invoice%' or table_name ilike '%refund%') order by table_name`;
  return {
    agent: "Finance & Revenue Agent",
    mode: "verified_financial_data_readiness",
    billingDataSources: tables.map((row) => String(row.table_name)),
    revenueReporting: "unavailable",
    reason: tables.length ? "Potential billing tables exist, but their schemas and verified payment events have not been mapped into a trusted revenue ledger." : "No billing, payment, subscription, invoice or refund tables were found in the current public schema.",
    metricsReported: false,
    safeguards: "No revenue, MRR, ARR, refunds or profit figures were estimated or fabricated.",
    nextActions: ["Connect a payment provider.", "Persist verified webhook events.", "Reconcile invoices, refunds and fees before enabling financial reporting."],
  };
}

async function runAnalyticsGrowth() {
  const metrics = await platformCounts();
  const sql = getSql();
  const activity = await sql`select status, count(*)::int as total from internal_agent_runs where created_at >= now() - interval '30 days' group by status order by status`;
  return {
    agent: "Analytics & Growth Agent",
    mode: "privacy_safe_platform_usage_report",
    generatedAt: new Date().toISOString(),
    platformMetrics: metrics,
    internalAgentRunsLast30Days: activity.map((row) => ({ status: String(row.status), total: Number(row.total) })),
    recommendedEventsToInstrument: ["signup_completed", "first_analysis_completed", "prospect_saved", "draft_created", "draft_approved", "subscription_started", "subscription_cancelled"],
    caveat: "Counts are aggregate database records, not unique active users or verified revenue. No analytics vendor was queried.",
  };
}

async function runSecurityQaCompliance() {
  const page = await inspectPage("/");
  const requiredHeaders = ["strict-transport-security", "x-content-type-options", "referrer-policy", "content-security-policy"];
  const missingHeaders = requiredHeaders.filter(key => !page.headers[key]);
  const sql = getSql();
  const tables = await sql`select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by table_name`;
  const envChecks = [
    { name: "LEADHUT_ADMIN_EMAIL", configured: Boolean(process.env.LEADHUT_ADMIN_EMAIL) },
    { name: "LEADHUT_CANONICAL_URL", configured: Boolean(process.env.LEADHUT_CANONICAL_URL) },
    { name: "DATABASE_URL", configured: Boolean(process.env.DATABASE_URL) },
    { name: "GOOGLE_CLIENT_ID", configured: Boolean(process.env.GOOGLE_CLIENT_ID) },
    { name: "GOOGLE_CLIENT_SECRET", configured: Boolean(process.env.GOOGLE_CLIENT_SECRET) },
    { name: "GOOGLE_TOKEN_ENCRYPTION_KEY", configured: Boolean(process.env.GOOGLE_TOKEN_ENCRYPTION_KEY) },
  ];
  return {
    agent: "Security, QA & Compliance Agent",
    mode: "read_only_security_configuration_and_headers_check",
    homepage: { status: page.status, headers: page.headers, missingRecommendedHeaders: missingHeaders },
    environmentReadiness: envChecks,
    database: { publicTableCount: tables.length, internalAgentTablesPresent: ["internal_agent_definitions", "internal_agent_runs", "internal_agent_events"].every(name => tables.some((row) => String(row.table_name) === name)) },
    findings: [
      ...(page.status !== 200 ? ["Homepage did not return HTTP 200."] : []),
      ...(missingHeaders.length ? ["Recommended response headers missing: " + missingHeaders.join(", ") + "."] : []),
      ...(!envChecks.find(item => item.name === "GOOGLE_TOKEN_ENCRYPTION_KEY")?.configured ? ["Gmail token encryption key is not configured."] : []),
    ],
    safeguards: ["Environment variable values and secrets were never returned.", "No user records were read.", "This is a lightweight configuration check, not a penetration test or legal compliance certification."],
  };
}


async function runMasterSeo() {
  const base = getBaseUrl();
  if (!base) {
    return { agent: "Master SEO Agent", mode: "read_only_technical_seo_audit", error: "LEADHUT_CANONICAL_URL is not configured with a valid HTTPS URL.", changesMade: false };
  }
  const [robotsResponse, sitemapResponse] = await Promise.all([
    fetch(new URL("/robots.txt", base), { redirect: "manual", signal: AbortSignal.timeout(8000) }).catch(() => null),
    fetch(new URL("/sitemap.xml", base), { redirect: "manual", signal: AbortSignal.timeout(8000) }).catch(() => null),
  ]);
  const robotsText = robotsResponse?.ok ? (await robotsResponse.text()).slice(0, 50000) : "";
  const sitemapText = sitemapResponse?.ok ? (await sitemapResponse.text()).slice(0, 500000) : "";
  const urls = Array.from(sitemapText.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi))
    .map(match => {
      try {
        const url = new URL(match[1].trim(), base);
        return url.protocol === "https:" && url.origin === base.origin ? url.pathname : null;
      } catch { return null; }
    })
    .filter((path): path is string => Boolean(path))
    .slice(0, 15);
  const paths = urls.length ? urls : ["/", "/pricing", "/signup", "/login"];
  const pages = await inspectSitePaths(paths);
  const findings = pages.flatMap(page => [
    ...(page.status !== 200 ? [{ severity: "high", path: page.path, issue: "HTTP status " + page.status }] : []),
    ...(!page.title ? [{ severity: "medium", path: page.path, issue: "Missing title" }] : []),
    ...(!page.description ? [{ severity: "medium", path: page.path, issue: "Missing meta description" }] : []),
    ...(!page.h1 ? [{ severity: "low", path: page.path, issue: "Missing H1" }] : []),
  ]);
  if (!robotsResponse?.ok) findings.push({ severity: "medium", path: "/robots.txt", issue: "robots.txt unavailable" });
  if (!sitemapResponse?.ok) findings.push({ severity: "high", path: "/sitemap.xml", issue: "sitemap.xml unavailable" });
  if (/disallow:\s*\//i.test(robotsText)) findings.push({ severity: "high", path: "/robots.txt", issue: "robots.txt appears to disallow the whole site" });
  return {
    agent: "Master SEO Agent",
    mode: "scheduled_read_only_technical_seo_audit",
    auditedAt: new Date().toISOString(),
    robots: { status: robotsResponse?.status || 0, available: Boolean(robotsResponse?.ok) },
    sitemap: { status: sitemapResponse?.status || 0, available: Boolean(sitemapResponse?.ok), discoveredUrls: urls.length, checkedUrls: pages.length },
    summary: { pagesChecked: pages.length, high: findings.filter(item => item.severity === "high").length, medium: findings.filter(item => item.severity === "medium").length, low: findings.filter(item => item.severity === "low").length },
    pages,
    findings,
    changesMade: false,
    safeguards: ["Read-only audit; no production content, metadata, robots rules or sitemap were changed.", "Search Console indexing requests are not sent by this scheduled audit."],
  };
}

export function isRunnableInternalAgent(agentKey: string): agentKey is AgentKey {
  return AGENT_KEYS.includes(agentKey as AgentKey);
}

export async function executeInternalAgent(agentKey: AgentKey) {
  switch (agentKey) {
    case "master_seo": return runMasterSeo();
    case "growth_marketing": return runGrowthMarketing();
    case "content_marketing": return runContentMarketing();
    case "social_media": return runSocialMedia();
    case "customer_acquisition": return runCustomerAcquisition();
    case "sales_conversion": return runSalesConversion();
    case "payment_billing": return runPaymentBilling();
    case "customer_support": return runCustomerSupport();
    case "email_communications": return runEmailCommunications();
    case "finance_revenue": return runFinanceRevenue();
    case "analytics_growth": return runAnalyticsGrowth();
    case "security_qa_compliance": return runSecurityQaCompliance();
  }
}


/**
 * Read-only Master CEO / Orchestrator report.
 * It coordinates the 12 internal agents by summarizing their persisted runs;
 * it never dispatches external actions or changes customer/business data.
 */
export async function executeCeoOrchestrator(workspaceId: string) {
  const sql = getSql();
  const [agents, recentFailures, pendingApprovals] = await Promise.all([
    sql`select d.agent_key, d.display_name, d.enabled, d.approval_required,
      count(r.id) filter (where r.created_at >= now() - interval '24 hours')::int as runs_24h,
      count(r.id) filter (where r.created_at >= now() - interval '24 hours' and r.status = 'failed')::int as failures_24h,
      count(r.id) filter (where r.status = 'running')::int as currently_running,
      max(r.finished_at) as last_finished_at
      from internal_agent_definitions d
      left join internal_agent_runs r on r.agent_key = d.agent_key and r.workspace_id = ${workspaceId}::uuid
      where d.agent_key <> 'ceo_orchestrator'
      group by d.agent_key, d.display_name, d.enabled, d.approval_required
      order by d.agent_key`,
    sql`select agent_key, count(*)::int as total
      from internal_agent_runs
      where workspace_id = ${workspaceId}::uuid
        and status = 'failed'
        and created_at >= now() - interval '24 hours'
      group by agent_key order by total desc, agent_key`,
    sql`select (
        (select count(*) from internal_agent_runs
          where workspace_id = ${workspaceId}::uuid and status = 'pending_approval')
        +
        (select count(*) from agent_tasks
          where workspace_id = ${workspaceId}::uuid and status = 'pending_approval')
      )::int as total`,
  ]);
  const normalized = agents.map((row) => ({
    agentKey: String(row.agent_key),
    name: String(row.display_name),
    enabled: Boolean(row.enabled),
    approvalRequired: Boolean(row.approval_required),
    runsLast24Hours: Number(row.runs_24h || 0),
    failuresLast24Hours: Number(row.failures_24h || 0),
    currentlyRunning: Number(row.currently_running || 0),
    lastFinishedAt: row.last_finished_at ? new Date(String(row.last_finished_at)).toISOString() : null,
  }));
  return {
    agent: "Master CEO / Orchestrator",
    mode: "read_only_internal_operations_orchestration",
    generatedAt: new Date().toISOString(),
    internalAgentsExpected: 12,
    internalAgentsRegistered: normalized.length,
    enabledAgents: normalized.filter((agent) => agent.enabled).length,
    runsLast24Hours: normalized.reduce((sum, agent) => sum + agent.runsLast24Hours, 0),
    failuresLast24Hours: normalized.reduce((sum, agent) => sum + agent.failuresLast24Hours, 0),
    pendingApprovals: Number(pendingApprovals[0]?.total || 0),
    agents: normalized,
    failureBreakdown: recentFailures.map((row) => ({ agentKey: String(row.agent_key), failures: Number(row.total) })),
    safeguards: [
      "Read-only coordination report; no agent was dispatched by this endpoint.",
      "No email, social post, payment or customer-facing action was executed.",
      "External actions remain approval-gated.",
    ],
  };
}
