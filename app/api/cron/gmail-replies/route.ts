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
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503, headers: noStore });
  }
  try {
    const sql = getSql();
    // Round-robin by last token refresh so every connected workspace gets a turn.
    const connections = await sql`select workspace_id from workspace_gmail_connections order by updated_at asc limit 3`;
    if (!connections.length) {
      return NextResponse.json({ ok: true, status: "skipped", reason: "no_gmail_workspaces_connected" }, { headers: noStore });
    }
    const outcomes = await Promise.all(connections.map(async row => {
      const workspaceId = String(row.workspace_id);
      try {
        const result = await syncWorkspaceGmailReplies(workspaceId, { maxThreads: 5, requestTimeoutMs: 7000 });
        if (result.skipped) {
          await sql`update workspace_gmail_connections set updated_at=now() where workspace_id=${workspaceId}`;
        }
        return { status: result.skipped ? "skipped" : "completed", ...result };
      } catch (error) {
        // Rotate past a revoked or misconfigured mailbox so it cannot block other tenants.
        try { await sql`update workspace_gmail_connections set updated_at=now() where workspace_id=${workspaceId}`; } catch {}
        return { status: "failed", error: error instanceof Error ? error.message.slice(0, 200) : "Reply sync failed." };
      }
    }));
    const completed = outcomes.filter(item => item.status === "completed").length;
    const failed = outcomes.filter(item => item.status === "failed").length;
    const skipped = outcomes.filter(item => item.status === "skipped").length;
    return NextResponse.json({ ok: failed === 0, status: "completed", workspacesChecked: outcomes.length, completed, failed, skipped, outcomes }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "Could not run scheduled Gmail reply sync." }, { status: 503, headers: noStore });
  }
}
