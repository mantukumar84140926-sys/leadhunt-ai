-- Free-plan monthly usage counters. All limits are enforced server-side.
create table if not exists free_plan_usage (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  month_start date not null,
  feature text not null check (feature in ('prospects','drafts','analyses')),
  used integer not null default 0 check (used >= 0),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, month_start, feature)
);
create index if not exists free_plan_usage_month_idx on free_plan_usage (workspace_id, month_start);
