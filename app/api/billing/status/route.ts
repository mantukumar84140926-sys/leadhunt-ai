import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";
import { BILLING_LAUNCH_ENABLED, PLAN_CATALOG, CREDIT_PACK_CATALOG } from "@/lib/billing/catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }
  try {
    const workspaceId = await getWorkspaceId(request);
    if (!workspaceId) {
      return NextResponse.json({ error: "Please sign in to view billing." }, { status: 401 });
    }
    const sql = getSql();
    const usageRows = await sql`select feature, used
      from free_plan_usage
      where workspace_id = ${workspaceId}
        and month_start = date_trunc('month', now())::date`;
    const usage = Object.fromEntries(usageRows.map((row) => [String(row.feature), Number(row.used || 0)]));
    const freePlan = PLAN_CATALOG.free;
    return NextResponse.json({
      ok: true,
      billingEnabled: BILLING_LAUNCH_ENABLED,
      plan: { id: freePlan.id, name: freePlan.name, plannedMonthlyCredits: freePlan.monthlyCredits },
      currency: "USD",
      usage: {
        prospects: { used: usage.prospects || 0, limit: 20, remaining: Math.max(0, 20 - (usage.prospects || 0)) },
        drafts: { used: usage.drafts || 0, limit: 10, remaining: Math.max(0, 10 - (usage.drafts || 0)) },
      },
      paidPlansAvailable: false,
      creditPacksAvailable: false,
      plans: Object.values(PLAN_CATALOG).map((plan) => ({
        id: plan.id, name: plan.name, monthlyCredits: plan.monthlyCredits,
        priceUsdCents: plan.priceUsdCents, purchasable: false,
      })),
      creditPacks: Object.values(CREDIT_PACK_CATALOG).map((pack) => ({
        id: pack.id, credits: pack.credits, priceUsdCents: pack.priceUsdCents, purchasable: false,
      })),
      notice: "Paid checkout is not enabled yet. No payment can be taken from this endpoint.",
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch {
    return NextResponse.json({ error: "Could not load billing information." }, { status: 503 });
  }
}
