import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";
import { reserveFreeUsage, releaseFreeUsage } from "@/lib/free-usage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const channels = ["Email", "LinkedIn", "WhatsApp", "Instagram"] as const;
type Channel = typeof channels[number];
type DraftStatus = "Needs review" | "Approved";

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function serialize(row: Record<string, unknown>) {
  return {
    id: row.id,
    prospectId: row.prospect_id || "",
    company: row.company || "",
    channel: row.channel === "linkedin" ? "LinkedIn" : row.channel === "whatsapp" ? "WhatsApp" : row.channel === "instagram" ? "Instagram" : "Email",
    subject: row.subject || "",
    message: row.body || "",
    status: row.status === "sent" ? "Sent" : row.status === "approved" ? "Approved" : "Needs review",
    createdAt: row.created_at,
    sentAt: row.sent_at || null,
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
function validId(value: unknown) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}
function parseDraft(body: Record<string, unknown>) {
  const channel = channels.includes(body.channel as Channel) ? body.channel as Channel : null;
  const status: DraftStatus = body.status === "Approved" ? "Approved" : "Needs review";
  const message = clean(body.message, 12000);
  const id = validId(body.id);
  if (!channel || !message || !id) return null;
  return {
    id,
    prospectId: validId(body.prospectId),
    company: clean(body.company, 100),
    channel: channel === "LinkedIn" ? "linkedin" : channel === "WhatsApp" ? "whatsapp" : channel === "Instagram" ? "instagram" : "email",
    subject: clean(body.subject, 500),
    message,
    status: status === "Approved" ? "approved" : "draft",
  };
}
export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const sql = getSql();
    const rows = await sql`select id, prospect_id, company, channel, subject, body, status, created_at, sent_at from outreach_drafts where workspace_id = ${auth.workspaceId} order by created_at desc limit 10`;
    return NextResponse.json({ ok: true, drafts: rows.map((row) => serialize(row as Record<string, unknown>)) });
  } catch {
    return NextResponse.json({ error: "Could not load outreach drafts." }, { status: 503 });
  }
}
export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as Record<string, unknown>;
    const draft = parseDraft(body);
    if (!draft) return NextResponse.json({ error: "A valid draft ID, channel and message are required." }, { status: 400 });
    const sql = getSql();
    const existing = await sql`select id from outreach_drafts where id = ${draft.id}::uuid and workspace_id = ${auth.workspaceId} limit 1`;
    const isNew = existing.length === 0;
    if (isNew) {
      const allowed = await reserveFreeUsage(sql, auth.workspaceId, "drafts", 10);
      if (!allowed) return NextResponse.json({ error: "You’ve used all 10 free message drafts for this month. Your allowance renews next month." }, { status: 429 });
    }
    try {
      const rows = await sql`insert into outreach_drafts (id, workspace_id, prospect_id, company, channel, subject, body, status) values (${draft.id}::uuid, ${auth.workspaceId}, case when ${draft.prospectId}::uuid is not null and exists (select 1 from prospects where id = ${draft.prospectId}::uuid and workspace_id = ${auth.workspaceId}) then ${draft.prospectId}::uuid else null end, ${draft.company}, ${draft.channel}, ${draft.subject}, ${draft.message}, ${draft.status}) on conflict (id) do update set prospect_id = excluded.prospect_id, company = excluded.company, channel = excluded.channel, subject = excluded.subject, body = excluded.body, status = excluded.status, updated_at = now() where outreach_drafts.workspace_id = excluded.workspace_id and outreach_drafts.status not in ('sent', 'sending') returning id, prospect_id, company, channel, subject, body, status, created_at, sent_at`;
      if (!rows.length) {
        if (isNew) await releaseFreeUsage(sql, auth.workspaceId, "drafts");
        return NextResponse.json({ error: "Draft ID is already used by another workspace." }, { status: 409 });
      }
      return NextResponse.json({ ok: true, draft: serialize(rows[0] as Record<string, unknown>) }, { status: 201 });
    } catch (error) {
      if (isNew) await releaseFreeUsage(sql, auth.workspaceId, "drafts");
      throw error;
    }
  } catch {
    return NextResponse.json({ error: "Could not save outreach draft." }, { status: 503 });
  }
}
export async function PATCH(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as Record<string, unknown>;
    const draft = parseDraft(body);
    if (!draft) return NextResponse.json({ error: "A valid draft ID, channel and message are required." }, { status: 400 });
    const sql = getSql();
    const rows = await sql`update outreach_drafts set prospect_id = case when ${draft.prospectId}::uuid is not null and exists (select 1 from prospects where id = ${draft.prospectId}::uuid and workspace_id = ${auth.workspaceId}) then ${draft.prospectId}::uuid else null end, company = ${draft.company}, channel = ${draft.channel}, subject = ${draft.subject}, body = ${draft.message}, status = ${draft.status}, updated_at = now() where id = ${draft.id}::uuid and workspace_id = ${auth.workspaceId} and status not in ('sent', 'sending') returning id, prospect_id, company, channel, subject, body, status, created_at, sent_at`;
    if (!rows.length) return NextResponse.json({ error: "Draft not found, already sent, or currently sending." }, { status: 409 });
    return NextResponse.json({ ok: true, draft: serialize(rows[0] as Record<string, unknown>) });
  } catch {
    return NextResponse.json({ error: "Could not update outreach draft." }, { status: 503 });
  }
}
export async function DELETE(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as { id?: unknown };
    const id = validId(body.id);
    if (!id) return NextResponse.json({ error: "A valid draft ID is required." }, { status: 400 });
    const sql = getSql();
    const rows = await sql`delete from outreach_drafts where id = ${id}::uuid and workspace_id = ${auth.workspaceId} and status not in ('sent', 'sending') returning id`;
    if (!rows.length) return NextResponse.json({ error: "Draft not found, already sent, or currently sending." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Could not delete outreach draft." }, { status: 503 });
  }
}
