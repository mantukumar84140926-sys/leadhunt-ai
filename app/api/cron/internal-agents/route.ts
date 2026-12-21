import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { executeInternalAgent, isRunnableInternalAgent } from "@/lib/internal-agent-runtime";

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
  if (!ownerEmail) {
    return NextResponse.json({ error: "Owner identity is not configured." }, { status: 503, headers: noStore });
  }

  const sql = getSql();
  const owners = await sql`select workspace_id from workspace_users where lower(email)=${ownerEmail} limit 1`;
  const workspaceId = owners[0]?.workspace_id;
  if (!workspaceId) {
    return NextResponse.json({ error: "Owner workspace was not found; no agent was run." }, { status: 503, headers: noStore });
  }

  // One scheduler lease and one due agent per invocation. The workflow's concurrency
  // group is a second guard against overlapping scheduled requests.
  const claimed = await sql`
    with lease as (
      select pg_try_advisory_xact_lock(hashtext('leadhut_internal_agent_scheduler')) as acquired
    ),
    due as (
      select d.agent_key
      from internal_agent_definitions d
      cross join lease
      left join lateral (
        select max(r.created_at) as last_run_at
        from internal_agent_runs r
        where r.workspace_id=${workspaceId}
          and r.agent_key=d.agent_key
          and r.trigger_source='scheduler'
      ) recent on true
      where lease.acquired
        and d.enabled=true
        and d.agent_key <> 'master_seo'
        and d.agent_key <> 'ceo_orchestrator'
        and (recent.last_run_at is null or recent.last_run_at < now() - interval '55 minutes')
      order by recent.last_run_at asc nulls first, d.agent_key asc
      limit 1
    ),
    created as (
      insert into internal_agent_runs
        (workspace_id, agent_key, status, trigger_source, approval_required, input, started_at)
      select ${workspaceId}, due.agent_key, 'running', 'scheduler', true,
        jsonb_build_object('schedule', 'continuous_55_minute_rotation'), now()
      from due
      returning id, agent_key
    )
    select id, agent_key from created
  `;

  if (!claimed.length) {
    return NextResponse.json({ ok: true, status: "idle", message: "No agent is due, or another scheduler invocation holds the lease." }, { headers: noStore });
  }

  const runId = String(claimed[0].id);
  const agentKey = String(claimed[0].agent_key);
  if (!isRunnableInternalAgent(agentKey)) {
    await sql`update internal_agent_runs set status='failed', error_message='Agent is not runnable in this runtime.', finished_at=now(), updated_at=now() where id=${runId}::uuid`;
    return NextResponse.json({ error: "Scheduled agent is not runnable.", runId }, { status: 500, headers: noStore });
  }

  try {
    await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message)
      values (${workspaceId}, ${runId}::uuid, ${agentKey}, 'started', 'Scheduled 24/7 agent cycle started.')`;
    const report = await executeInternalAgent(agentKey);
    await sql`update internal_agent_runs
      set status='completed', output=${JSON.stringify(report)}::jsonb, finished_at=now(), updated_at=now()
      where id=${runId}::uuid and workspace_id=${workspaceId}`;
    await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message, details)
      values (${workspaceId}, ${runId}::uuid, ${agentKey}, 'completed',
        'Scheduled agent cycle completed; external actions remain approval-gated.',
        ${JSON.stringify({ mode: (report as { mode?: string }).mode || "scheduled_internal_run" })}::jsonb)`;
    return NextResponse.json({ ok: true, status: "completed", runId, agentKey, report }, { headers: noStore });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 400) : "Scheduled agent execution failed.";
    await sql`update internal_agent_runs
      set status='failed', error_message=${message}, finished_at=now(), updated_at=now()
      where id=${runId}::uuid and workspace_id=${workspaceId}`;
    await sql`insert into internal_agent_events (workspace_id, run_id, agent_key, event_type, message)
      values (${workspaceId}, ${runId}::uuid, ${agentKey}, 'failed', ${message})`;
    return NextResponse.json({ ok: false, status: "failed", runId, agentKey, error: message }, { status: 502, headers: noStore });
  }
}
