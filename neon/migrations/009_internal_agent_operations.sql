-- LeadHut AI internal owner-only agent operations.
-- Additive foundation: customer-facing six-agent workflow remains in agent_tasks/agent_events.
CREATE TABLE IF NOT EXISTS internal_agent_definitions (
  agent_key text PRIMARY KEY CHECK (char_length(agent_key) BETWEEN 1 AND 80),
  display_name text NOT NULL,
  responsibility text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  approval_required boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO internal_agent_definitions (agent_key, display_name, responsibility, approval_required) VALUES
('ceo_orchestrator', 'Master CEO Orchestrator', 'Coordinates internal agents, priorities, health checks and owner reporting.', true),
('master_seo', 'Master SEO Agent', 'Audits LeadHut-owned public pages, technical SEO, sitemap, robots, metadata, structured data and Search Console signals.', false),
('growth_marketing', 'Growth Marketing Agent', 'Plans measurable acquisition experiments and campaign briefs.', true),
('content_marketing', 'Content Marketing Agent', 'Creates search-led content briefs, landing-page outlines and editorial calendars.', true),
('social_media', 'Social Media Agent', 'Plans platform-specific organic posts and campaign calendars.', true),
('customer_acquisition', 'Customer Acquisition Agent', 'Finds and qualifies potential LeadHut customers from permitted sources.', true),
('sales_conversion', 'Sales Conversion Agent', 'Improves demo-to-paid conversion through reviewed sales assets and funnel experiments.', true),
('payment_billing', 'Payment & Billing Agent', 'Monitors subscription state, invoices, payment failures and billing support events.', true),
('customer_support', 'Customer Support Agent', 'Classifies support requests and prepares responses for review.', true),
('email_communications', 'Email & Communications Agent', 'Prepares lifecycle, onboarding and product-update communications.', true),
('customer_success_retention', 'Customer Success & Retention Agent', 'Monitors onboarding friction, churn risks and renewal opportunities.', true),
('finance_revenue', 'Finance & Revenue Agent', 'Prepares revenue, expense, refund and cash-flow reports from verified records.', true),
('analytics_growth', 'Analytics & Growth Agent', 'Reports activation, retention, conversion, traffic and revenue metrics.', true),
('security_fraud', 'Security & Fraud Agent', 'Flags suspicious signups, abuse, fraud patterns and security events.', true),
('product_management', 'Product Management Agent', 'Prioritizes product improvements from verified feedback and usage evidence.', true),
('quality_assurance', 'Quality Assurance Agent', 'Runs release checklists, smoke tests and regression checks.', true),
('partnerships', 'Partnerships Agent', 'Researches and manages potential strategic partnerships.', true),
('affiliate_referrals', 'Affiliate & Referrals Agent', 'Manages referral and affiliate opportunities with tracked attribution.', true),
('compliance_trust', 'Compliance & Trust Agent', 'Checks privacy, consent, opt-out, platform-policy and public claims requirements.', true)
ON CONFLICT (agent_key) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  responsibility = EXCLUDED.responsibility,
  approval_required = EXCLUDED.approval_required,
  updated_at = now();

CREATE TABLE IF NOT EXISTS internal_agent_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_key text NOT NULL REFERENCES internal_agent_definitions(agent_key),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled', 'needs_approval')),
  trigger_source text NOT NULL DEFAULT 'manual',
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  output jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text NOT NULL DEFAULT '',
  approval_required boolean NOT NULL DEFAULT true,
  approved_by_user_id uuid REFERENCES workspace_users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS internal_agent_runs_workspace_created_idx
  ON internal_agent_runs (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS internal_agent_runs_status_idx
  ON internal_agent_runs (workspace_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS internal_agent_runs_agent_idx
  ON internal_agent_runs (workspace_id, agent_key, created_at DESC);

CREATE TABLE IF NOT EXISTS internal_agent_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  run_id uuid REFERENCES internal_agent_runs(id) ON DELETE CASCADE,
  agent_key text NOT NULL REFERENCES internal_agent_definitions(agent_key),
  event_type text NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 80),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 500),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS internal_agent_events_workspace_created_idx
  ON internal_agent_events (workspace_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS internal_agent_events_run_idx
  ON internal_agent_events (run_id, created_at, id);

-- No external action is auto-approved by this schema. Every run starts approval-gated.
