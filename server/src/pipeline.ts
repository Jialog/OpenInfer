import {AgentInference} from './agent-inference.js';
import {randomUUID} from 'node:crypto';
import {inferenceLines} from './inference-lines.js';
import type {Request, Response} from 'express';
import type {Pool} from 'pg';
import {z} from 'zod';
import {defaultModel,modelTarget,workspaceModels,type ModelEntry} from './session-models.js';
import {readDevicePool} from './device-pool.js';
import {Fault, parse} from './protocol.js';

export async function runPipeline(pool: Pool, endpoint: string, req: Request, res: Response,inference:AgentInference,models:ModelEntry[]=[]) {
  const body = parse(z.object({
    session_id:z.uuid(),
    prompt:z.string().trim().max(4000),
    pdf_id:z.uuid().optional(),
    conversation_id:z.string().uuid().optional(),
  }).strict().refine(input=>input.prompt.length>0||!!input.pdf_id), req.body);
  const group=req.auth!.group_id;
  const id=randomUUID();
  const conversation=body.conversation_id??id;
  const sessionId=body.session_id;
  let target:ReturnType<typeof modelTarget>;
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    // Use the same group lock as start/end so admission and session closure cannot race.
    await db.query('SELECT id FROM groups WHERE id=$1 FOR UPDATE',[group]);
    const active=await db.query('SELECT configuration FROM pp_sessions WHERE id=$1 AND group_id=$2 AND ended_at IS NULL',[sessionId,group]);
    if(!active.rowCount)throw new Fault('invalid_state',409,null,{message:'Start or open an active inference session before sending a message.'});
    const resources=await readDevicePool(db,group,endpoint);
    target=modelTarget(active.rows[0].configuration?.model??defaultModel,workspaceModels(models,group,resources),resources);
    if(body.pdf_id){
      const pdf=await db.query("SELECT 1 FROM files WHERE group_id=$1 AND id=$2 AND content_type='application/pdf'",[group,body.pdf_id]);
      if(!pdf.rowCount)throw new Fault('not_found',404);
    }
    if(body.conversation_id){
      const owner=await db.query('SELECT 1 FROM pp_conversations WHERE id=$1 AND group_id=$2 AND session_id=$3',[conversation,group,sessionId]);
      if(!owner.rowCount)throw new Fault('not_found',404);
    }else{
      await db.query('INSERT INTO pp_conversations VALUES ($1,$2,$3)',[conversation,group,sessionId]);
    }
    await db.query("UPDATE pipeline_requests SET status='failed',error='Reply interrupted',completed_at=now() WHERE session_id=$1 AND status='running' AND started_at<now()-interval '3 minutes'",[sessionId]);
    const busy=await db.query("SELECT 1 FROM pipeline_requests WHERE session_id=$1 AND status='running' LIMIT 1",[sessionId]);
    if(busy.rowCount)throw new Fault('request_busy',409);
    await db.query("INSERT INTO pipeline_requests (id,group_id,conversation_id,prompt,answer,model,session_id,pdf_id,status,started_at,completed_at) VALUES ($1,$2,$3,$4,'',$5,$6,$7,CASE WHEN $4='' THEN 'completed' ELSE 'running' END,now(),CASE WHEN $4='' THEN now() END)",
      [id,group,conversation,body.prompt,target.alias,sessionId,body.pdf_id??null]);
    await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
  if(!body.prompt){
    res.type('application/x-ndjson').set('Cache-Control','no-store').end(
      JSON.stringify({conversation_id:conversation,turn_id:id})+'\n'+JSON.stringify({id})+'\n');
    return;
  }
  const controller=new AbortController();
  const disconnected=()=>{if(!res.writableFinished)controller.abort();};
  res.once('close',disconnected);
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(120000)]);
  let answer='';
  try {
    const past=await pool.query("SELECT prompt,answer FROM pipeline_requests WHERE group_id=$1 AND conversation_id=$2 AND status='completed' AND prompt<>'' ORDER BY coalesce(started_at,completed_at) DESC,id DESC LIMIT 128",[group,conversation]);
    const messages=past.rows.reverse().flatMap(turn=>[{role:'user',content:turn.prompt},{role:'assistant',content:turn.answer}]);
    messages.push({role:'user',content:body.prompt});
    let upstream:globalThis.Response;
    for (;;) {
      upstream=await inference.request(target.endpoint,target.path,{
        method:'POST',headers:target.headers,signal,
        body:JSON.stringify({model:target.alias,messages,...(target.api?{max_completion_tokens:192}:{max_tokens:192}),stream:true}),
      });
      if(upstream.ok && upstream.body) break;
      const detail=await upstream.text();
      if((upstream.status===400||upstream.status===413) && /context|too many tokens|exceed_context_size/i.test(detail)){
        if(messages.length===1) throw new Fault('invalid_input',400);
        messages.splice(0,2);
        continue;
      }
      throw new Fault('engine_unavailable',503);
    }
    res.type('application/x-ndjson').set('Cache-Control','no-store');
    res.write(JSON.stringify({conversation_id:conversation,turn_id:id})+'\n');
    for await(const line of inferenceLines(upstream.body)){
      if(!line.startsWith('data:'))continue;
      const data=line.slice(5).trim();
      if(data==='[DONE]'){
        if(!answer.trim())throw new Fault('engine_unavailable',503,null,{message:'The model returned no visible answer.'});
        await pool.query("UPDATE pipeline_requests SET answer=$2,status='completed',completed_at=now() WHERE id=$1",[id,answer]);
        res.end(JSON.stringify({id})+'\n');
        return;
      }
      const event=JSON.parse(data);
      if(event.error)break;
      const text=event.choices?.[0]?.delta?.content;
      if(text){answer+=text;res.write(JSON.stringify({text})+'\n');}
    }
    throw new Fault('engine_unavailable',503);
  } catch(error){
    await pool.query("UPDATE pipeline_requests SET answer=$2,status='failed',error=$3,completed_at=now() WHERE id=$1",[id,answer,controller.signal.aborted?'Reply disconnected':'Reply interrupted']);
    throw error;
  } finally {
    res.off('close',disconnected);
    controller.abort();
  }
}
