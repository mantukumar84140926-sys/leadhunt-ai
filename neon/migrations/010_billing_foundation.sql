-- Provider-neutral billing foundation. Additive only; no provider checkout/webhook is enabled.
-- Do not apply to production until provider onboarding, policies and launch gates are approved.

CREATE TABLE IF NOT EXISTS billing_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('paddle','stripe')),
  provider_customer_id text NOT NULL,
  email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_customer_id)
);

CREATE TABLE IF NOT EXISTS billing_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('paddle','stripe')),
  provider_subscription_id text NOT NULL,
  plan_id text NOT NULL CHECK (plan_id IN ('starter_monthly','growth_monthly','agency_monthly')),
  status text NOT NULL CHECK (status IN ('trialing','active','past_due','paused','cancelled','expired')),
  currency char(3) NOT NULL DEFAULT 'USD',
  price_minor integer NOT NULL CHECK (price_minor >= 0),
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subscription_id)
);
CREATE INDEX IF NOT EXISTS billing_subscriptions_workspace_status_idx
  ON billing_subscriptions (workspace_id, status, current_period_end DESC);

-- Append-only account of grants, purchases, usage debits, refunds and expiry adjustments.
-- Idempotency key is mandatory to make webhook retries and API retries safe.
CREATE TABLE IF NOT EXISTS credit_ledger (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  entry_type text NOT NULL CHECK (entry_type IN ('subscription_grant','pack_purchase','usage_debit','usage_refund','admin_adjustment','expiry')),
  credits_delta integer NOT NULL CHECK (credits_delta <> 0),
  source text NOT NULL,
  source_id text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL UNIQUE,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS credit_ledger_workspace_created_idx
  ON credit_ledger (workspace_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS usage_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('website_analysis','prospect_research','contact_verification','draft_generation','reply_sync')),
  units integer NOT NULL DEFAULT 1 CHECK (units > 0),
  credits_charged integer NOT NULL DEFAULT 0 CHECK (credits_charged >= 0),
  status text NOT NULL CHECK (status IN ('reserved','succeeded','failed','released','refunded')),
  idempotency_key text NOT NULL UNIQUE,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_events_workspace_created_idx
  ON usage_events (workspace_id, created_at DESC, id DESC);

-- Verified provider notifications are recorded once before applying state changes.
CREATE TABLE IF NOT EXISTS billing_provider_events (
  id bigserial PRIMARY KEY,
  provider text NOT NULL CHECK (provider IN ('paddle','stripe')),
  provider_event_id text NOT NULL,
  event_type text NOT NULL,
  processing_status text NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received','processed','ignored','failed')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_event_id)
);
