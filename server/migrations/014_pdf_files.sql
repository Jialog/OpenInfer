BEGIN;
ALTER TABLE files DROP CONSTRAINT files_content_type_check, DROP CONSTRAINT files_size_bytes_check;
ALTER TABLE files ADD CHECK (
  (content_type IN ('text/plain', 'text/markdown') AND size_bytes BETWEEN 1 AND 65536)
  OR (content_type = 'application/pdf' AND size_bytes BETWEEN 1 AND 10485760)
);
COMMIT;
