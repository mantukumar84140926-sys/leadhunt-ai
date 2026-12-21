# LeadHut AI — 24/7 Internal Agent Rotation

## Runtime
- GitHub Actions requests `/api/cron/internal-agents` every five minutes.
- Each invocation takes a PostgreSQL advisory lease, selects one enabled internal agent that has not run in the previous 55 minutes, persists a run and event, executes the existing server-side workflow, and stores its report.
- All twelve internal business workflows rotate continuously, including a scheduled read-only Master SEO audit. With an uninterrupted schedule, each gets approximately one run per 60 minutes (12 agents × one invocation every five minutes).
- Failed runs are persisted and become eligible for retry after the 55-minute rotation window.
- GitHub Actions concurrency prevents overlapping workflow jobs; the database advisory lock is the application-level guard.

## Safety
- The endpoint requires `Authorization: Bearer <LEADHUT_CRON_SECRET>`.
- It resolves only the configured owner workspace using `LEADHUT_ADMIN_EMAIL`.
- It never sends email, publishes social posts, processes payments, edits production content, or changes customer data.
- External actions remain approval-gated.
- The Master CEO Orchestrator is still a read-only coordinator/reporting role, not an autonomous dispatcher.
- Master SEO runs a scheduled read-only audit of robots.txt, sitemap.xml and up to fifteen same-host pages. It does not modify production content or submit indexing requests.

## Activation requirements
1. Deploy this branch to the intended production environment after review.
2. Set the same high-entropy `LEADHUT_CRON_SECRET` in Vercel Production and GitHub Actions repository secrets.
3. Confirm `LEADHUT_ADMIN_EMAIL` and `DATABASE_URL` are present in Vercel Production.
4. Merge the workflow to the repository's default branch; GitHub scheduled workflows run from the default branch.
5. Verify a successful scheduled run and a persisted `trigger_source='scheduler'` record in the owner dashboard.

This is a scheduled, durable rotation of deterministic workflows, not an always-running LLM process. A five-minute schedule can be delayed by GitHub Actions service load.
