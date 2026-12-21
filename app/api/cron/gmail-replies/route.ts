import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { syncWorkspaceGmailReplies } from "@/lib/gmail-reply-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store, max-age=0" };

function isAuthorized(request: Request) {
  const expected = process.env.LEADHUT_CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\\s+/i, "");
  return Boolean(expected && supplied && supplied.length === expected.length && supplied === expected);
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401, headers: noStore });
  }
  const ownerEmail = process.env.LEADHUT_ADMIN_EMAIL?.trim().toLowerCase();
  if (!ownerEmail || !process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Owner identity or database is not configured." }, { status: 503, headers: noStore });
  }
  try {
    const sql = getSql();
    const owners = await sql`select workspace_id from workspace_users where lower(email)=${ownerEmail} limit 1`;
    const workspaceId = owners[0]?.workspace_id;
    if (!workspaceId) {
      return NextResponse.json({ ok: true, status: "skipped", reason: "owner_workspace_not_created" }, { headers: noStore });
    }
    const connections = await sql`select 1 from workspace_gmail_connections where workspace_id=${workspaceId} limit 1`;
    if (!connections.length) {
      return NextResponse.json({ ok: true, status: "skipped", reason: "gmail_not_connected" }, { headers: noStore });
    }
    const result = await syncWorkspaceGmailReplies(String(workspaceId));
    return NextResponse.json({ ok: true, status: "completed", ...result }, { headers: noStore });
  } catch (error) {
    return NextResponse.json(
      { ok: false, status: "failed", error: error instanceof Error ? error.message.slice(0, 300) : "Scheduled Gmail reply sync failed." },
      { status: 502, headers: noStore },
    );
  }
}
