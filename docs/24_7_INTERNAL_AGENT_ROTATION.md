# LeadHut AI — 24/7 Internal Agent Rotation

## Runtime
- GitHub Actions requests `/api/cron/internal-agents` every five minutes.
- Each invocation takes a PostgreSQL advisory lease, selects one enabled internal agent that has not run in the previous 55 minutes, persists a run and event, executes the existing server-side workflow, and stores its report.\n- The same scheduled job also calls `/api/cron/gmail-replies`; for up to three connected customer workspaces per cycle, it refreshes the encrypted OAuth token, checks up to five LeadHut Gmail threads per workspace in a fair rotation, so older threads are revisited, saves new replies idempotently, and records opt-outs for future suppression.
- All twelve internal business workflows rotate continuously, including a scheduled read-only Master SEO audit. With an uninterrupted schedule, each gets approximately one run per 60 minutes (12 agents × one invocation every five minutes).
- Failed runs are persisted and become eligible for retry after the 55-minute rotation window.
- GitHub Actions concurrency prevents overlapping workflow jobs; the database advisory lock is the application-level guard.

## Safety
- The endpoint requires `Authorization: Bearer <LEADHUT_CRON_SECRET>`.
- It resolves only the configured owner workspace using `LEADHUT_ADMIN_EMAIL`.
- Internal agent workflows never send email, publish social posts, process payments, or edit production content. The separate Gmail reply-sync job only reads previously sent threads, saves replies for human review, and records suppression requests; it never sends a reply.
- External actions remain approval-gated.
- The Master CEO Orchestrator is still a read-only coordinator/reporting role, not an autonomous dispatcher.
- Master SEO runs a scheduled read-only audit of robots.txt, sitemap.xml and up to fifteen same-host pages. It does not modify production content or submit indexing requests.

This scheduler workflow is included in the consolidated pull request targeting `main`; it starts only after that pull request is merged and the repository secret is configured.\n\n## Activation requirements
1. Deploy this branch to the intended production environment after review.
2. Set the same high-entropy `LEADHUT_CRON_SECRET` in Vercel Production and GitHub Actions repository secrets.
3. Confirm `LEADHUT_ADMIN_EMAIL` and `DATABASE_URL` are present in Vercel Production.
4. Merge the workflow to the repository's default branch; GitHub scheduled workflows run from the default branch.
5. Add `LEADHUT_CRON_SECRET` as a GitHub Actions repository secret with the same value as Vercel Production.\n6. Verify successful scheduled runs, a persisted `trigger_source='scheduler'` record, and Gmail reply-sync events in the owner dashboard.

This is a scheduled, durable rotation of deterministic workflows, not an always-running LLM process. A five-minute schedule can be delayed by GitHub Actions service load.
