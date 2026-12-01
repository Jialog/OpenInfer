CREATE TABLE pipeline_requests (
  id uuid PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES groups(id),
  prompt text NOT NULL,
  answer text NOT NULL,
  model text NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now()
);
