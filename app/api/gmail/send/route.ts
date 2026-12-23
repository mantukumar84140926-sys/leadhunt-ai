import { NextResponse } from "next/server";
import { createDecipheriv, createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { getSql } from "@/lib/db";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type GoogleTokens = { access_token: string; refresh_token: string; expires_in?: number; obtained_at?: number; scope?: string; token_type?: string };
function encryptionKey() {
  const raw = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error("Gmail token encryption is not configured.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("Gmail token encryption key must be a base64-encoded 32-byte key.");
  return key;
}
function decryptTokens(value: string, key: Buffer): GoogleTokens {
  const parsed = JSON.parse(value) as { version?: number; iv?: string; tag?: string; data?: string };
  if (parsed.version !== 1 || !parsed.iv || !parsed.tag || !parsed.data) throw new Error("Stored Gmail credentials have an unsupported format.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parsed.iv, "base64"));
  decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
  const clear = Buffer.concat([decipher.update(Buffer.from(parsed.data, "base64")), decipher.final()]).toString("utf8");
  const tokens = JSON.parse(clear) as GoogleTokens;
  if (!tokens.refresh_token) throw new Error("Gmail must be reconnected to grant offline access.");
  return tokens;
}
function encryptTokens(tokens: GoogleTokens, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
  return JSON.stringify({ version: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") });
}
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
function encodeSubject(value: string) {
  return "=?UTF-8?B?" + Buffer.from(value.replace(/[\\r\\n]+/g, " ").slice(0, 180), "utf8").toString("base64") + "?=";
}
function makeRawEmail(to: string, subject: string, body: string) {
  const safeBody = body.replace(/\\r?\\n/g, "\r\n");
  const mime = [
    "To: " + to,
    "Subject: " + encodeSubject(subject || "A possible business fit"),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(safeBody, "utf8").toString("base64"),
  ].join("\r\n");
  return Buffer.from(mime, "utf8").toString("base64url");
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  let draftId = "";
  let claimed = false;
  let gmailAccepted = false;
  let deliveryAttempted = false;
  let workflowId = "";
  let taskId = "";
  const sql = getSql();
  try {
    const body = await request.json() as { draftId?: unknown };
    draftId = typeof body.draftId === "string" ? body.draftId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(draftId)) {
      return NextResponse.json({ error: "A valid draft ID is required." }, { status: 400 });
    }

    const rows = await sql`update outreach_drafts d
      set status = 'sending', updated_at = now()
      from prospects p
      where d.id = ${draftId}::uuid
        and d.workspace_id = ${auth.workspaceId}
        and d.prospect_id = p.id
        and p.workspace_id = d.workspace_id
        and lower(d.channel) = 'email'
        and d.status = 'approved'
        and p.email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$'
        and not exists (
          select 1 from outreach_suppressions s
          where s.workspace_id = d.workspace_id and lower(s.email) = lower(p.email)
        )
      returning d.id, d.subject, d.body, d.company, p.email as recipient`;
    if (!rows.length) {
      const state = await sql`select d.status, d.channel, p.email from outreach_drafts d left join prospects p on p.id = d.prospect_id and p.workspace_id = d.workspace_id where d.id = ${draftId}::uuid and d.workspace_id = ${auth.workspaceId} limit 1`;
      const row = state[0] as { status?: string; channel?: string; email?: string } | undefined;
      if (!row) return NextResponse.json({ error: "Draft not found." }, { status: 404 });
      if (row.status === "sent" || row.status === "sending") return NextResponse.json({ error: "This draft is already sent or currently being sent." }, { status: 409 });
      if (row.status !== "approved") return NextResponse.json({ error: "Approve this draft before sending." }, { status: 409 });
      if (row.channel !== "email") return NextResponse.json({ error: "Only email drafts can be sent through Gmail." }, { status: 400 });
      if (!row.email) return NextResponse.json({ error: "This prospect has no email address." }, { status: 400 });
      if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$/i.test(row.email)) return NextResponse.json({ error: "This prospect has an invalid email address." }, { status: 400 });
      return NextResponse.json({ error: "This recipient is on the workspace suppression list and cannot be emailed." }, { status: 409 });
    }
    claimed = true;
    const draft = rows[0] as { id: string; subject: string; body: string; company: string; recipient: string };
    workflowId = randomUUID();
    const taskRows = await sql`insert into agent_tasks (workspace_id, workflow_id, agent_key, status, input, started_at, attempt_count) values (${auth.workspaceId}, ${workflowId}::uuid, 'outbound_delivery', 'running', ${JSON.stringify({ draftId, company: draft.company, channel: "email" })}::jsonb, now(), 1) returning id`;
    taskId = String(taskRows[0].id);
    await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details) values (${auth.workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'outbound_delivery', 'started', 'Outbound Delivery started for an approved email.', ${JSON.stringify({ draftId, company: draft.company })}::jsonb)`;

    const connections = await sql`select email, encrypted_tokens, scope from workspace_gmail_connections where workspace_id = ${auth.workspaceId} limit 1`;
    if (!connections.length) throw new Error("Connect Gmail before sending an approved email.");
    const connection = connections[0] as { email: string; encrypted_tokens: string; scope: string };
    if (!connection.scope?.split(" ").includes("https://www.googleapis.com/auth/gmail.send")) throw new Error("Reconnect Gmail and approve the Gmail send permission.");
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error("Google OAuth client configuration is missing.");
    const key = encryptionKey();
    const tokens = decryptTokens(connection.encrypted_tokens, key);

    const refreshed = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: tokens.refresh_token, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(15000),
    });
    const refreshedData = await refreshed.json() as { access_token?: string; expires_in?: number; scope?: string; error?: string };
    if (!refreshed.ok || !refreshedData.access_token) throw new Error("Gmail access could not be refreshed. Reconnect Gmail and try again.");
    const activeTokens: GoogleTokens = { ...tokens, access_token: refreshedData.access_token, expires_in: refreshedData.expires_in, obtained_at: Date.now(), scope: refreshedData.scope || tokens.scope };
    await sql`update workspace_gmail_connections set encrypted_tokens = ${encryptTokens(activeTokens, key)}, updated_at = now() where workspace_id = ${auth.workspaceId}`;

    const bodyText = draft.body.trim() + "\n\nIf you do not want further business emails from us, reply with \"unsubscribe\" and we will stop contacting you.";
    deliveryAttempted = true;
    const gmailResponse = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { Authorization: "Bearer " + activeTokens.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: makeRawEmail(draft.recipient, draft.subject, bodyText) }),
      signal: AbortSignal.timeout(20000),
    });
    const gmailResult = await gmailResponse.json() as { id?: string; threadId?: string; error?: { message?: string } };
    if (!gmailResponse.ok || !gmailResult.id) { deliveryAttempted = false; throw new Error(gmailResult.error?.message || "Gmail did not confirm message delivery."); }
    gmailAccepted = true;

    await sql`update outreach_drafts set status = 'sent', sent_at = now(), updated_at = now() where id = ${draft.id}::uuid and workspace_id = ${auth.workspaceId} and status = 'sending'`;
    await sql`update agent_tasks set status='completed', output=${JSON.stringify({ status: "sent", company: draft.company, gmailMessageId: gmailResult.id, threadId: gmailResult.threadId || null })}::jsonb, finished_at=now(), updated_at=now() where id=${taskId}::uuid and workspace_id=${auth.workspaceId}`;
    await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details) values (${auth.workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'outbound_delivery', 'completed', ${"Approved email sent to " + draft.recipient}, ${JSON.stringify({ draftId: draft.id, company: draft.company, gmailMessageId: gmailResult.id, threadId: gmailResult.threadId || null })}::jsonb)`;
    return NextResponse.json({ ok: true, status: "sent", message: "Email sent successfully through the connected Gmail account." });
  } catch (error) {
    if (claimed && draftId && !gmailAccepted && !deliveryAttempted) {
      try {
        await sql`update outreach_drafts set status = 'approved', updated_at = now() where id = ${draftId}::uuid and workspace_id = ${auth.workspaceId} and status = 'sending'`;
        await sql`insert into agent_events (workspace_id, agent_key, event_type, message, details) values (${auth.workspaceId}, 'outbound_delivery', 'email_send_failed', 'Approved email was not confirmed as sent.', ${JSON.stringify({ draftId, error: error instanceof Error ? error.message : "Unknown send error" })}::jsonb)`;
      } catch {}
    }
    if (taskId && workflowId) {
      try {
        const uncertain = deliveryAttempted && !gmailAccepted;
        await sql`update agent_tasks set status='failed', error_message=${(uncertain ? "Delivery outcome uncertain; draft remains locked to prevent duplicate sends. " : "") + (error instanceof Error ? error.message : "Unknown send error")}, finished_at=now(), updated_at=now() where id=${taskId}::uuid and workspace_id=${auth.workspaceId}`;
        await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details) values (${auth.workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'outbound_delivery', 'failed', ${uncertain ? "Delivery outcome uncertain; duplicate retry blocked." : "Approved email could not be sent."}, ${JSON.stringify({ draftId, error: error instanceof Error ? error.message : "Unknown send error", uncertain })}::jsonb)`;
      } catch {}
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Email delivery failed." }, { status: 503 });
  }
}
