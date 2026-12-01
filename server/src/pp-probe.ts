import {AgentInference} from './agent-inference.js';
import {Fault} from './protocol.js';

/** Exercise the loaded pipeline on its existing RPC connection. A fresh TCP
 * connection only exercises the worker's accept queue, which may be full. */
export async function probePipeline(endpoint:string, timeoutMs=12000,inference=new AgentInference(),target={path:'/v1/chat/completions',alias:'openinfer-pp',headers:{'content-type':'application/json'} as Record<string,string>,api:false}):Promise<number>{
  const started=performance.now();
  const signal=AbortSignal.timeout(timeoutMs);
  try{
    const response=await inference.request(endpoint,target.path,{
      method:'POST',signal,headers:target.headers,
      body:JSON.stringify({model:target.alias,messages:[{role:'user',content:'Hi'}],...(target.api?{max_completion_tokens:1}:{max_tokens:1,temperature:0,cache_prompt:false}),stream:false}),
    });
    if(response.status===429)throw new Fault('request_busy',409,null,{message:'The model is busy. Wait for the current reply, then test again.'});
    if(!response.ok)throw new Error('upstream');
    const data=await response.json();
    if(data.usage?.completion_tokens!==1||!data.choices?.length)throw new Error('missing token');
    return performance.now()-started;
  }catch(error){
    if(error instanceof Fault)throw error;
    if(signal.aborted)throw new Fault('deadline_exceeded',504,null,{message:'The pipeline did not return a token before the timeout. Retry when the model is idle.'});
    throw new Fault('engine_unavailable',503,null,{message:'The inference service could not generate a test token. Check the model and GPU worker, then retry.'});
  }
}
