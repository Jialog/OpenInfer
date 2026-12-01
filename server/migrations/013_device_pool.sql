-- Preserve the old inventory for rollback. Only devices owns credentials and
-- heartbeats after migration. A deployment binds a real engine to enrolled UUIDs.
ALTER TABLE pp_devices RENAME TO pp_devices_legacy;
ALTER TABLE devices ADD COLUMN pp_connected boolean NOT NULL DEFAULT false;
CREATE TABLE pp_deployments (
 group_id uuid PRIMARY KEY REFERENCES groups(id),
 first_device uuid NOT NULL,
 second_device uuid NOT NULL,
 endpoint text UNIQUE,
 CHECK (first_device <> second_device),
 FOREIGN KEY (group_id,first_device) REFERENCES devices(group_id,id),
 FOREIGN KEY (group_id,second_device) REFERENCES devices(group_id,id)
);
CREATE UNIQUE INDEX one_local_pp_endpoint ON pp_deployments((true)) WHERE endpoint IS NULL;
DO $$
DECLARE
 legacy record;
 token_id uuid;
 device_id uuid;
 owner_id uuid;
 ids jsonb := '{}';
BEGIN
 FOR legacy IN SELECT * FROM pp_devices_legacy LOOP
  SELECT user_id INTO STRICT owner_id FROM memberships WHERE group_id=legacy.group_id ORDER BY user_id LIMIT 1;
  token_id:=gen_random_uuid(); device_id:=gen_random_uuid();
  INSERT INTO enrollment_tokens(id,group_id,created_by,token_hash,device_name,state,created_at,expires_at,consumed_at)
    VALUES(token_id,legacy.group_id,owner_id,sha256(gen_random_uuid()::text::bytea),coalesce(legacy.hostname,legacy.id),'consumed',now(),now()+interval '1 day',now());
  INSERT INTO devices(id,group_id,enrollment_id,name,credential_hash,state,agent_boot_id,inventory,created_at,pp_connected)
    VALUES(device_id,legacy.group_id,token_id,coalesce(legacy.hostname,legacy.id),decode(legacy.credential_hash,'hex'),'offline',gen_random_uuid(),'{}',now(),legacy.connected);
  ids:=ids||jsonb_build_object(legacy.id,device_id);
 END LOOP;
 IF ids ? 'vgpu' AND ids ? 'vgpu12' THEN
  INSERT INTO pp_deployments(group_id,first_device,second_device)
   SELECT group_id,(ids->>'vgpu')::uuid,(ids->>'vgpu12')::uuid FROM pp_devices_legacy WHERE id='vgpu';
 END IF;
END $$;
