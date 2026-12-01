ALTER TABLE pipeline_requests
  ADD COLUMN status text NOT NULL DEFAULT 'completed' CHECK (status IN ('running','completed','failed')),
  ADD COLUMN started_at timestamptz,
  ADD COLUMN error text,
  ALTER COLUMN completed_at DROP NOT NULL;
ALTER TABLE pp_sessions ADD COLUMN configuration jsonb;
