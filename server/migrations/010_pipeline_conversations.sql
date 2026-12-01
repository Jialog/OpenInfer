ALTER TABLE pipeline_requests ADD COLUMN conversation_id uuid;
-- Historical requests were independent prompts, even when they shared a GPU session.
UPDATE pipeline_requests SET conversation_id=id;
ALTER TABLE pipeline_requests ALTER COLUMN conversation_id SET NOT NULL;
CREATE INDEX pipeline_conversation_history ON pipeline_requests(group_id,conversation_id,started_at,id);
CREATE UNIQUE INDEX pipeline_one_reply ON pipeline_requests(group_id,conversation_id) WHERE status='running';
