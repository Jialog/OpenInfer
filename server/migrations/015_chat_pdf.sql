ALTER TABLE pipeline_requests ADD COLUMN pdf_id uuid,
  ADD FOREIGN KEY (group_id,pdf_id) REFERENCES files(group_id,id);
