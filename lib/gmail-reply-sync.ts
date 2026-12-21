import { createDecipheriv, createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { getSql } from "@/lib/db";

type Tokens = { access_token: string; refresh_token: string; expires_in?: number; obtained_at?: number; scope?: string; token_type?: string };
type GmailPayloadPart = { mimeType?: string; body?: { data?: string }; parts?: GmailPayloadPart[]; headers?: Array<{ name?: string; value?: string }> };

function keyFromEnv() {
  const raw = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error("Gmail token encryption is not configured.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("Gmail token encryption key must be 32 bytes.");
  return key;
}
function decrypt(value: string, key: Buffer): Tokens {
  const stored = JSON.parse(value) as { version?: number; iv?: string; tag?: string; data?: string };
  if (stored.version !== 1 || !stored.iv || !stored.tag || !stored.data) throw new Error("Stored Gmail credentials need to be reconnected.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(stored.iv, "base64"));
  decipher.setAuthTag(Buffer.from(stored.tag, "base64"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(stored.data, "base64")), decipher.final()]).toString("utf8")) as Tokens;
}
function encrypt(tokens: Tokens, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
  return JSON.stringify({ version: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") });
}
function header(headers: Array<{ name?: string; value?: string }>, name: string) {
  return headers.find(item => item.name?.toLowerCase() === name.toLowerCase())?.value || "";
}
function decodeBody(data: string) {
  try { return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); } catch { return ""; }
}
function extractText(part: GmailPayloadPart): string {
  let result = "";
  if (part?.mimeType === "text/plain" && part?.body?.data) result += decodeBody(String(part.body.data));
  if (Array.isArray(part?.parts)) result += part.parts.map(extractText).join("\n");
  return result;
}
function newReplyText(value: string) {
  return value.split(/\r?\n/).filter(line => !/^\s*>/.test(line)).join("\n").split(/\n(?:On .{3,120}wrote:|From:|Sent:|-----Original Message-----)/i)[0].trim();
}
function classify(message: string) {
  const text = message.toLowerCase();
  if (/\b(unsubscribe|remove me|stop emailing|stop contacting|do not contact|don't contact|opt out)\b/.test(text)) return "opt_out";
  if (/\b(not interested|no thanks|no thank you|not a fit|please don't|do not send)\b/.test(text)) return "negative";
  if (/\b(interested|sounds good|let's talk|lets talk|schedule|meeting|call|pricing|quote|demo|more information)\b/.test(text)) return "positive";
  return "other";
}
function replyDraft(kind: string) {
  if (kind === "opt_out") return "This contact asked not to receive further messages. Do not reply; record the opt-out and suppress future outreach.";
  if (kind === "positive") return "Thanks for getting back to us. I’d be happy to share more details. What would be a convenient time for a short conversation?";
  if (kind === "negative") return "Thank you for letting us know. We appreciate your time and won’t follow up further.";
  return "Thanks for your reply. We’ll review your message and get back to you if a response is appropriate.";
}

export async function syncWorkspaceGmailReplies(
  workspaceId: string,
  options: { maxThreads?: number; requestTimeoutMs?: number } = {},
) {
  const maxThreads = Math.max(1, Math.min(100, Math.floor(options.maxThreads ?? 100)));
  const requestTimeoutMs = Math.max(4000, Math.min(15000, Math.floor(options.requestTimeoutMs ?? 15000)));
  const sql = getSql();
  const workflowId = randomUUID();
  let taskId = "";
  try {
    const rows = await sql`select email, encrypted_tokens, scope from workspace_gmail_connections where workspace_id = ${workspaceId} limit 1`;
    if (!rows.length) return { skipped: true, reason: "gmail_not_connected", threadsChecked: 0, repliesFound: 0, repliesSaved: 0, optOutsSuppressed: 0 };
    const connection = rows[0] as { email: string; encrypted_tokens: string; scope: string };
    const sentEvents = await sql`with sent_threads as (
        select details->>'threadId' as thread_id, max(created_at) as last_sent_at
        from agent_events
        where workspace_id = ${workspaceId} and agent_key = 'outbound_delivery'
          and event_type = 'completed' and created_at > now() - interval '90 days'
          and coalesce(details->>'threadId','') <> ''
        group by details->>'threadId'
      ), checked_threads as (
        select details->>'threadId' as thread_id, max(created_at) as last_checked_at
        from agent_events
        where workspace_id = ${workspaceId} and agent_key = 'reply_followup'
          and event_type = 'thread_checked'
        group by details->>'threadId'
      )
      select sent_threads.thread_id
      from sent_threads left join checked_threads using (thread_id)
      order by coalesce(checked_threads.last_checked_at, 'epoch'::timestamptz) asc,
        sent_threads.last_sent_at desc
      limit ${maxThreads}`;
    const threadIds = sentEvents.map(row => String((row as { thread_id: string }).thread_id)).filter(Boolean);
    if (!threadIds.length) return { skipped: true, reason: "no_sent_threads_to_check", threadsChecked: 0, repliesFound: 0, repliesSaved: 0, optOutsSuppressed: 0 };
    if (!connection.scope?.split(" ").includes("https://www.googleapis.com/auth/gmail.readonly")) {
      throw new Error("Reconnect Gmail and grant read-only inbox permission to sync replies.");
    }
    const clientId = process.env.GOOGLE_CLIENT_ID, clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error("Google OAuth client configuration is missing.");
    const key = keyFromEnv();
    const tokens = decrypt(connection.encrypted_tokens, key);
    const refresh = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: tokens.refresh_token, grant_type: "refresh_token" }),
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    const refreshed = await refresh.json() as { access_token?: string; expires_in?: number; scope?: string };
    if (!refresh.ok || !refreshed.access_token) throw new Error("Gmail access could not be refreshed. Reconnect Gmail.");
    const active: Tokens = { ...tokens, access_token: refreshed.access_token, expires_in: refreshed.expires_in, obtained_at: Date.now(), scope: refreshed.scope || tokens.scope };
    await sql`update workspace_gmail_connections set encrypted_tokens = ${encrypt(active, key)}, updated_at = now() where workspace_id = ${workspaceId}`;

    const taskRows = await sql`insert into agent_tasks (workspace_id, workflow_id, agent_key, status, input, started_at, attempt_count) values (${workspaceId}, ${workflowId}::uuid, 'reply_followup', 'running', '{"source":"gmail_threads"}'::jsonb, now(), 1) returning id`;
    taskId = String(taskRows[0].id);
    await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details) values (${workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'reply_followup', 'started', 'Checking replies in Gmail threads previously sent by LeadHut.', '{}'::jsonb)`;


    const prospects = await sql`select id, email, company from prospects where workspace_id = ${workspaceId} and coalesce(email,'') <> ''`;
    const prospectByEmail = new Map(prospects.map(row => [String((row as { email: string }).email).toLowerCase(), row as { id: string; email: string; company: string }]));
    let found = 0, saved = 0, suppressed = 0;
    for (const threadId of threadIds) {
      let thread: { messages?: Array<{ id?: string; internalDate?: string; snippet?: string; payload?: GmailPayloadPart }> } | null = null;
      try {
        const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/threads/" + encodeURIComponent(threadId) + "?format=full", {
          headers: { Authorization: "Bearer " + active.access_token }, signal: AbortSignal.timeout(requestTimeoutMs),
        });
        if (response.ok) {
          thread = await response.json() as { messages?: Array<{ id?: string; internalDate?: string; snippet?: string; payload?: GmailPayloadPart }> };
        } else {
          await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details)
            values (${workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'reply_followup', 'thread_checked',
              'Gmail thread check returned a non-success response; it will be retried in a later rotation.',
              ${JSON.stringify({ threadId, httpStatus: response.status })}::jsonb)`;
          continue;
        }
      } catch (error) {
        await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details)
          values (${workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'reply_followup', 'thread_checked',
            'Gmail thread check failed and will be retried in a later rotation.',
            ${JSON.stringify({ threadId, error: error instanceof Error ? error.message.slice(0,160) : "Request failed" })}::jsonb)`;
        continue;
      }
      for (const message of thread?.messages || []) {
        const payload = message.payload || {};
        const headers = Array.isArray(payload.headers) ? payload.headers : [];
        const from = header(headers, "From");
        const senderMatch = from.match(/<([^>]+)>/) || from.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
        const senderEmail = (senderMatch?.[1] || senderMatch?.[0] || "").trim().toLowerCase();
        if (!senderEmail || senderEmail === connection.email.toLowerCase()) continue;
        const prospect = prospectByEmail.get(senderEmail);
        if (!prospect || !message.id) continue;
        found++;
        const plain = extractText(payload).trim();
        const customerMessage = (plain || String(message.snippet || "")).slice(0, 12000);
        if (!customerMessage) continue;
        const kind = classify(newReplyText(plain || String(message.snippet || "")));
        const inserted = await sql`insert into workspace_sales_conversations (workspace_id, channel, customer_name, customer_message, reply_draft, status, gmail_message_id, gmail_thread_id, sender_email, prospect_id)
          values (${workspaceId}, 'Email', ${from.slice(0,160)}, ${customerMessage}, ${replyDraft(kind)}, ${kind === "opt_out" || kind === "negative" ? "Closed" : "Needs review"}, ${message.id}, ${threadId}, ${senderEmail}, ${prospect.id}::uuid)
          on conflict (workspace_id, gmail_message_id) where gmail_message_id is not null do nothing returning id`;
        if (kind === "opt_out" || kind === "negative") {
          const reason = kind === "opt_out" ? "user_opt_out" : "negative_reply";
          const blocked = await sql`insert into outreach_suppressions (workspace_id, email, reason, source) values (${workspaceId}, ${senderEmail}, ${reason}, 'gmail_reply') on conflict (workspace_id, (lower(email))) do nothing returning id`;
          if (blocked.length) suppressed++;
        }
        if (inserted.length) {
          saved++;
          await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details) values (${workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'reply_followup', ${kind === "opt_out" ? "opt_out_detected" : "reply_received"}, ${kind === "opt_out" ? "Opt-out or negative reply detected; future email sends are suppressed." : "New prospect reply saved for human review."}, ${JSON.stringify({ senderEmail, prospectId: prospect.id, classification: kind, gmailMessageId: message.id })}::jsonb)`;
        }
      }
      await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details)
        values (${workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'reply_followup', 'thread_checked',
          'Gmail thread checked; the scheduler rotates through older sent threads as well.',
          ${JSON.stringify({ threadId, messagesSeen: thread?.messages?.length || 0 })}::jsonb)`;
    }
    const result = { skipped: false, threadsChecked: threadIds.length, repliesFound: found, repliesSaved: saved, optOutsSuppressed: suppressed };
    await sql`update agent_tasks set status='completed', output=${JSON.stringify(result)}::jsonb, finished_at=now(), updated_at=now() where id=${taskId}::uuid and workspace_id=${workspaceId}`;
    await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details) values (${workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'reply_followup', 'completed', ${"Checked " + threadIds.length + " sent threads and saved " + saved + " new replies."}, ${JSON.stringify(result)}::jsonb)`;
    return result;
  } catch (error) {
    if (taskId) {
      try {
        await sql`update agent_tasks set status='failed', error_message=${error instanceof Error ? error.message.slice(0,500) : "Reply sync failed"}, finished_at=now(), updated_at=now() where id=${taskId}::uuid and workspace_id=${workspaceId}`;
        await sql`insert into agent_events (workspace_id, workflow_id, task_id, agent_key, event_type, message, details) values (${workspaceId}, ${workflowId}::uuid, ${taskId}::uuid, 'reply_followup', 'failed', 'Gmail reply sync failed.', ${JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" })}::jsonb)`;
      } catch {}
    }
    throw error;
  }
}
