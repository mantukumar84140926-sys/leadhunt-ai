export type PlanId = "free" | "starter_monthly" | "growth_monthly" | "agency_monthly";
export type CreditPackId = "credits_100" | "credits_300" | "credits_750";

export const PLAN_CATALOG = {
  free: { id: "free", name: "Free", priceUsdCents: 0, monthlyCredits: 25, paid: false },
  starter_monthly: { id: "starter_monthly", name: "Starter", priceUsdCents: 1900, monthlyCredits: 250, paid: true },
  growth_monthly: { id: "growth_monthly", name: "Growth", priceUsdCents: 4900, monthlyCredits: 800, paid: true },
  agency_monthly: { id: "agency_monthly", name: "Agency", priceUsdCents: 9900, monthlyCredits: 2000, paid: true },
} as const;

export const CREDIT_PACK_CATALOG = {
  credits_100: { id: "credits_100", credits: 100, priceUsdCents: 900 },
  credits_300: { id: "credits_300", credits: 300, priceUsdCents: 2400 },
  credits_750: { id: "credits_750", credits: 750, priceUsdCents: 4900 },
} as const;

export const CREDIT_COSTS = {
  website_analysis: 2,
  prospect_research_base: 5,
  prospect_enrichment: 1,
  contact_verification: 1,
  draft_generation: 1,
  reply_sync_per_10_messages: 1,
} as const;

// Prices are internal catalog defaults only. Do not render as purchasable offers until
// a payment provider is approved and checkout, webhooks, tax and cancellation are tested.
export const BILLING_LAUNCH_ENABLED = false;
