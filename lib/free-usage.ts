import { getSql } from "@/lib/db";

type Sql = ReturnType<typeof getSql>;

/** Atomically reserve one unit from the current calendar month's free allowance. */
export async function reserveFreeUsage(sql: Sql, workspaceId: string, feature: "prospects" | "drafts" | "analyses", limit: number) {
  const rows = await sql`insert into free_plan_usage (workspace_id, month_start, feature, used)
    values (${workspaceId}, date_trunc('month', now())::date, ${feature}, 1)
    on conflict (workspace_id, month_start, feature)
    do update set used = free_plan_usage.used + 1, updated_at = now()
      where free_plan_usage.used < ${limit}
    returning used`;
  return rows.length > 0;
}

/** Release a reservation when the operation did not create billable/limited work. */
export async function releaseFreeUsage(sql: Sql, workspaceId: string, feature: "prospects" | "drafts" | "analyses") {
  await sql`update free_plan_usage set used = greatest(0, used - 1), updated_at = now()
    where workspace_id = ${workspaceId} and month_start = date_trunc('month', now())::date and feature = ${feature}`;
}
