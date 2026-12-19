# LeadHunt AI

LeadHunt AI is an early-stage, approval-first prospect research workspace built with Next.js.

## What works today

- Public homepage analyzer: extracts visible website metadata, headings, language and business keywords from a URL submitted by the user.
- Buyer research planner: suggests industry-specific audience segments, decision-maker roles and targeted Google, Bing and LinkedIn search links.
- Tavily live web search: the server-side `/api/buyer-search` route requires a valid workspace session and returns up to five web results per request when `TAVILY_API_KEY` is configured. Results include source URLs and snippets and must be reviewed by a person.
- Prospect pipeline: manually add researched businesses, detect possible duplicates by company, email or website, store source URLs and a self-attested verification status.
- Qualification checklist: transparent 0–100 completeness/evidence score with High, Medium and Low priority labels. This is not a prediction of purchase intent.
- Pipeline controls: search by company/contact/email, filter by priority and status, edit saved prospects, sort by score, update prospect status and export records as CSV.
- Outreach draft workspace: creates editable, template-based drafts for Email, LinkedIn, WhatsApp and Instagram; drafts can be saved, edited, approved for record-keeping, copied and exported. Drafts sync to the token-protected Neon workspace when connected, with a browser copy retained. No messages are sent.
- AI Sales Agent profile: stores the business offer, ideal customer, approved proof/FAQs, minimum price floor, maximum discount and autonomy preference in the token-protected Neon workspace.
- Customer reply assistant: when `OPENAI_API_KEY` is configured, generates a suggested reply from the saved business profile and a pasted customer message. The owner must review and send it manually; there is no outbound messaging integration.
- Free demo limits: up to 20 prospects and 10 saved drafts in the current browser.

## Important limitations

- Website analysis remains browser-local. Account login is not full email-based authentication and there is no account recovery. A high-entropy 180-day workspace token is stored in the browser; only its SHA-256 hash is stored in Neon. Prospect and outreach-draft APIs are scoped to that workspace. Existing local prospects and drafts are migrated when the workspace first connects. This is a lightweight token-based workspace, not mature account authentication. The existing Supabase draft at `supabase/schema-draft.sql` is separate and is not used by Neon.
- Live web search is a research aid, not a verified buyer feed. Search snippets and relevance scores do not prove that a company is a buyer or that contact details are current.
- Qualification is a transparent checklist score, not an AI prediction or proof of purchase intent.
- Existing outreach drafts remain template-based. The new AI reply assistant is a draft generator only; it does not read inboxes, contact customers, send messages, negotiate live, issue quotes/contracts or close payments. Outbound email, WhatsApp, LinkedIn and Instagram integrations are not connected. Nothing is sent automatically.
- Pricing cards are informational UI only; billing and subscriptions are not connected.
- Production deployment and live end-to-end verification must be checked in the connected hosting project before the app is represented as production-ready.

## Trust and safety rules

- Do not promise guaranteed buyers, sales or revenue.
- Use permitted data sources and official provider APIs only.
- Keep credentials on the server; never expose API secrets in client-side code.
- Require human review before every outbound message.
- Respect privacy, consent, anti-spam laws, platform terms and opt-out requests.
- Treat a lead as verified only after a person checks its source evidence.

## Environment variables

- `TAVILY_API_KEY` — server-side key required for live buyer search. Configure it in the hosting provider's environment settings; never commit the value.
- `DATABASE_URL` — Neon PostgreSQL connection string. Keep it server-side and configure it in the hosting provider's environment settings; never commit the value.
- `OPENAI_API_KEY` — server-side OpenAI API key required for AI customer reply drafts. Never expose or commit the value.
- `OPENAI_MODEL` — optional model name; defaults to `gpt-4o-mini`.

Third-party search, database, email and messaging services may have free-tier limits or paid usage. No provider costs are assumed to be zero.

## Local development

```bash
npm install
npm run dev
```

Quality checks:

```bash
npm run lint
npm run build
```

## Next implementation phases

1. Add durable abuse protection and usage controls around public search and workspace creation.
2. Add audit-friendly duplicate detection and recovery-safe prospect/draft migration; API-level prospect duplicate checks now supplement the dashboard check.
3. Add scheduled discovery, deduplication logs and opt-in notifications.
4. Connect approved outreach channels with rate limits, consent checks and human approval.
5. Verify the deployed database/workspace/prospect/draft routes end to end, then complete monitoring, privacy policy and terms before describing the app as production-ready.
