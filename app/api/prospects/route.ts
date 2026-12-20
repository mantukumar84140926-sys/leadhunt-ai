import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";
import { reserveFreeUsage, releaseFreeUsage } from "@/lib/free-usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const statuses = ["New", "Qualified", "Contacted", "In conversation"] as const;
type Status = typeof statuses[number];
function clean(value: unknown, max: number) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function normalizedCompany(value: string) { return value.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim(); }
function normalizedEmail(value: string) { return value.trim().toLowerCase(); }
function qualityScores(record: { contact: string; website: string; email: string; notes: string; sourceUrl: string; verification: string }) {
  const completeness = (record.website ? 25 : 0) + (record.email ? 25 : 0) + (record.contact ? 20 : 0) + (record.notes ? 30 : 0);
  const lead = (record.website ? 20 : 0) + (record.email ? 15 : 0) + (record.contact ? 10 : 0) + (record.notes ? 10 : 0) + (record.sourceUrl ? 25 : 0) + (record.verification === "verified" ? 20 : 0);
  return { completeness, lead, band: lead >= 75 ? "hot" : lead >= 45 ? "warm" : "cold" };
}
function normalizedWebsite(value: string) {
  try { return value.trim() ? new URL(value).hostname.toLowerCase().replace(/^www\./, "") : ""; }
  catch { return ""; }
}
async function findDuplicate(sql: ReturnType<typeof getSql>, workspaceId: string, record: { id?: string; company: string; email: string; website: string }) {
  const rows = await sql`select id, company, email, website from prospects where workspace_id = ${workspaceId}`;
  return rows.find((row) => {
    if (record.id && row.id === record.id) return false;
    const existingCompany = normalizedCompany(String(row.company || ""));
    const currentCompany = normalizedCompany(record.company);
    const companyMatch = !!currentCompany && existingCompany === currentCompany;
    const emailMatch = !!record.email && normalizedEmail(String(row.email || "")) === normalizedEmail(record.email);
    const website = normalizedWebsite(String(row.website || ""));
    const websiteMatch = !!record.website && !!website && website === normalizedWebsite(record.website);
    return companyMatch || emailMatch || websiteMatch;
  });
}
function serialize(row: Record<string, unknown>) { return { id: row.id, company: row.company, contact: row.contact, website: row.website, email: row.email, phone: row.phone || "", notes: row.notes, sourceUrl: row.source_url, emailSourceUrl: row.email_source_url || "", contactSourceUrl: row.contact_source_url || "", enrichmentStatus: row.enrichment_status || "pending", enrichmentEvidence: row.enrichment_evidence || {}, enrichedAt: row.enriched_at || null, verification: row.verification === "verified" ? "Verified" : "Unverified", leadScore: Number(row.lead_score || 0), completenessScore: Number(row.completeness_score || 0), scoreBand: String(row.score_band || "cold"), status: row.status === "qualified" ? "Qualified" : row.status === "contacted" ? "Contacted" : row.status === "in_conversation" ? "In conversation" : "New", createdAt: row.created_at }; }
async function authorize(request: Request) {
  if (!isSameOrigin(request)) return { response: NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 }) };
  if (!process.env.DATABASE_URL) return { response: NextResponse.json({ error: "Cloud storage is not configured." }, { status: 503 }) };
  try { const workspaceId = await getWorkspaceId(request); if (!workspaceId) return { response: NextResponse.json({ error: "Workspace session is invalid or expired." }, { status: 401 }) }; return { workspaceId }; }
  catch { return { response: NextResponse.json({ error: "Workspace authorization failed." }, { status: 503 }) }; }
}
export async function GET(request: Request) {
  const auth = await authorize(request); if ("response" in auth) return auth.response;
  try { const sql = getSql(); const rows = await sql`select id, company, contact, website, email, phone, notes, source_url, email_source_url, contact_source_url, enrichment_status, enrichment_evidence, enriched_at, verification, status, lead_score, completeness_score, score_band, created_at from prospects where workspace_id = ${auth.workspaceId} order by created_at desc limit 500`; return NextResponse.json({ ok: true, prospects: rows.map(row => serialize(row as Record<string, unknown>)) }); }
  catch { return NextResponse.json({ error: "Could not load prospects." }, { status: 503 }); }
}
export async function POST(request: Request) {
  const auth = await authorize(request); if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as Record<string, unknown>; const company = clean(body.company,100);
    const requestedId = typeof body.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id) ? body.id : null;
    if (!company) return NextResponse.json({ error: "Company name is required." }, { status: 400 });
    const status = statuses.includes(body.status as Status) ? body.status as Status : "New";
    const statusDb = status === "Qualified" ? "qualified" : status === "Contacted" ? "contacted" : status === "In conversation" ? "in_conversation" : "new";
    const verification = body.verification === "Verified" && clean(body.sourceUrl,500) ? "verified" : "unverified";
    const sql = getSql();
    const record = { contact: clean(body.contact,100), website: clean(body.website,300), email: clean(body.email,254), notes: clean(body.notes,500), sourceUrl: clean(body.sourceUrl,500), verification };
    const scores = qualityScores({ ...record, verification });
    const duplicate = await findDuplicate(sql, auth.workspaceId, { company, email: record.email, website: record.website });
    if (duplicate) return NextResponse.json({ error: "Possible duplicate: " + String(duplicate.company) + " already exists in this workspace.", duplicateId: duplicate.id }, { status: 409 });
    const allowed = await reserveFreeUsage(sql, auth.workspaceId, "prospects", 20);
    if (!allowed) return NextResponse.json({ error: "You’ve used all 20 free prospects for this month. Your allowance renews next month." }, { status: 429 });
    try {
      const rows = await sql`insert into prospects (id, workspace_id, company, contact, website, email, notes, source_url, verification, status, lead_score, completeness_score, score_band) values (coalesce(${requestedId}::uuid, gen_random_uuid()), ${auth.workspaceId}, ${company}, ${record.contact}, ${record.website}, ${record.email}, ${record.notes}, ${record.sourceUrl}, ${verification}, ${statusDb}, ${scores.lead}, ${scores.completeness}, ${scores.band}) returning id, company, contact, website, email, phone, notes, source_url, email_source_url, contact_source_url, enrichment_status, enrichment_evidence, enriched_at, verification, status, lead_score, completeness_score, score_band, created_at`;
      return NextResponse.json({ ok: true, prospect: serialize(rows[0] as Record<string, unknown>) }, { status: 201 });
    } catch (error) {
      await releaseFreeUsage(sql, auth.workspaceId, "prospects");
      throw error;
    }
  } catch { return NextResponse.json({ error: "Could not save prospect." }, { status: 503 }); }
}
export async function PATCH(request: Request) {
  const auth = await authorize(request); if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as Record<string, unknown>; const id = clean(body.id,80); const company = clean(body.company,100);
    if (!id || !company) return NextResponse.json({ error: "Prospect ID and company are required." }, { status: 400 });
    const status = statuses.includes(body.status as Status) ? body.status as Status : "New";
    const statusDb = status === "Qualified" ? "qualified" : status === "Contacted" ? "contacted" : status === "In conversation" ? "in_conversation" : "new";
    const verification = body.verification === "Verified" && clean(body.sourceUrl,500) ? "verified" : "unverified";
    const sql = getSql();
    const record = { contact: clean(body.contact,100), website: clean(body.website,300), email: clean(body.email,254), notes: clean(body.notes,500), sourceUrl: clean(body.sourceUrl,500), verification };
    const scores = qualityScores({ ...record, verification });
    const duplicate = await findDuplicate(sql, auth.workspaceId, { id, company, email: record.email, website: record.website });
    if (duplicate) return NextResponse.json({ error: "Possible duplicate: " + String(duplicate.company) + " already exists in this workspace.", duplicateId: duplicate.id }, { status: 409 });
    const rows = await sql`update prospects set company=${company}, contact=${record.contact}, website=${record.website}, email=${record.email}, notes=${record.notes}, source_url=${record.sourceUrl}, verification=${verification}, status=${statusDb}, lead_score=${scores.lead}, completeness_score=${scores.completeness}, score_band=${scores.band}, updated_at=now() where id=${id} and workspace_id=${auth.workspaceId} returning id, company, contact, website, email, phone, notes, source_url, email_source_url, contact_source_url, enrichment_status, enrichment_evidence, enriched_at, verification, status, lead_score, completeness_score, score_band, created_at`;
    if (!rows.length) return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    return NextResponse.json({ ok: true, prospect: serialize(rows[0] as Record<string, unknown>) });
  } catch { return NextResponse.json({ error: "Could not update prospect." }, { status: 503 }); }
}
export async function DELETE(request: Request) {
  const auth = await authorize(request); if ("response" in auth) return auth.response;
  try { const body = await request.json() as { id?: unknown }; const id = clean(body.id,80); if (!id) return NextResponse.json({ error: "Prospect ID is required." }, { status: 400 }); const sql = getSql(); const rows = await sql`delete from prospects where id=${id} and workspace_id=${auth.workspaceId} returning id`; if (!rows.length) return NextResponse.json({ error: "Prospect not found." }, { status: 404 }); return NextResponse.json({ ok: true }); }
  catch { return NextResponse.json({ error: "Could not delete prospect." }, { status: 503 }); }
}
