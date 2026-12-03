import {AgentInference} from './agent-inference.js';
import {randomUUID} from 'node:crypto';
import {probePipeline} from './pp-probe.js';
import {Router} from 'express';
import type {Pool} from 'pg';
import {z} from 'zod';
import {Fault,parse} from './protocol.js';
import {runPipeline} from './pipeline.js';

import {readDevicePool,requirePipeline,matchStages} from './device-pool.js';
import {defaultModel,loadSessionModels,workspaceModels,modelTarget} from './session-models.js';
export function workspaceRouter(pool:Pool,endpoint:string,inference=new AgentInference(),models=loadSessionModels()) {
  const router=Router();
  router.get('/',async(req,res)=>{
    const group=req.auth!.group_id;
    const resources=await readDevicePool(pool,group,endpoint);
    const link=await pool.query('SELECT tested_at,inference_ms FROM pp_links WHERE group_id=$1 AND inference_ms IS NOT NULL',[group]);
    const recent=await pool.query('SELECT id,started_at,ended_at,configuration FROM pp_sessions WHERE group_id=$1 ORDER BY started_at DESC',[group]);
    const session=recent.rows.find(row=>row.ended_at===null)??null;
    const history=await pool.query('SELECT r.id,conversation_id,session_id,prompt,answer,started_at,completed_at,status,error,pdf_id,f.name AS pdf_name FROM pipeline_requests r LEFT JOIN files f ON f.id=r.pdf_id AND f.group_id=r.group_id WHERE r.group_id=$1 ORDER BY coalesce(started_at,completed_at) DESC',[group]);
    // This is a projection, not a second persisted lifecycle. Transitions recheck
    // the underlying rows under the group lock before committing.
    const available=workspaceModels(models,group,resources);
    const connected=session?.configuration?.backend==='api'||resources.ready;
    const tested=link.rowCount&&Date.now()-new Date(link.rows[0].tested_at).getTime()<600000;
    const phase=session?(connected?'active':'device_unavailable'):!resources.devices.length?'awaiting_devices':!resources.endpoint?'awaiting_backend':
      !connected?'connect_devices':!tested?'test_pipeline':'select_model';
    res.set('Cache-Control','no-store').json({phase,devices:resources.devices,link:link.rows[0]??null,session,models:[defaultModel,...available.map(m=>m.name)],apiModels:available.filter(m=>!m.stages).map(m=>m.name),sessions:recent.rows,history:history.rows});
  });
  router.post('/actions',async(req,res)=>{
    const {action,device,first,second,model,session_id}=parse(z.object({action:z.enum(['bind','connect','disconnect','test','start','end']),device:z.uuid().optional(),first:z.uuid().optional(),second:z.uuid().optional(),model:z.string().min(1).optional(),session_id:z.uuid().optional()}),req.body);
    const group=req.auth!.group_id;
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT id FROM groups WHERE id=$1 FOR UPDATE',[group]);
      const active=(await db.query('SELECT id,configuration FROM pp_sessions WHERE group_id=$1 AND ended_at IS NULL',[group])).rows[0];
      if(action==='bind'){
        if(active)throw new Fault('device_busy',409);
        const resources=await readDevicePool(db,group,endpoint);
        const service=resources.devices.find(d=>d.id===first),worker=resources.devices.find(d=>d.id===second);
        if(!service||!worker)throw new Fault('not_found',404);
        if(!service.online||!worker.online||!matchStages(service,worker))
          throw new Fault('preflight_failed',409,null,{message:'The serving engine must have an established RPC connection to this online worker.'});
        await db.query(`INSERT INTO pp_deployments(group_id,first_device,second_device,endpoint) VALUES ($1,$2,$3,$4)
          ON CONFLICT(group_id) DO UPDATE SET first_device=excluded.first_device,second_device=excluded.second_device,endpoint=excluded.endpoint`,[group,first,second,'agent:'+first]);
        await db.query('DELETE FROM pp_links WHERE group_id=$1',[group]);
      }else if(action==='end'){
        if(!active||active.id!==session_id)throw new Fault('invalid_state',409,null,{message:'This session is no longer active. Refresh the session list.'});
        const running=await db.query("SELECT 1 FROM pipeline_requests WHERE session_id=$1 AND status='running' AND started_at>now()-interval '3 minutes' LIMIT 1",[active.id]);
        if(running.rowCount)throw new Fault('request_busy',409,null,{message:'Wait for the reply to finish before ending this session.'});
        await db.query("UPDATE pipeline_requests SET status='failed',completed_at=now(),error='Reply interrupted' WHERE session_id=$1 AND status='running'",[active.id]);
        await db.query('UPDATE pp_sessions SET ended_at=now() WHERE id=$1',[active.id]);
      }
      else if(action==='connect'||action==='disconnect'){
        if(active) throw new Fault('device_busy',409,null,{message:'End the GPU session before changing its devices.'});
        const resources=await readDevicePool(db,group,endpoint);
        const target=resources.devices.find(d=>d.id===device);
        if(!target)throw new Fault('not_found',404);
        if(action==='connect'&&!target.online)throw new Fault('engine_unavailable',409,null,{message:'Wait for this device to report online.'});
        await db.query('UPDATE devices SET pp_connected=$3 WHERE group_id=$1 AND id=$2',[group,device,action==='connect']);
        await db.query('DELETE FROM pp_links WHERE group_id=$1',[group]);
      } else {
        const resources=await readDevicePool(db,group,endpoint);
        if(action==='test'){
          const target=requirePipeline(resources);
          const generating=await db.query("SELECT 1 FROM pipeline_requests WHERE group_id=$1 AND status='running' AND started_at>now()-interval '3 minutes' LIMIT 1",[group]);
          if(generating.rowCount)throw new Fault('request_busy',409,null,{message:'A reply is being generated. Wait for it to finish, then test again.'});
          let ms:number;
          try{ms=await probePipeline(target,12000,inference);}
          catch(error){
            await db.query('DELETE FROM pp_links WHERE group_id=$1',[group]);
            await db.query('COMMIT');
            if(error instanceof Fault){res.status(error.status).json({error:error.body()});return;}
            throw error;
          }
          await db.query('INSERT INTO pp_links(group_id,tested_at,inference_ms) VALUES ($1,now(),$2) ON CONFLICT(group_id) DO UPDATE SET tested_at=now(),inference_ms=excluded.inference_ms,connect_ms=NULL',[group,ms]);
        } else {
          if(!model)throw new Fault('invalid_input',400,'model',{message:'Select a deployed model to start a session.'});
          const target=modelTarget(model,workspaceModels(models,group,resources),resources);
          if(active && (active.configuration?.model??defaultModel)!==model)
            throw new Fault('invalid_state',409,null,{message:'End the current session before switching models.'});
          if(!target.api && !(await db.query("SELECT 1 FROM pp_links WHERE group_id=$1 AND inference_ms IS NOT NULL AND tested_at>now()-interval '10 minutes'",[group])).rowCount)
            throw new Fault('invalid_state',409,null,{message:'Run a successful pipeline test before starting a session.'});
          if(model===defaultModel){
            const health=await inference.request(target.endpoint,'/health',{signal:AbortSignal.timeout(4000)});
            if(!health.ok || (await health.json()).status!=='ok')throw new Fault('engine_unavailable',503);
          }else{
            await probePipeline(target.endpoint,30000,inference,target);
          }
          if(!active) await db.query('INSERT INTO pp_sessions(id,group_id,configuration) VALUES ($1,$2,$3)',[randomUUID(),group,{
            model,backend:target.api?'api':'pipeline',stages:target.api?[]:resources.stages.map(d=>d.id),
            ...(!target.api?{context:2048}:{}),
          }]);
        }
      }
      await db.query('COMMIT');res.sendStatus(204);
    } catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
  });
  router.post('/',async(req,res)=>{
    try{await runPipeline(pool,endpoint,req,res,inference,models);}
    catch(error){if(!res.headersSent)throw error;res.end(JSON.stringify({error:'Pipeline interrupted'})+'\n');}
  });
  return router;
}
