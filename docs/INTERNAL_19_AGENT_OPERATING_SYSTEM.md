# LeadHut AI — 1 Master + 6 Customer + 12 Internal Agents

Status: owner-only internal execution runtime is implemented for all twelve business agents, with external side effects disabled and approval required before publishing, sending or changing money. The one master orchestrator coordinates two strictly separated groups: six customer-facing agents and twelve internal business agents.

## Agent structure

- **1 Master Agent — Master CEO Orchestrator:** reads run health, failures and pending approvals for the 12 internal agents and prepares owner reports. The current endpoint is read-only; it does not yet dispatch or reprioritize agents.
- **6 Customer-Facing Agents:** the existing customer workflow remains unchanged. The six roles are Lead Finder, Lead Enrichment, Lead Scoring, Outreach Drafts, Outbound Delivery, and Reply & Follow-up. These work only inside each customer's private workspace.
- **12 Internal Business Agents:** operate LeadHut AI itself. They do not run customer campaigns or access customer lead data.

## The 12 internal business agents

| # | Agent | Primary responsibility |
|---:|---|---|
| 1 | Master SEO Agent | Technical SEO, content strategy, sitemap, robots, metadata, structured data and Search Console monitoring. |
| 2 | Growth Marketing Agent | Growth experiments, positioning and measurable campaigns. |
| 3 | Content Marketing Agent | SEO content, landing-page copy briefs and editorial calendar. |
| 4 | Social Media Agent | Organic social strategy, content calendar and engagement. |
| 5 | Customer Acquisition Agent | Permitted prospect discovery for LeadHut itself. |
| 6 | Sales Conversion Agent | Signup, activation, demo and paid conversion improvements. |
| 7 | Payment & Billing Agent | Subscription, invoice and failed-payment monitoring. |
| 8 | Customer Support Agent | Support triage and response drafts. |
| 9 | Email & Communications Agent | Onboarding and lifecycle communication drafts. |
| 10 | Finance & Revenue Agent | Verified revenue, expense, refund and cash-flow reporting. |
| 11 | Analytics & Growth Agent | Product, traffic, activation, retention and revenue metrics. |
| 12 | Security, QA & Compliance Agent | Security/fraud checks, release QA, privacy, consent, opt-out and platform-policy safeguards. |

## Separation and security contract

- The master orchestrator is one role, not an extra business agent.
- The customer-facing six-agent workflow and its tables/APIs are not modified by this internal system.
- Internal agent definitions, runs, events and reports use separate `internal_agent_*` tables and owner-only `/api/admin/*` routes.
- Server-side owner identity checks are mandatory. Hiding navigation is not authorization.
- If `LEADHUT_ADMIN_EMAIL` is missing or does not match the authenticated account, internal access fails closed.
- External publishing, messaging, billing changes and other consequential actions require explicit approval.

## Master SEO Agent — staged execution

1. Discover only LeadHut-owned public URLs from the configured canonical domain and sitemap.
2. Audit HTTP status, indexability directives, canonical, title, meta description, headings, internal links, image alt text, structured data, robots.txt and sitemap consistency.
3. Detect duplicate titles/descriptions, broken links and technical SEO issues.
4. Add Google Search Console and analytics integrations only after credentials and scopes are configured.
5. Prepare recommended fixes for review; do not automatically change production pages, robots rules, canonicals or submit indexing requests without an approved workflow.

## Current implementation status

- This branch adds the owner-only internal agent catalog, isolated run/event storage, a five-minute scheduler and a read-only Master CEO operations report.
- All twelve internal agent keys have bounded server-side execution routines. These currently produce read-only audits, aggregate metrics, plans, calendars, FAQ drafts and readiness reports; they are not autonomous third-party integrations.
- The Master CEO endpoint summarizes the 12 agents but does not dispatch them. The scheduler rotates one due internal agent per invocation, with a 55-minute per-agent interval.
- The audit requires migration 009 plus `LEADHUT_ADMIN_EMAIL` and `LEADHUT_CANONICAL_URL`. The owner email is configured for this feature branch's Preview environment only.
- Search Console credentials are not connected. The audit does not publish changes, submit indexing requests, alter robots/canonical settings, send messages or spend money.
- Production database migration and production deployment have not been performed.
