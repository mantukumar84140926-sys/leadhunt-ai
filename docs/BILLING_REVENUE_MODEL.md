# LeadHut AI — Global Revenue & Billing Model

Status: proposed product specification. Prices and entitlements are not live until payment-provider approval, server-side usage enforcement, webhook verification, and end-to-end tests are complete.

## Positioning
Global self-serve SaaS: customer submits one business website URL, reviews research, and uses qualified prospects and approved outreach tools.

## Proposed launch pricing (USD)
| Plan | Monthly | Annual (effective monthly) | Monthly included credits |
|---|---:|---:|---:|
| Free | $0 | $0 | 25 |
| Starter | $19 | $15.83 ($190 billed yearly) | 250 |
| Growth | $49 | $40.83 ($490 billed yearly) | 800 |
| Agency | $99 | $82.50 ($990 billed yearly) | 2,000 |

These are launch hypotheses, not validated willingness-to-pay. Do not show annual billing until implemented.

## One-time credit packs
- 100 credits: $9
- 300 credits: $24
- 750 credits: $49
Credits are additive to subscription allowance and do not expire while account is active (subject to published terms). Consume only for metered AI work. Failed provider calls and duplicate retries must not be charged.

## Proposed metering
- Website analysis: 2 credits
- One live prospect research run: 5 credits base + 1 credit per prospect successfully enriched
- Additional contact verification: 1 credit per company
- Draft generation: 1 credit per message
- Reply sync: 1 credit per 10 messages inspected
- Gmail email sending: no LeadHut credit fee at launch; provider limits still apply.
All usage is calculated server-side; UI counters are informational only.

## Entitlements
- Free: one active website profile, limited monthly research, prospect scoring, small draft allowance, manual approval required.
- Starter: one workspace, larger research/draft allowance, Gmail integration where configured.
- Growth: multiple campaigns, higher allowance, reply sync and export.
- Agency: multiple client workspaces and team seats only after those capabilities exist and are tested.
Do not advertise features as included until implemented and tested. No unlimited plans.

## Revenue streams
1. Recurring monthly subscriptions (primary predictable revenue).
2. Annual subscriptions (enable only after monthly billing is stable).
3. One-time credit packs (variable usage revenue).
4. Later: agency seats or additional workspaces, only after real multi-workspace/team support exists.

## Payment provider recommendation
Evaluate Paddle first as Merchant of Record for a global software subscription sold by an India-based operator; current public materials describe international tax handling and India payment options. Approval is not guaranteed. Confirm onboarding eligibility, payout method, product acceptability, fees, and country coverage directly before implementation. Keep provider code behind an adapter. Stripe India onboarding is invite-only according to current provider information; do not assume an account is available.

## Required production architecture
- billing_customers: workspace ↔ provider customer mapping.
- billing_subscriptions: provider subscription ID, plan, status, period start/end, cancel-at-period-end, currency.
- credit_ledger: append-only grants, purchases, usage, refunds, expiry/adjustments; unique idempotency key for every provider event and usage action.
- usage_events: workspace, action, units, credits charged, status, metadata, timestamp.
- Create checkout sessions server-side from allowlisted plan/pack IDs; never accept arbitrary amount/currency from browser.
- Signed webhook verifies provider signature, persists provider event ID uniquely, then updates subscription/credit ledger transactionally.
- Credit reservation/debit is server-side before costly work; failed work releases reservation. No negative balances or client-side balance writes.
- Subscription state comes only from verified provider webhook/API, never from redirect query parameters.
- Enforce plan limits and credit balance in every metered API route, not just in UI.
- Provide billing portal, invoices/receipts, cancellation, refunds/support policy, usage history, clear renewal notices.
- Keep user approval before outbound messages; subscription must never silently enable bulk sending.
- Record currency and price snapshot on each purchase; display tax treatment as returned by provider.

## Launch gates
1. Provider approves business and payout details.
2. Terms, privacy, refund/cancellation, acceptable-use and anti-spam policies published.
3. Database migrations and server-side entitlements deployed.
4. Checkout, successful/duplicate webhook, failed payment, renewal, cancellation, refund and chargeback paths tested.
5. Usage metering tested for concurrent requests, retries, failed research and insufficient credits.
6. Free plan limits enforced; no paid-only feature usable without entitlement.
7. Dashboard shows plan, renewal date, remaining credits, usage history and upgrade path.
8. Production smoke test confirms real money is never charged in test mode and test events cannot grant production credits.

## Guardrails
- Never claim revenue, customer count, or savings without evidence.
- Never grant credits from a client-side success page.
- Never sell access to integrations that are not connected and working.
- No hidden auto-renewal; clearly disclose recurring billing and cancellation.
- Keep free tier small enough to demonstrate value while protecting expensive API usage with server-side quotas.

## Current Free Plan implementation status (December 2026)

The proposed 25-credit allowance above is not the current live entitlement and must not be represented as active billing. The current backend implementation uses separate monthly quotas while the credit-ledger and payment-provider system remain unimplemented:

- Up to 20 newly saved prospects per workspace per calendar month.
- Up to 10 newly created outreach drafts per workspace per calendar month.
- Editing an existing saved draft does not consume another draft slot.
- Monthly usage is stored server-side in `free_plan_usage`; the API enforces the limits during manual prospect saves and automated research/draft creation.
- No paid subscription, checkout, credit-pack purchase, analysis quota, or provider webhook is live yet.

Before launch pricing is displayed as an active offer, reconcile these interim quotas with the final credit-based entitlement model and test concurrent usage reservations, month-boundary behavior, and failed workflow recovery.
