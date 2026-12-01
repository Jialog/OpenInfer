import type {Pool,PoolClient} from 'pg';
import {Fault} from './protocol.js';

type Reader=Pick<Pool|PoolClient,'query'>;
export async function readDevicePool(db:Reader,group:string,localEndpoint:string){
  const {rows}=await db.query('SELECT first_device,second_device,endpoint FROM pp_deployments WHERE group_id=$1',[group]);
  const deployment=rows[0];
  const inventory=await db.query(`SELECT id,name,inventory->'pipeline' AS pipeline,inventory->>'machine_model' AS hostname,
      inventory->'gpus'->0->>'model' AS gpu, ((inventory->'gpus'->0->>'total_bytes')::numeric / 1048576)::int AS memory_mib,
      last_heartbeat_at AS last_seen, pp_connected AS connected,
      coalesce(state='idle' AND reconciled_at IS NOT NULL AND heartbeat_deadline_at>now(),false) AS online
    FROM devices WHERE group_id=$1 AND state<>'removed' ORDER BY created_at,id`,[group]);
  const devices=inventory.rows.map(row=>({...row,stage:row.id===deployment?.first_device?1:row.id===deployment?.second_device?2:null}));
  const stages=devices.filter(d=>d.stage!==null).sort((a,b)=>a.stage-b.stage);
  const matching=stages.length===2&&matchStages(stages[0],stages[1]);
  return {devices,stages,ready:matching&&stages.every(d=>d.online&&d.connected),
    endpoint:deployment?(deployment.endpoint??localEndpoint) as string:null};
}
export function requirePipeline(pool:Awaited<ReturnType<typeof readDevicePool>>){
  if(!pool.endpoint)throw new Fault('preflight_failed',409,null,{message:'No inference endpoint is bound to this workspace’s devices.'});
  if(!pool.ready)throw new Fault('engine_unavailable',409,null,{message:'Both GPU agents must be online and connected. Check the device cards and retry.'});
  return pool.endpoint;
}

type NodeReport={pipeline?:{role:string;peer?:string;port:number;addresses?:string[]}|null};
export function matchStages(first:NodeReport,second:NodeReport){
  const a=first.pipeline,b=second.pipeline;
  return a?.role==='service'&&b?.role==='worker'&&a.port===b.port&&!!a.peer&&!!b.addresses?.includes(a.peer);
}
