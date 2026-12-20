-- Prevent duplicate company domains even when concurrent research workflows run.
ALTER TABLE prospects
  ADD COLUMN IF NOT EXISTS website_host_key text
  GENERATED ALWAYS AS (
    NULLIF(
      lower(
        regexp_replace(
          split_part(
            regexp_replace(website, '^https?://(www[.])?', ''),
            '/',
            1
          ),
          ':.*$',
          ''
        )
      ),
      ''
    )
  ) STORED;

-- Reapply the normalized expression if this migration was partially applied earlier.
ALTER TABLE prospects
  ALTER COLUMN website_host_key
  SET EXPRESSION AS (
    NULLIF(
      lower(
        regexp_replace(
          split_part(
            regexp_replace(website, '^https?://(www[.])?', ''),
            '/',
            1
          ),
          ':.*$',
          ''
        )
      ),
      ''
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS prospects_workspace_website_host_uidx
  ON prospects (workspace_id, website_host_key)
  WHERE website_host_key IS NOT NULL;
