import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getWorkspaceForSessionToken, readCookie, SESSION_COOKIE } from "@/lib/account-auth";
import { isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, max-age=0" };

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403, headers: noStore });
  const session = await getWorkspaceForSessionToken(readCookie(request, SESSION_COOKIE));
  const ownerEmail = process.env.LEADHUT_ADMIN_EMAIL?.trim().toLowerCase();
  if (!session || !ownerEmail || session.email.toLowerCase() !== ownerEmail) {
    return NextResponse.json({ error: "Owner-only access is not configured for this account." }, { status: 403, headers: noStore });
  }

  const sql = getSql();
  let runId = "";
  try {
    const inserted = await sql`insert into internal_agent_runs (workspace_id, agent_key, status, trigger_source, approval_required, input, started_at)
      values (${session.workspaceId}, 'ceo_orchestrator', 'running', 'owner_manual', true, '{"mode":"read_only_operations_snapshot"}'::jsonb, now()) returning id`;
    runId = String(inserted[0].id);
    await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message)
      values (${session.workspaceId}, ${runId}::uuid, 'ceo_orchestrator', 'started', 'Master Orchestrator started a read-only operations review.')`;

    const [agents, runs, events] = await Promise.all([
      sql`select agent_key, display_name, enabled, approval_required from internal_agent_definitions order by agent_key`,
      sql`select agent_key, status, created_at, finished_at from internal_agent_runs where workspace_id=${session.workspaceId} order by created_at desc limit 100`,
      sql`select agent_key, event_type, message, created_at from internal_agent_events where workspace_id=${session.workspaceId} order by created_at desc limit 30`
    ]);

    const runCounts: Record<string, number> = {};
    for (const run of runs) runCounts[run.status] = (runCounts[run.status] || 0) + 1;
    const configured = agents.filter((agent: { agent_key: string }) => agent.agent_key !== "ceo_orchestrator");
    const connected = new Set(runs.map((run: { agent_key: string }) => run.agent_key));
    const agentsWithoutRecordedRuns = configured.filter((agent: { agent_key: string }) => !connected.has(agent.agent_key)).map((agent: { agent_key: string; display_name: string }) => ({ key: agent.agent_key, name: agent.display_name }));
    const recommendations = [
      { priority: "P0", task: "Complete owner preview sign-in and run the read-only Master SEO audit.", reason: "This is the first live validation gate for the internal control room." },
      { priority: "P1", task: "Connect Search Console and analytics with least-privilege credentials.", reason: "SEO and growth decisions need verified traffic and indexing data." },
      { priority: "P1", task: "Connect billing provider events before enabling revenue and subscription operations.", reason: "Financial reporting must use verified payment records." },
      { priority: "P2", task: "Connect approved email and social publishing integrations.", reason: "Outbound communication and publishing must remain approval-gated." },
      { priority: "P2", task: "Add scheduled QA, security and compliance checks.", reason: "Release and privacy checks should run before any autonomous actions." }
    ];
    const output = {
      mode: "read_only_operations_snapshot",
      generatedAt: new Date().toISOString(),
      architecture: { masterAgents: 1, customerFacingAgents: 6, internalBusinessAgents: 12, customerWorkflowsModified: false },
      internalAgents: { configured: agents.length, master: agents.filter((a: { agent_key: string }) => a.agent_key === "ceo_orchestrator").length, business: configured.length, withRecordedRuns: configured.length - agentsWithoutRecordedRuns.length, agentsWithoutRecordedRuns },
      recentRunCounts: runCounts,
      recentActivity: events.slice(0, 10),
      priorities: recommendations,
      limitations: ["This review does not execute customer campaigns or invoke the six customer-facing agents.", "No email, social, payment, publishing, or production changes are performed.", "The Master Orchestrator is currently a read-only coordinator; external actions require a separate approved integration and explicit approval."]
    };
    await sql`update internal_agent_runs set status='completed', output=${JSON.stringify(output)}::jsonb, finished_at=now(), updated_at=now() where id=${runId}::uuid and workspace_id=${session.workspaceId}`;
    await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message, details)
      values (${session.workspaceId}, ${runId}::uuid, 'ceo_orchestrator', 'completed', 'Master Orchestrator completed a read-only operations review.', ${JSON.stringify({ priorities: recommendations.length, agentsWithoutRecordedRuns: agentsWithoutRecordedRuns.length })}::jsonb)`;
    return NextResponse.json({ ok: true, runId, report: output }, { headers: noStore });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "Master operations review failed.";
    if (runId) {
      try {
        await sql`update internal_agent_runs set status='failed', error_message=${message}, finished_at=now(), updated_at=now() where id=${runId}::uuid and workspace_id=${session.workspaceId}`;
        await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message) values (${session.workspaceId}, ${runId}::uuid, 'ceo_orchestrator', 'failed', ${message})`;
      } catch { /* Preserve original failure. */ }
    }
    return NextResponse.json({ error: message }, { status: 502, headers: noStore });
  }
}
