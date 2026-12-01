import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {createDatabase} from './postgres.ts';
import {workspaceRouter} from '../src/pp-workspace.ts';
import {ControlPlane} from '../src/control.ts';
import {fixtureCatalog,inventory} from './fixtures.ts';
import {randomBytes} from 'node:crypto';
import {type Pool} from 'pg';
import {Fault} from '../src/protocol.ts';
import {probePipeline} from '../src/pp-probe.ts';

async function enrollPair(pool:Pool,group:string,connected:boolean,bindLocal=true){
  const user={user_id:randomUUID(),group_id:group},plane=new ControlPlane(pool,undefined,fixtureCatalog());
  await pool.query('INSERT INTO users(id,email,password_hash) VALUES ($1,$2,$3)',[user.user_id,user.user_id+'@example.invalid','test']);
  await pool.query('INSERT INTO memberships VALUES($1,$2)',[group,user.user_id]);
  const ids=[];
  for(const role of ['service','worker']){
    const token=await plane.enrollment(user,role),key=randomBytes(32).toString('base64url'),boot=randomUUID();
    const probe={...inventory('helper'),pipeline:role==='service'?{role,peer:'192.0.2.2',port:50052}:{role,addresses:['192.0.2.2'],port:50052}};
    const d=await plane.enroll({enrollment_token:token.token,credential:key,agent_boot_id:boot,inventory:probe});
    const connection=await plane.openDevice(d.device_id,key,()=>{});
    await plane.handleDevice(d.device_id,connection,'reconcile',{agent_boot_id:boot,inventory:probe,instances:[],commands:[],requests:[]});
    ids.push(d.device_id);
  }
  if(bindLocal)await pool.query('INSERT INTO pp_deployments(group_id,first_device,second_device) VALUES ($1,$2,$3)',[group,...ids]);
  await pool.query('UPDATE devices SET pp_connected=$2 WHERE group_id=$1',[group,connected]);
  return ids;
}

