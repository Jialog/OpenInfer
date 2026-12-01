import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {Fault} from './protocol.js';

type Pending={socket:WebSocket;headers:(response:Response)=>void;fail:(error:Error)=>void;
  stream?:ReadableStreamDefaultController<Uint8Array>;clean:()=>void;started:boolean};

/** Route inference only to the authenticated device socket selected by the workspace.
 * The agent implements exactly two operations against its local llama-server. */
export class AgentInference {
  private sockets=new Map<string,WebSocket>();
  private pending=new Map<string,Pending>();
  attach(device:string,socket:WebSocket){
    this.sockets.set(device,socket);
    socket.once('close',()=>{
      if(this.sockets.get(device)===socket)this.sockets.delete(device);
      for(const task of this.pending.values())if(task.socket===socket)task.fail(new Error('Agent disconnected'));
    });
  }
  receive(socket:WebSocket,value:{type:string;id:string;status?:number;text?:string}){
    const task=this.pending.get(value.id);
    if(!task||task.socket!==socket)return;
    if(value.type==='inference.headers'&&!task.started&&Number.isInteger(value.status)&&value.status!>=200&&value.status!<600){
      task.started=true;task.headers(new Response(new ReadableStream<Uint8Array>({
        start(controller){task.stream=controller;},
      }),{status:value.status}));
    }else if(value.type==='inference.data'&&task.started&&typeof value.text==='string'){
      task.stream?.enqueue(new TextEncoder().encode(value.text));
    }else if(value.type==='inference.end'&&task.started){
      task.stream?.close();task.clean();
    }else task.fail(new Error('Inference stream interrupted'));
  }
  request(endpoint:string,path:string,options:RequestInit):Promise<Response>{
    if(!endpoint.startsWith('agent:'))return fetch(new URL(path,endpoint),options);
    const socket=this.sockets.get(endpoint.slice(6));
    if(!socket||socket.readyState!==WebSocket.OPEN)throw new Fault('engine_unavailable',503);
    const id=randomUUID(),signal=options.signal;
    return new Promise((resolve,reject)=>{
      const clean=()=>{this.pending.delete(id);signal?.removeEventListener('abort',abort);};
      const fail=(e:Error)=>{const task=this.pending.get(id);if(task?.started)task.stream?.error(e);else reject(e);clean();};
      const abort=()=>{if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'inference.cancel',id}));fail(new Error('Inference deadline elapsed'));};
      this.pending.set(id,{socket,headers:resolve,fail,started:false,clean});
      if(signal?.aborted){abort();return;}
      signal?.addEventListener('abort',abort,{once:true});
      socket.send(JSON.stringify({type:'inference.request',id,path,body:options.body?JSON.parse(String(options.body)):null}));
    });
  }
}
