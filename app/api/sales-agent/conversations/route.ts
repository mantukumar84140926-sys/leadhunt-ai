import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

function serialize(row: Record<string, unknown>) {
  return {
    id: row.id,
    channel: row.channel,
    customerName: row.customer_name,
    customerMessage: row.customer_message,
    replyDraft: row.reply_draft,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    followUpAt: row.follow_up_at,
  };
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const sql = getSql();
    const rows = await sql`select id, channel, customer_name, customer_message, reply_draft, status, created_at, updated_at, follow_up_at
      from workspace_sales_conversations where workspace_id = ${auth.workspaceId}
      order by created_at desc limit 25`;
    return NextResponse.json({ ok: true, conversations: rows.map(row => serialize(row as Record<string, unknown>)) });
  } catch {
    return NextResponse.json({ error: "Could not load conversation history." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as Record<string, unknown>;
    const customerMessage = typeof body.customerMessage === "string" ? body.customerMessage.trim().slice(0, 5000) : "";
    const replyDraft = typeof body.replyDraft === "string" ? body.replyDraft.trim().slice(0, 5000) : "";
    const customerName = typeof body.customerName === "string" ? body.customerName.trim().slice(0, 120) : "";
    const channel = ["Email", "Website chat", "WhatsApp", "LinkedIn", "Instagram"].includes(String(body.channel)) ? String(body.channel) : "Email";
    if (!customerMessage || !replyDraft) return NextResponse.json({ error: "Customer message and reply draft are required." }, { status: 400 });
    const sql = getSql();
    const rows = await sql`insert into workspace_sales_conversations (workspace_id, channel, customer_name, customer_message, reply_draft)
      values (${auth.workspaceId}, ${channel}, ${customerName}, ${customerMessage}, ${replyDraft})
      returning id, channel, customer_name, customer_message, reply_draft, status, created_at, updated_at, follow_up_at`;
    return NextResponse.json({ ok: true, conversation: serialize(rows[0] as Record<string, unknown>) }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Could not save conversation." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json() as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    const status = typeof body.status === "string" && ["Needs review", "Approved", "Sent", "Closed"].includes(body.status) ? body.status : null;
    const hasFollowUp = Object.prototype.hasOwnProperty.call(body, "followUpAt");
    const followUpAt = typeof body.followUpAt === "string" && body.followUpAt.trim()
      ? new Date(body.followUpAt)
      : null;
    if (!id || (!status && !hasFollowUp)) return NextResponse.json({ error: "Conversation ID and an update are required." }, { status: 400 });
    if (hasFollowUp && body.followUpAt && (!followUpAt || Number.isNaN(followUpAt.getTime()))) {
      return NextResponse.json({ error: "Enter a valid follow-up date and time." }, { status: 400 });
    }
    const sql = getSql();
    const rows = await sql`update workspace_sales_conversations
      set status = coalesce(${status}, status),
          follow_up_at = case when ${hasFollowUp} then ${followUpAt?.toISOString() ?? null}::timestamptz else follow_up_at end,
          updated_at = now()
      where id = ${id}::uuid and workspace_id = ${auth.workspaceId}
      returning id, channel, customer_name, customer_message, reply_draft, status, created_at, updated_at, follow_up_at`;
    if (!rows.length) return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    return NextResponse.json({ ok: true, conversation: serialize(rows[0] as Record<string, unknown>) });
  } catch {
    return NextResponse.json({ error: "Could not update conversation." }, { status: 503 });
  }
}