test('pipeline test verifies generation, invalidates stale passes, and recovers',async()=>{
  const db=await createDatabase();
  const group=randomUUID();
  let calls=0, status=200, tokens=1;
  const engine=createServer(async(req,res)=>{
    calls++;
    let body='';
    for await(const part of req)body+=part;
    assert.equal(req.url,'/v1/chat/completions');
    assert.equal(JSON.parse(body).max_tokens,1);
    res.writeHead(status,{'content-type':'application/json'});
    res.end(JSON.stringify({usage:{completion_tokens:tokens},choices:[{}]}));
  });
  const listen=async(server:ReturnType<typeof createServer>)=>{
    await new Promise<void>(ok=>server.listen(0,'127.0.0.1',ok));
    return 'http://127.0.0.1:'+(server.address() as AddressInfo).port;
  };
  const endpoint=await listen(engine);
  const app=express();app.use(express.json());
  app.use((req,_res,next)=>{req.auth={group_id:group} as NonNullable<typeof req.auth>;next();});
  app.use(workspaceRouter(db.pool,endpoint));
  app.use(((e:Fault,_req,res,_next)=>res.status(e.status??500).json({error:e.body()})) as express.ErrorRequestHandler);
  const api=createServer(app);
  const url=await listen(api);
  const check=()=>fetch(url+'/actions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'test'})});
  try{
    await db.pool.query('INSERT INTO groups(id) VALUES ($1)',[group]);
    const ids=await enrollPair(db.pool,group,true);
    assert.equal((await check()).status,204);
    assert.equal((await check()).status,204);
    assert.equal(calls,2);
    status=503;
    assert.equal((await check()).status,503);
    assert.equal((await db.pool.query('SELECT * FROM pp_links')).rowCount,0);
    status=429;assert.equal((await check()).status,409);
    status=200;tokens=0;assert.equal((await check()).status,503);
    tokens=1;assert.equal((await check()).status,204);
    await db.pool.query("UPDATE devices SET heartbeat_deadline_at=now()-interval '1 minute' WHERE id=$1",[ids[1]]);
    const before=calls;assert.equal((await check()).status,409);assert.equal(calls,before);
  }finally{api.close();engine.close();await db.close();}
});

test('an unresponsive inference endpoint has a bounded timeout',async()=>{
  const server=createServer(()=>{});
  await new Promise<void>(ok=>server.listen(0,'127.0.0.1',ok));
  try{
    await assert.rejects(probePipeline('http://127.0.0.1:'+(server.address() as AddressInfo).port,50),{code:'deadline_exceeded',status:504});
  }finally{server.closeAllConnections();server.close();}
});

test('session admission, multiple chats, busy closure and archived isolation',async()=>{
  const db=await createDatabase(),group=randomUUID();
  const engine=createServer((req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/health')res.end('{"status":"ok"}');
    else res.end('data: {"choices":[{"delta":{"content":"hello"}}]}\n\ndata: [DONE]\n\n');
  });
  const listen=async(server:ReturnType<typeof createServer>)=>{
    await new Promise<void>(ok=>server.listen(0,'127.0.0.1',ok));
    return 'http://127.0.0.1:'+(server.address() as AddressInfo).port;
  };
  const endpoint=await listen(engine);
  const app=express();app.use(express.json());
  app.use((req,_res,next)=>{req.auth={group_id:group,user_id:randomUUID()};next();});
  app.use(workspaceRouter(db.pool,endpoint));
  app.use(((e:Fault,_req,res,_next)=>res.status(e.status??500).json({error:e.message})) as express.ErrorRequestHandler);
  const api=createServer(app),url=await listen(api);
  const post=(path:string,body:unknown)=>fetch(url+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const snapshot=async()=>await (await fetch(url)).json();
  const start=()=>post('/actions',{action:'start',model:'Qwen2.5-1.5B-Instruct'});
  try{
    await db.pool.query('INSERT INTO groups(id) VALUES ($1)',[group]);
    assert.equal((await snapshot()).phase,'awaiting_devices');
    assert.equal((await post('/',{prompt:'hello'})).status,400);
    const ids=await enrollPair(db.pool,group,false);
    assert.equal((await snapshot()).phase,'connect_devices');
    for(const device of ids)assert.equal((await post('/actions',{action:'connect',device})).status,204);
    assert.equal((await snapshot()).phase,'test_pipeline');assert.equal((await start()).status,409);
    await db.pool.query('INSERT INTO pp_links(group_id,tested_at,inference_ms) VALUES ($1,now(),20)',[group]);
    assert.equal((await snapshot()).phase,'select_model');
    assert.equal((await post('/actions',{action:'start'})).status,400);
    assert.equal((await start()).status,204);
    const active=await snapshot(),sid=active.session.id;
    assert.equal(active.phase,'active');
    assert.equal((await post('/actions',{action:'disconnect',device:ids[0]})).status,409);
    async function turn(conversation_id?:string){
      const response=await post('/',{session_id:sid,prompt:'hello',conversation_id});
      assert.equal(response.status,200);
      return JSON.parse((await response.text()).split('\n')[0]).conversation_id;
    }
    const first=await turn();assert.notEqual(await turn(),first);assert.equal(await turn(first),first);
    const end=()=>post('/actions',{action:'end',session_id:sid});
    await db.pool.query("UPDATE pipeline_requests SET status='running' WHERE id=$1",[first]);
    assert.equal((await end()).status,409);
    await db.pool.query("UPDATE pipeline_requests SET status='completed' WHERE id=$1",[first]);
    assert.equal((await end()).status,204);assert.equal((await start()).status,204);
    const next=(await snapshot()).session.id;
    assert.notEqual(next,sid);
    assert.equal((await post('/',{session_id:sid,prompt:'old'})).status,409);
    assert.equal((await post('/',{session_id:next,conversation_id:first,prompt:'wrong session'})).status,404);
    assert.equal((await end()).status,409);
  }finally{api.close();engine.close();await db.close();}
});

test('a fresh workspace binds only its own enrolled service and worker', async () => {
  const db = await createDatabase();
  const group = randomUUID(), other = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = {group_id: group, user_id: randomUUID()};
    next();
  });
  app.use(workspaceRouter(db.pool, 'http://127.0.0.1:1'));
  app.use(((error: Fault, _req, res, _next) => res.status(error.status).json(error.body())) as express.ErrorRequestHandler);
  const api = createServer(app);
  try {
    await new Promise<void>(resolve => api.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + (api.address() as AddressInfo).port;
    await db.pool.query('INSERT INTO groups(id) VALUES ($1), ($2)', [group, other]);
    const [service, worker] = await enrollPair(db.pool, group, true, false);
    const [, foreignWorker] = await enrollPair(db.pool, other, true, false);
    const snapshot = await (await fetch(url)).json();
    assert.equal(snapshot.phase, 'awaiting_backend');
    assert.deepEqual(new Set(snapshot.devices.map((device: {id: string}) => device.id)), new Set([service, worker]));
    const bind = (first: string, second: string) => fetch(url + '/actions', {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({action: 'bind', first, second}),
    });
    assert.equal((await bind(service, foreignWorker)).status, 404);
    assert.equal((await bind(worker, service)).status, 409);
    assert.equal((await db.pool.query('SELECT * FROM pp_deployments')).rowCount, 0);
    assert.equal((await bind(service, worker)).status, 204);
    assert.equal((await (await fetch(url)).json()).phase, 'test_pipeline');
    const deployment = await db.pool.query('SELECT endpoint FROM pp_deployments WHERE group_id=$1', [group]);
    assert.equal(deployment.rows[0].endpoint, 'agent:' + service);
  } finally {
    api.close();
    await db.close();
  }
});

test('API sessions route without devices, keep credentials private and enforce workspace scope', async () => {
  const db = await createDatabase(), group = randomUUID();
  const received: {path?:string; auth?:string; model:string; stream:boolean}[] = [];
  const provider = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    const body = JSON.parse(data);
    received.push({path:req.url, auth:req.headers.authorization, model:body.model, stream:body.stream});
    res.end(body.stream ? 'data: {"choices":[{"delta":{"content":"four"}}]}\n\ndata: [DONE]\n\n' :
      '{"usage":{"completion_tokens":1},"choices":[{}]}');
  });
  const listen = async (server: ReturnType<typeof createServer>) => {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  };
  const baseUrl = await listen(provider) + '/prefix/v1';
  const entry = {group, baseUrl, name:'Demo API', model:'provider-id', apiKeyEnv:'OPENINFER_TEST_PROVIDER_KEY'};
  process.env.OPENINFER_TEST_PROVIDER_KEY = 'test-only';
  const app = express();
  app.use(express.json());
  app.use((req,_res,next) => {req.auth={group_id:group,user_id:randomUUID()};next();});
  app.use(workspaceRouter(db.pool,'',undefined,[entry,{...entry,group:randomUUID(),name:'Private API'}]));
  app.use(((e:Fault,_req,res,_next)=>res.status(e.status).json(e.body())) as express.ErrorRequestHandler);
  const api = createServer(app), url = await listen(api);
  const post = (path:string, body:unknown) => fetch(url+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  try {
    await db.pool.query('INSERT INTO groups(id) VALUES ($1)',[group]);
    const initial = await (await fetch(url)).text();
    assert.doesNotMatch(initial,/test-only|Private API|provider-id/);
    assert.equal((await post('/actions',{action:'start',model:'Private API'})).status,400);
    assert.equal((await post('/actions',{action:'start',model:entry.name})).status,204);
    const snapshot = await (await fetch(url)).json();
    assert.equal(snapshot.phase,'active');
    assert.equal(snapshot.session.configuration.backend,'api');
    const reply = await post('/',{session_id:snapshot.session.id,prompt:'hello'});
    assert.match(await reply.text(),/"text":"four"/);
    assert.deepEqual(received.map(r=>r.stream),[false,true]);
    for(const r of received) assert.deepEqual([r.path,r.auth,r.model],['/prefix/v1/chat/completions','Bearer test-only','provider-id']);
  } finally {
    delete process.env.OPENINFER_TEST_PROVIDER_KEY;
    api.close(); provider.close(); await db.close();
  }
});
