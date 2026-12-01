-- Split any historical conversation that crossed session boundaries, retaining all turns.
WITH parts AS (
 SELECT DISTINCT ON (conversation_id,session_id) conversation_id,session_id,id
 FROM pipeline_requests ORDER BY conversation_id,session_id,coalesce(started_at,completed_at),id
)
UPDATE pipeline_requests r SET conversation_id=p.id FROM parts p
 WHERE r.conversation_id=p.conversation_id AND r.session_id IS NOT DISTINCT FROM p.session_id
 AND r.conversation_id<>p.id;
ALTER TABLE pp_sessions ADD UNIQUE(id,group_id);
CREATE TABLE pp_conversations (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES groups(id),
 session_id uuid,
 FOREIGN KEY(session_id,group_id) REFERENCES pp_sessions(id,group_id),
 UNIQUE(id,group_id,session_id)
);
INSERT INTO pp_conversations SELECT DISTINCT conversation_id,group_id,session_id FROM pipeline_requests;
ALTER TABLE pipeline_requests ADD FOREIGN KEY (conversation_id) REFERENCES pp_conversations(id);
ALTER TABLE pipeline_requests ADD FOREIGN KEY (conversation_id,group_id,session_id) REFERENCES pp_conversations(id,group_id,session_id);
