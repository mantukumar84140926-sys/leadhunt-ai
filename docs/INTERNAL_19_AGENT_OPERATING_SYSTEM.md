# LeadHut AI — Internal 19-Agent Operating System

Status: architecture and database foundation only. These owner-only agents are separate from the six customer-facing lead-generation agents. A role in this catalog does not mean its integrations or autonomous execution are live.

## Separation contract

- Customer system: exactly six agents — Lead Finder, Lead Enrichment, Lead Scoring, Outreach Drafts, Outbound Delivery, and Reply & Follow-up. These run inside each customer's private workspace.
- Internal system: exactly nineteen agents — used only to operate LeadHut AI itself.
- Internal runs, events, settings and reports must be protected by a server-side owner identity check. Hiding a navigation item is not authorization.
- The customer agent tables and API remain unchanged. Internal agent data uses separate `internal_agent_*` tables and `/api/admin/*` routes.
- If the owner allowlist environment variable is missing or does not match the authenticated account email, internal access must fail closed.

## Internal agents (19)

| # | Agent | Primary responsibility |
|---:|---|---|
| 1 | Master CEO Orchestrator | Assigns priorities, coordinates internal agents and prepares owner reports. |
| 2 | Master SEO Agent | Technical SEO audits, sitemap/robots, metadata, structured data, internal links and Search Console monitoring. |
| 3 | Growth Marketing Agent | Acquisition experiments and campaign plans. |
| 4 | Content Marketing Agent | Search-led content briefs and editorial calendar. |
| 5 | Social Media Agent | Organic social calendars and reviewed posts. |
| 6 | Customer Acquisition Agent | Permitted prospect discovery for LeadHut itself. |
| 7 | Sales Conversion Agent | Funnel, demo and conversion improvements. |
| 8 | Payment & Billing Agent | Subscription, invoice and failed-payment monitoring. |
| 9 | Customer Support Agent | Support triage and response drafts. |
| 10 | Email & Communications Agent | Onboarding and lifecycle communication drafts. |
| 11 | Customer Success & Retention Agent | Activation, churn-risk and renewal insights. |
| 12 | Finance & Revenue Agent | Verified revenue, expense and cash-flow reporting. |
| 13 | Analytics & Growth Agent | Product, traffic, activation and revenue metrics. |
| 14 | Security & Fraud Agent | Signup abuse, suspicious activity and fraud alerts. |
| 15 | Product Management Agent | Evidence-based product backlog prioritization. |
| 16 | Quality Assurance Agent | Release checks, smoke tests and regression checks. |
| 17 | Partnerships Agent | Strategic partner research and pipeline. |
| 18 | Affiliate & Referrals Agent | Referral program and affiliate attribution. |
| 19 | Compliance & Trust Agent | Privacy, consent, opt-out, anti-spam and truthful claims checks. |

## Master SEO Agent execution plan

1. Discover only LeadHut-owned public URLs from the canonical domain and sitemap.
2. Audit HTTP status, indexability directives, canonical, title, meta description, headings, internal links, image alt text, structured data, robots.txt and sitemap consistency.
3. Detect duplicate titles/descriptions, orphan pages, broken internal links, redirect chains and thin/duplicate content signals.
4. If Search Console credentials are configured, read performance and indexing signals. Never infer indexed status from a successful HTTP response.
5. Produce prioritized findings with affected URL, evidence, impact, recommended fix and confidence.
6. Generate proposed metadata/content changes as drafts. Never publish, change robots/noindex/canonical, submit indexing requests, or alter production pages without explicit owner approval.
7. Re-audit after a reviewed change and retain before/after evidence.

## Autonomy and approval policy

- Read-only audits, metrics and draft preparation may run automatically on a bounded schedule.
- Public publishing, email/social sends, paid campaigns, affiliate payouts, refunds, billing changes, domain/DNS changes, database migrations and security-sensitive changes require explicit owner approval.
- Payment webhooks and billing state must come from verified provider events, never agent inference.
- Agents must log started/completed/failed/needs-approval events. Failed work must be retryable without duplicate charges or duplicate external actions.
- Never claim a task completed unless its provider or database result confirms success.

## Safe delivery phases

1. Ship the isolated internal database catalog and run/event ledger.
2. Add server-side owner-only admin authentication and dashboard.
3. Implement the Master SEO read-only audit and evidence-backed report.
4. Add the other internal agents one by one with explicit tool scopes and approvals.
5. Connect Search Console, analytics, billing and communications only after credentials are configured and tested.
6. Add daily/weekly schedules only after cost, rate-limit and failure-recovery tests.

## Current implementation status

- Six customer-facing agent workflow and command center exist in the current app, but sending and reply automation remain integration-dependent.
- Production is currently on commit `ed4f6d3`; newer `main` commits have passing CI but are not yet reflected in the production deployment.
- This branch adds the internal-agent catalog, isolated run/event storage, owner-gated admin dashboard/API, and a read-only Master SEO audit endpoint.
- Only the Master SEO read-only audit is executable in this phase. The other eighteen roles are catalogued but not yet connected to live tools or schedules.
- The audit requires the database migration plus `LEADHUT_ADMIN_EMAIL` and `LEADHUT_CANONICAL_URL` environment variables. Until those are configured and the branch is reviewed/released, the owner dashboard is not active.
- Search Console credentials are not connected. The audit does not publish changes, submit indexing requests, alter robots/canonical settings, send messages, or spend money.
