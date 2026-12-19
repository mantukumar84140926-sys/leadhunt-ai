import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const statuses = ["New", "Qualified", "Contacted", "In conversation"] as const;
type Status = typeof statuses[number];
function clean(value: unknown, max: number) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function normalizedCompany(value: string) { return value.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim(); }
function normalizedEmail(value: string) { return value.trim().toLowerCase(); }
function normalizedWebsite(value: string) {
  const raw = value.trim();
  if (!raw) return "";
  try {
    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : "https://" + raw;
    return new URL(withProtocol).hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  } catch { return ""; }
}
async function findDuplicate(sql: ReturnType<typeof getSql>, workspaceId: string, record: { id?: string; company: string; email: string; website: string }) {
  const rows = await sql`select id, company, email, website from prospects where workspace_id = ${workspaceId}`;
  return rows.find((row) => {
    if (record.id && row.id === record.id) return false;
    const companyMatch = !!normalizedCompany(record.company) && normalizedCompany(String(row.company || "")) === normalizedCompany(record.company);
    const emailMatch = !!record.email && normalizedEmail(String(row.email || "")) === normalizedEmail(record.email);
    const website = normalizedWebsite(String(row.website || ""));
    const websiteMatch = !!record.website && !!website && website === normalizedWebsite(record.website);
    return companyMatch || emailMatch || websiteMatch;
  });
}
function serialize(row: Record<string, unknown>) {
  return {
    id: row.id, company: row.company, contact: row.contact, website: row.website,
    email: row.email, notes: row.notes, sourceUrl: row.source_url,
    verification: row.verification === "verified" ? "Verified" : "Unverified",
    status: row.status === "qualified" ? "Qualified" : row.status === "contacted" ? "Contacted" : row.status === "in_conversation" ? "In conversation" : "New",
    createdAt: row.created_at,
  };
}
async function authorize(request: Request) {
  if (!isSameOrigin(request)) return { response: NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 }) };
  if (!process.env.DATABASE_URL) return { response: NextResponse.json({ error: "Cloud storage is not configured." }, { status: 503 }) };
  try {
    const workspaceId = await getWorkspaceId(request);
    if (!workspaceId) return { response: NextResponse.json({ error: "Workspace session is invalid or expired." }, { status: 401 }) };
    return { workspaceId };
  } catch {
    return { response: NextResponse.json({ error: "Workspace authorization failed." }, { status: 503 }) };
  }
}
export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const sql = getSql();
    const rows = await sql`select id, company, contact, website, email, notes, source_url, verification, status, created_at from prospects where workspace_id = ${auth.workspaceId} order by created_at desc limit 500`;
    return NextResponse.json({ ok: true, prospects: rows.map(row => serialize(row as Record<string, unknown>)) });
  } catch {
    return NextResponse.json({ error: "Could not load prospects." }, { status: 503 });
  }
}
export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as Record<string, unknown>;
    const company = clean(body.company, 100);
    const email = clean(body.email, 254);
    const website = clean(body.website, 300);
    const requestedId = typeof body.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id) ? body.id : null;
    if (!company) return NextResponse.json({ error: "Company name is required." }, { status: 400 });
    const status = statuses.includes(body.status as Status) ? body.status as Status : "New";
    const statusDb = status === "Qualified" ? "qualified" : status === "Contacted" ? "contacted" : status === "In conversation" ? "in_conversation" : "new";
    const verification = body.verification === "Verified" && clean(body.sourceUrl, 500) ? "verified" : "unverified";
    const sql = getSql();
    // Lock, duplicate check and insert happen in one database statement. Competing
    // writes for this workspace wait for the lock before checking existing records.
    const rows = await sql`with workspace_lock as materialized (
      select pg_advisory_xact_lock(hashtextextended(${auth.workspaceId}::text, 0))
    ), duplicate as materialized (
      select p.id, p.company from prospects p cross join workspace_lock
      where p.workspace_id = ${auth.workspaceId} and (
        (nullif(trim(${company}), '') is not null and lower(trim(regexp_replace(regexp_replace(p.company, '&', 'and', 'g'), '[^a-zA-Z0-9]+', ' ', 'g'))) = lower(trim(regexp_replace(regexp_replace(${company}, '&', 'and', 'g'), '[^a-zA-Z0-9]+', ' ', 'g'))))
        or (nullif(trim(${email}), '') is not null and lower(trim(coalesce(p.email, ''))) = lower(trim(${email})))
        or (nullif(trim(${website}), '') is not null and nullif(regexp_replace(regexp_replace(regexp_replace(lower(trim(coalesce(p.website, ''))), '^https?://', ''), '^www\\.', ''), '[/?:#].*$', ''), '') = nullif(regexp_replace(regexp_replace(regexp_replace(lower(trim(${website})), '^https?://', ''), '^www\\.', ''), '[/?:#].*$', ''), ''))
      ) limit 1
    ), inserted as (
      insert into prospects (id, workspace_id, company, contact, website, email, notes, source_url, verification, status)
      select coalesce(${requestedId}::uuid, gen_random_uuid()), ${auth.workspaceId}, ${company}, ${clean(body.contact, 100)}, ${website}, ${email}, ${clean(body.notes, 500)}, ${clean(body.sourceUrl, 500)}, ${verification}, ${statusDb}
      where not exists (select 1 from duplicate)
      returning id, company, contact, website, email, notes, source_url, verification, status, created_at
    ) select * from inserted`;
    if (!rows.length) {
      const duplicate = await findDuplicate(sql, auth.workspaceId, { company, email, website });
      if (duplicate) return NextResponse.json({ error: "Possible duplicate: " + String(duplicate.company) + " already exists in this workspace.", duplicateId: duplicate.id }, { status: 409 });
      return NextResponse.json({ error: "Could not save prospect. Please retry." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, prospect: serialize(rows[0] as Record<string, unknown>) }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Could not save prospect." }, { status: 503 });
  }
}
export async function PATCH(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as Record<string, unknown>;
    const id = clean(body.id, 80);
    const company = clean(body.company, 100);
    const email = clean(body.email, 254);
    const website = clean(body.website, 300);
    if (!id || !company) return NextResponse.json({ error: "Prospect ID and company are required." }, { status: 400 });
    const status = statuses.includes(body.status as Status) ? body.status as Status : "New";
    const statusDb = status === "Qualified" ? "qualified" : status === "Contacted" ? "contacted" : status === "In conversation" ? "in_conversation" : "new";
    const verification = body.verification === "Verified" && clean(body.sourceUrl, 500) ? "verified" : "unverified";
    const sql = getSql();
    const rows = await sql`with workspace_lock as materialized (
      select pg_advisory_xact_lock(hashtextextended(${auth.workspaceId}::text, 0))
    ), duplicate as materialized (
      select p.id, p.company from prospects p cross join workspace_lock
      where p.workspace_id = ${auth.workspaceId} and p.id <> ${id}::uuid and (
        (nullif(trim(${company}), '') is not null and lower(trim(regexp_replace(regexp_replace(p.company, '&', 'and', 'g'), '[^a-zA-Z0-9]+', ' ', 'g'))) = lower(trim(regexp_replace(regexp_replace(${company}, '&', 'and', 'g'), '[^a-zA-Z0-9]+', ' ', 'g'))))
        or (nullif(trim(${email}), '') is not null and lower(trim(coalesce(p.email, ''))) = lower(trim(${email})))
        or (nullif(trim(${website}), '') is not null and nullif(regexp_replace(regexp_replace(regexp_replace(lower(trim(coalesce(p.website, ''))), '^https?://', ''), '^www\\.', ''), '[/?:#].*$', ''), '') = nullif(regexp_replace(regexp_replace(regexp_replace(lower(trim(${website})), '^https?://', ''), '^www\\.', ''), '[/?:#].*$', ''), ''))
      ) limit 1
    ), updated as (
      update prospects set company = ${company}, contact = ${clean(body.contact, 100)}, website = ${website}, email = ${email}, notes = ${clean(body.notes, 500)}, source_url = ${clean(body.sourceUrl, 500)}, verification = ${verification}, status = ${statusDb}, updated_at = now()
      where id = ${id}::uuid and workspace_id = ${auth.workspaceId} and not exists (select 1 from duplicate)
      returning id, company, contact, website, email, notes, source_url, verification, status, created_at
    ) select * from updated`;
    if (!rows.length) {
      const duplicate = await findDuplicate(sql, auth.workspaceId, { id, company, email, website });
      if (duplicate) return NextResponse.json({ error: "Possible duplicate: " + String(duplicate.company) + " already exists in this workspace.", duplicateId: duplicate.id }, { status: 409 });
      const existing = await sql`select id from prospects where id = ${id}::uuid and workspace_id = ${auth.workspaceId} limit 1`;
      if (!existing.length) return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
      return NextResponse.json({ error: "Could not update prospect. Please retry." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, prospect: serialize(rows[0] as Record<string, unknown>) });
  } catch {
    return NextResponse.json({ error: "Could not update prospect." }, { status: 503 });
  }
}
export async function DELETE(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as { id?: unknown };
    const id = clean(body.id, 80);
    if (!id) return NextResponse.json({ error: "Prospect ID is required." }, { status: 400 });
    const sql = getSql();
    const rows = await sql`delete from prospects where id = ${id} and workspace_id = ${auth.workspaceId} returning id`;
    if (!rows.length) return NextResponse.json({ error: "Prospect not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Could not delete prospect." }, { status: 503 });
  }
}
