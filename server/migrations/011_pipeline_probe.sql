ALTER TABLE pp_links ALTER COLUMN connect_ms DROP NOT NULL;
ALTER TABLE pp_links ADD COLUMN inference_ms double precision;
