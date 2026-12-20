import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getWorkspaceForSessionToken, readCookie, SESSION_COOKIE } from "@/lib/account-auth";
import { isSameOrigin } from "@/lib/workspace-auth";
import { executeInternalAgent, isRunnableInternalAgent } from "@/lib/internal-agent-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store, max-age=0" };
const MAX_PAGES = 15;

async function authorize(request: Request) {
  if (!isSameOrigin(request)) return { response: NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403, headers: noStore }) };
  const session = await getWorkspaceForSessionToken(readCookie(request, SESSION_COOKIE));
  const ownerEmail = process.env.LEADHUT_ADMIN_EMAIL?.trim().toLowerCase();
  if (!session || !ownerEmail || session.email.toLowerCase() !== ownerEmail) {
    return { response: NextResponse.json({ error: "Owner-only access is not configured for this account." }, { status: 403, headers: noStore }) };
  }
  return { session };
}

function extract(html: string, pattern: RegExp) {
  const match = html.match(pattern);
  return (match?.[1] || "").replace(/\s+/g, " ").trim();
}

function absoluteSameHost(value: string, base: URL) {
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" && url.origin === base.origin ? url : null;
  } catch { return null; }
}

async function getPage(url: URL) {
  try {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10000), headers: { "User-Agent": "LeadHutSEOAudit/1.0 (+read-only technical audit)" } });
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) return { url: url.toString(), status: response.status, contentType, error: contentType ? "Not an HTML page" : "Missing content type" };
    const html = (await response.text()).slice(0, 1_500_000);
    const title = extract(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
    const description = extract(html, /<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i)
      || extract(html, /<meta\s+[^>]*content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i);
    const canonical = extract(html, /<link\s+[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/i)
      || extract(html, /<link\s+[^>]*href=["']([^"']+)["'][^>]*rel=["']canonical["'][^>]*>/i);
    const robots = extract(html, /<meta\s+[^>]*name=["']robots["'][^>]*content=["']([^"']*)["'][^>]*>/i)
      || extract(html, /<meta\s+[^>]*content=["']([^"']*)["'][^>]*name=["']robots["'][^>]*>/i);
    const h1Count = (html.match(/<h1\b/gi) || []).length;
    const images = html.match(/<img\b[^>]*>/gi) || [];
    const imagesMissingAlt = images.filter(tag => !/\balt\s*=\s*["'][^"']*["']/i.test(tag)).length;
    const internalLinks = (html.match(/<a\b[^>]*href=["'](?:https:\/\/[^"' ]+|\/)[^"']*["'][^>]*>/gi) || []).length;
    const hasStructuredData = /application\/ld\+json/i.test(html);
    const findings: Array<{ severity: "high" | "medium" | "low"; code: string; message: string }> = [];
    if (response.status !== 200) findings.push({ severity: "high", code: "http_status", message: "Page returned HTTP " + response.status + "." });
    if (!title) findings.push({ severity: "medium", code: "missing_title", message: "Page has no detectable title." });
    else if (title.length < 30 || title.length > 60) findings.push({ severity: "low", code: "title_length", message: "Title is " + title.length + " characters; review the recommended 30–60 character range." });
    if (!description) findings.push({ severity: "medium", code: "missing_description", message: "Page has no detectable meta description." });
    else if (description.length < 70 || description.length > 160) findings.push({ severity: "low", code: "description_length", message: "Meta description is " + description.length + " characters; review the recommended 70–160 character range." });
    if (!canonical) findings.push({ severity: "medium", code: "missing_canonical", message: "No canonical link was detected." });
    if (/noindex/i.test(robots) || /noindex/i.test(response.headers.get("x-robots-tag") || "")) findings.push({ severity: "high", code: "noindex", message: "A noindex directive was detected; verify that this is intentional." });
    if (h1Count === 0) findings.push({ severity: "medium", code: "missing_h1", message: "No H1 heading was detected." });
    if (h1Count > 1) findings.push({ severity: "low", code: "multiple_h1", message: "More than one H1 heading was detected; review heading hierarchy." });
    if (!hasStructuredData) findings.push({ severity: "low", code: "no_structured_data", message: "No JSON-LD structured data block was detected." });
    if (imagesMissingAlt > 0) findings.push({ severity: "low", code: "missing_image_alt", message: imagesMissingAlt + " image(s) have no explicit alt attribute." });
    return { url: url.toString(), status: response.status, title, titleLength: title.length, description, descriptionLength: description.length, canonical, robots, h1Count, imageCount: images.length, imagesMissingAlt, internalLinks, hasStructuredData, findings };
  } catch (error) {
    return { url: url.toString(), status: 0, error: error instanceof Error ? error.message.slice(0, 180) : "Page request failed", findings: [{ severity: "high" as const, code: "fetch_failed", message: "The page could not be fetched for a read-only audit." }] };
  }
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const sql = getSql();
    const [agents, runs, events] = await Promise.all([
      sql`select agent_key, display_name, responsibility, enabled, approval_required from internal_agent_definitions order by case when agent_key='ceo_orchestrator' then 0 when agent_key='master_seo' then 1 else 2 end, display_name`,
      sql`select id, agent_key, status, trigger_source, output, error_message, approval_required, started_at, finished_at, created_at from internal_agent_runs where workspace_id=${auth.session.workspaceId} order by created_at desc limit 40`,
      sql`select id, agent_key, event_type, message, created_at from internal_agent_events where workspace_id=${auth.session.workspaceId} order by created_at desc, id desc limit 30`
    ]);
    return NextResponse.json({ ok: true, agents, runs, events }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "Internal agent storage is not ready. Apply migration 009 before opening this dashboard." }, { status: 503, headers: noStore });
  }
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403, headers: noStore });
  let body: { agentKey?: string; action?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400, headers: noStore }); }
  const requestedAgentKey = body.agentKey;\n  if (body.action === "run" && requestedAgentKey && isRunnableInternalAgent(requestedAgentKey)) {
    const sql = getSql();
    let runId = "";
    try {
      const inserted = await sql`insert into internal_agent_runs (workspace_id, agent_key, status, trigger_source, approval_required, input, started_at)
        values (${auth.session.workspaceId}, ${requestedAgentKey}, 'running', 'owner_manual', true, '{}'::jsonb, now()) returning id`;
      runId = String(inserted[0].id);
      await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message)
        values (${auth.session.workspaceId}, ${runId}::uuid, ${requestedAgentKey}, 'started', 'Internal agent execution started.')`;
      const report = await executeInternalAgent(requestedAgentKey);
      await sql`update internal_agent_runs set status='completed', output=${JSON.stringify(report)}::jsonb, finished_at=now(), updated_at=now()
        where id=${runId}::uuid and workspace_id=${auth.session.workspaceId}`;
      await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message, details)
        values (${auth.session.workspaceId}, ${runId}::uuid, ${requestedAgentKey}, 'completed', 'Internal agent completed its owner-only operational run.', ${JSON.stringify({ mode: (report as { mode?: string }).mode || "internal_run" })}::jsonb)`;
      return NextResponse.json({ ok: true, runId, agentKey: requestedAgentKey, report }, { headers: noStore });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 400) : "Internal agent execution failed.";
      if (runId) {
        try {
          await sql`update internal_agent_runs set status='failed', error_message=${message}, finished_at=now(), updated_at=now()
            where id=${runId}::uuid and workspace_id=${auth.session.workspaceId}`;
          await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message)
            values (${auth.session.workspaceId}, ${runId}::uuid, ${requestedAgentKey}, 'failed', ${message})`;
        } catch { /* Preserve the original execution failure. */ }
      }
      return NextResponse.json({ error: message, runId: runId || null }, { status: 502, headers: noStore });
    }
  }

  if (body.agentKey !== "master_seo" || body.action !== "run_read_only_audit") {
    return NextResponse.json({ error: "Only the read-only Master SEO audit is enabled in this phase." }, { status: 400, headers: noStore });
  }
  const canonicalValue = process.env.LEADHUT_CANONICAL_URL;
  if (!canonicalValue) return NextResponse.json({ error: "Set LEADHUT_CANONICAL_URL in Vercel before running the SEO audit." }, { status: 503, headers: noStore });
  let base: URL;
  try { base = new URL(canonicalValue); } catch { return NextResponse.json({ error: "LEADHUT_CANONICAL_URL is invalid." }, { status: 503, headers: noStore }); }
  if (base.protocol !== "https:" || base.username || base.password) return NextResponse.json({ error: "SEO audit requires an HTTPS canonical URL." }, { status: 503, headers: noStore });
  base.pathname = "/";
  base.search = "";
  base.hash = "";
  const sql = getSql();
  let runId = "";
  try {
    const rows = await sql`insert into internal_agent_runs (workspace_id, agent_key, status, trigger_source, approval_required, input, started_at) values (${auth.session.workspaceId}, 'master_seo', 'running', 'owner_manual', false, ${JSON.stringify({ canonicalUrl: base.origin, maxPages: MAX_PAGES })}::jsonb, now()) returning id`;
    runId = String(rows[0].id);
    await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message) values (${auth.session.workspaceId}, ${runId}::uuid, 'master_seo', 'started', 'Read-only technical SEO audit started.')`;
    const robotsUrl = new URL("/robots.txt", base);
    const sitemapUrl = new URL("/sitemap.xml", base);
    const [robotsResponse, sitemapResponse] = await Promise.all([
      fetch(robotsUrl, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "LeadHutSEOAudit/1.0" } }).catch(() => null),
      fetch(sitemapUrl, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "LeadHutSEOAudit/1.0" } }).catch(() => null)
    ]);
    const robotsText = robotsResponse?.ok ? (await robotsResponse.text()).slice(0, 50000) : "";
    const sitemapText = sitemapResponse?.ok ? (await sitemapResponse.text()).slice(0, 500000) : "";
    const sitemapUrls = Array.from(sitemapText.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi))
      .map(match => absoluteSameHost(match[1].trim(), base))
      .filter((value): value is URL => Boolean(value))
      .slice(0, MAX_PAGES);
    const pagesToCheck = sitemapUrls.length ? sitemapUrls : [base];
    const pageResults = [];
    for (let index = 0; index < pagesToCheck.length; index += 3) {
      const batch = await Promise.all(pagesToCheck.slice(index, index + 3).map(getPage));
      pageResults.push(...batch);
    }
    const findings = pageResults.flatMap(page => page.findings?.map((finding: { severity: string; code: string; message: string }) => ({ ...finding, url: page.url })) ?? []);
    if (!robotsResponse?.ok) findings.push({ severity: "medium", code: "robots_unavailable", message: "robots.txt was not available at the expected path.", url: robotsUrl.toString() });
    if (!sitemapResponse?.ok) findings.push({ severity: "high", code: "sitemap_unavailable", message: "sitemap.xml was not available at the expected path.", url: sitemapUrl.toString() });
    if (/disallow:\s*\//i.test(robotsText)) findings.push({ severity: "high", code: "robots_disallow_all", message: "robots.txt appears to disallow the entire site; verify that this is intentional.", url: robotsUrl.toString() });
    const output = {
      canonicalUrl: base.origin,
      auditedAt: new Date().toISOString(),
      robots: { status: robotsResponse?.status || 0, available: Boolean(robotsResponse?.ok), sitemapDirectivePresent: /sitemap:/i.test(robotsText) },
      sitemap: { status: sitemapResponse?.status || 0, available: Boolean(sitemapResponse?.ok), discoveredSameHostUrls: sitemapUrls.length, checkedUrls: pagesToCheck.length },
      summary: { pagesChecked: pageResults.length, high: findings.filter(item => item.severity === "high").length, medium: findings.filter(item => item.severity === "medium").length, low: findings.filter(item => item.severity === "low").length },
      searchConsole: { connected: false, note: "Search Console credentials are not connected to this internal agent yet." },
      pages: pageResults,
      findings
    };
    await sql`update internal_agent_runs set status='completed', output=${JSON.stringify(output)}::jsonb, finished_at=now(), updated_at=now() where id=${runId}::uuid and workspace_id=${auth.session.workspaceId}`;
    await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message, details) values (${auth.session.workspaceId}, ${runId}::uuid, 'master_seo', 'completed', ${"Read-only audit completed for " + pageResults.length + " page(s). No website content or settings were changed."}, ${JSON.stringify(output.summary)}::jsonb)`;
    return NextResponse.json({ ok: true, runId, report: output }, { headers: noStore });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 400) : "SEO audit failed.";
    if (runId) {
      try {
        await sql`update internal_agent_runs set status='failed', error_message=${message}, finished_at=now(), updated_at=now() where id=${runId}::uuid and workspace_id=${auth.session.workspaceId}`;
        await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message) values (${auth.session.workspaceId}, ${runId}::uuid, 'master_seo', 'failed', ${message})`;
      } catch { /* Preserve the original failure. */ }
    }
    return NextResponse.json({ error: message }, { status: 502, headers: noStore });
  }
}
