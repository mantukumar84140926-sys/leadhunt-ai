"use client";

import { useEffect, useState } from "react";

type BillingStatus = {
  ok?: boolean;
  plan?: { id: string; name: string; plannedMonthlyCredits: number };
  usage?: {
    prospects?: { used: number; limit: number; remaining: number };
    drafts?: { used: number; limit: number; remaining: number };
  };
  paidPlansAvailable?: boolean;
  creditPacksAvailable?: boolean;
  notice?: string;
};

function UsageMeter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const percentage = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="billing-usage-item">
      <div className="billing-usage-heading"><span>{label}</span><strong>{used} / {limit}</strong></div>
      <div className="billing-usage-track" role="progressbar" aria-label={label + " monthly usage"} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} style={{ height: 8, borderRadius: 99, background: "var(--border, #e5e7eb)", overflow: "hidden" }}>
        <span style={{ display: "block", height: "100%", width: percentage + "%", borderRadius: 99, background: "var(--primary, #16845b)" }} />
      </div>
    </div>
  );
}

export default function BillingUsageCard() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/billing/status", { cache: "no-store" });
        const data = await response.json() as BillingStatus & { error?: string };
        if (!response.ok) throw new Error(data.error || "Billing usage is unavailable.");
        if (active) { setStatus(data); setError(""); }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Billing usage is unavailable.");
      }
    };
    void load();
    const interval = window.setInterval(() => { void load(); }, 30_000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);

  if (error) return <section className="panel billing-usage-card"><h2>Plan & usage</h2><p>{error}</p></section>;
  if (!status) return <section className="panel billing-usage-card" aria-live="polite"><h2>Plan & usage</h2><p>Loading your private usage...</p></section>;

  return (
    <section className="panel billing-usage-card" aria-labelledby="billing-usage-title">
      <div className="panel-title">
        <div><div><h2 id="billing-usage-title">Plan & usage</h2><p>Your current monthly Free plan limits.</p></div></div>
        <span className="step-pill">{status.plan?.name || "Free"} PLAN</span>
      </div>
      <div className="billing-usage-grid">
        <UsageMeter label="Saved prospects" used={status.usage?.prospects?.used || 0} limit={status.usage?.prospects?.limit || 20} />
        <UsageMeter label="Outreach drafts" used={status.usage?.drafts?.used || 0} limit={status.usage?.drafts?.limit || 10} />
      </div>
      <p className="billing-usage-note">{status.notice || "Paid checkout is not enabled."}</p>
      <p className="billing-usage-note">Paid subscriptions and credit packs are not purchasable yet. Planned monthly credits are not spendable balances.</p>
    </section>
  );
}
