CREATE TABLE pp_devices (
  id text PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES groups(id),
  credential_hash text NOT NULL,
  hostname text,
  gpu text,
  memory_mib integer,
  last_seen timestamptz,
  connected boolean NOT NULL DEFAULT false
);
CREATE TABLE pp_links (
  group_id uuid PRIMARY KEY REFERENCES groups(id),
  tested_at timestamptz NOT NULL,
  connect_ms double precision NOT NULL
);
CREATE TABLE pp_sessions (
  id uuid PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES groups(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE UNIQUE INDEX pp_active_group ON pp_sessions(group_id) WHERE ended_at IS NULL;
ALTER TABLE pipeline_requests ADD COLUMN session_id uuid REFERENCES pp_sessions(id);
