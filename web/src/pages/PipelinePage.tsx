import {WorkspaceFiles} from './WorkspaceFiles';
import {FileText,Paperclip} from 'lucide-react';
import {EnrollAgent} from './EnrollAgent';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowUp,Cpu,Layers3,LogOut,MemoryStick,Menu,MessageSquare,Network,Plus,Server,Activity} from 'lucide-react';
import {ApiError} from '@/api/errors';
import type {ApiClient} from '@/api/client';
import {Brand} from './LandingPage';

type Device={stage:number|null;name:string;pipeline:{role:'service'|'worker'}|null;id:string;hostname:string|null;gpu:string|null;memory_mib:number|null;online:boolean;connected:boolean};
type Pdf={id:string;name:string};
function pdfLink(id:string,name:string){return <a className="chat-pdf" href={'/api/v1/files/'+id+'/content'} download={name}><FileText size={16}/>{name}</a>}
function shortConversationTitle(title:string){const text=title.replace(/\s+/g,' ').trim();return text.length>25?text.slice(0,25).trimEnd()+'…':text}
type Turn={pdf_id?:string;pdf_name?:string;session_id:string|null;id:string;conversation_id:string;prompt:string;answer:string;status:string;error:string|null};
type Session={id:string;started_at:string;ended_at:string|null;configuration:{model:string;backend?:string}|null};
type Snapshot={phase:'awaiting_backend'|'awaiting_devices'|'connect_devices'|'test_pipeline'|'select_model'|'active'|'device_unavailable';sessions:Session[];models:string[];apiModels?:string[];devices:Device[];link:{tested_at:string;inference_ms:number}|null;session:{id:string}|null;history:Turn[]};
type LiveTurn={pdf:Pdf|null;conversation:string;id:string;prompt:string;answer:string};


export function PipelinePage({csrf,client,onLogout,email}:{csrf:string;client:ApiClient;onLogout:()=>Promise<void>;email:string}){
  const [path,setPath]=useState(location.pathname);
  const [chosenModel,setChosenModel]=useState('');
  const [first,setFirst]=useState('');
  const [second,setSecond]=useState('');
  const [drawer,setDrawer]=useState(false);
  const [state,setState]=useState<Snapshot|null>(null);
  const [pdf,setPdf]=useState<Pdf|null>(null);
  const [uploading,setUploading]=useState(false);
  const uploadVersion=useRef(0);
  const [draft,setDraft]=useState('');
  const [live,setLive]=useState<LiveTurn|null>(null);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const [deviceNotice,setDeviceNotice]=useState('');
  const [refreshFailed,setRefreshFailed]=useState(false);
  const [testing,setTesting]=useState(false);
  const [phase,setPhase]=useState('');
  const bottom=useRef<HTMLDivElement>(null);
  const fetchNumber=useRef(0);
  const refresh=useCallback(async()=>{
    const n=++fetchNumber.current;
    const data=await client.get<Snapshot>('/pipeline');
    if(n===fetchNumber.current){setState(data);setRefreshFailed(false);}
    return data;
  },[client]);
  useEffect(()=>{
    const load=()=>void refresh().catch(()=>setRefreshFailed(true));
    load();const timer=setInterval(load,8000);
    const pop=()=>{setPath(location.pathname);setDrawer(false);setDraft('');setPdf(null);uploadVersion.current++;setUploading(false);setError('');};
    window.addEventListener('popstate',pop);
    return ()=>{clearInterval(timer);window.removeEventListener('popstate',pop);fetchNumber.current++;};
  },[refresh]);
  function go(next:string){
    if(location.pathname!==next)history.pushState(null,'',next);
    setPath(next);setDrawer(false);setDeviceNotice('');setDraft('');setPdf(null);uploadVersion.current++;setUploading(false);setError('');
  }
  const view=path.split('/')[2];
  const chat=view==='chats'||!view;
  const selected=view==='chats'?path.split('/')[3]:undefined;
  const threads=new Map<string,string>();
  const selectedTurn=state?.history.find(turn=>turn.conversation_id===selected);
  const currentSession=view==='sessions'&&path.split('/')[3]?path.split('/')[3]:selectedTurn?selectedTurn.session_id:state?.session?.id;
  for(const turn of state?.history??[])if(turn.session_id===currentSession)threads.set(turn.conversation_id,turn.prompt||turn.pdf_name||'PDF');
  const configuration=state?.sessions?.find(s=>s.id===currentSession)?.configuration;
  const model=configuration?.model??'Qwen2.5-1.5B-Instruct';
  const api=configuration?.backend==='api';
  const apiModels=state?.apiModels??[];
  const selectedApi=apiModels.includes(chosenModel);
  const canChat=!!state?.session&&currentSession===state.session.id;
  const turns=(state?.history??[]).filter(t=>t.conversation_id===selected&&t.id!==live?.id).reverse();
  const visibleLive=live && live.conversation===(selected??'');
  useEffect(()=>{if(visibleLive)bottom.current?.scrollIntoView({block:'nearest'});},[visibleLive,live?.answer]);
  const stages=(state?.devices??[]).filter(d=>d.stage).sort((a,b)=>a.stage!-b.stage!);
  const stageNames=stages.map(d=>d.name).join(' → ');
  const command=(action:string,device?:string)=>client.post('/pipeline/actions',{action,device,...(action==='bind'?{first,second}:{}),model:action==='start'?chosenModel:undefined,session_id:action==='end'?state?.session?.id:undefined});
  async function deviceAction(action:string,device?:string){
    setWorking(true);setTesting(action==='test');setDeviceNotice('');setError('');
    try{
      await command(action,device);
      if(action==='start'){setChosenModel('');go('/app');}
      setDeviceNotice(action==='test'?'Both GPU stages generated a test token.':'Device settings saved.');
    }catch(e){
      setError(e instanceof ApiError?(e.outcomeUnknown?'No confirmation received. Check the refreshed device state before retrying.':e.message):'The action could not be confirmed.');
    }finally{
      await refresh().catch(()=>setRefreshFailed(true));
      setWorking(false);setTesting(false);
    }
  }
  const ready=state?.phase==='active';
  async function attach(file:File){
    if(!/\.pdf$/i.test(file.name)||file.size>10*1024*1024){setError('Choose a PDF up to 10 MiB.');return;}
    const version=++uploadVersion.current;
    setUploading(true);setError('');
    try{
      const result=await client.upload<{file:Pdf}>('/documents',file);
      if(version===uploadVersion.current)setPdf(result.file);
    }catch(e){if(version===uploadVersion.current)setError(e instanceof Error?e.message:'PDF upload failed.');}
    finally{if(version===uploadVersion.current)setUploading(false);}
  }
  async function send(){
    if(working||uploading||!state?.session||!canChat||!ready||(!draft.trim()&&!pdf))return;
    const prompt=draft.trim();
    setWorking(true);setError('');setPhase('Connecting to model…');
    try{
      const response=await fetch('/api/v1/pipeline',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
        body:JSON.stringify({prompt,pdf_id:pdf?.id,conversation_id:selected,session_id:state.session.id})});
      if(!response.ok||!response.body){
        const result=await response.json().catch(()=>null);
        throw new Error(result?.error?.message??'The model could not start this reply.');
      }
      setDraft('');setPdf(null);setPhase(prompt?'Generating…':'Saving attachment…');
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending='';
      for(;;){
        const {done,value}=await reader.read();
        if(done)throw new Error('The reply was interrupted.');
        const lines=(pending+value).split('\n');pending=lines.pop()!;
        for(const line of lines){
          const event=JSON.parse(line);
          if(event.error)throw new Error(event.error);
          if(event.turn_id){
            setLive({id:event.turn_id,conversation:event.conversation_id,prompt,pdf,answer:''});
            if(!selected)go('/app/chats/'+event.conversation_id);
          }
          if(event.text)setLive(previous=>previous?{...previous,answer:previous.answer+event.text}:null);
          if(event.id){await refresh();return;}
        }
      }
    }catch(e){setError(e instanceof Error?e.message:'Could not send the message.');await refresh().catch(()=>{});}
    finally{setLive(null);setWorking(false);setPhase('');}
  }
  return <main className="oi-work studio">
    <button className="studio-menu oi-control" onClick={()=>setDrawer(!drawer)} aria-expanded={drawer}><Menu size={18}/>Workspace</button>
    <aside className="studio-rail" data-open={drawer}><Brand/><button className="oi-button" disabled={working||!state?.session} onClick={()=>go('/app')}><Plus size={17}/>New chat</button>
      <nav>
        <button aria-current={view==='sessions'?'page':undefined} onClick={()=>go('/app/sessions')}><Server size={17}/>Sessions</button>
        <button aria-current={view==='devices'?'page':undefined} onClick={()=>go('/app/devices')}><Cpu size={17}/>Devices</button>
      <button aria-current={view==='models'?'page':undefined} onClick={()=>go('/app/models')}><Layers3 size={17}/>Models</button>
      <button aria-current={view==='files'?'page':undefined} onClick={()=>go('/app/files')}><FileText size={17}/>Files</button>
      </nav>
      <small>Conversations in session</small><div className="rail-history">{[...threads].map(([id,title])=><button key={id} title={title} aria-current={selected===id?'page':undefined} onClick={()=>go('/app/chats/'+id)}><MessageSquare size={15}/><span>{title}</span></button>)}</div>
      <footer><small>{email}</small><button onClick={()=>void onLogout()}><LogOut size={15}/>Sign out</button></footer></aside>
    <div className={'studio-content '+(chat?'chat-view':'')}>
      {refreshFailed&&<p role="status">Workspace status could not be refreshed. Showing the last known state. <button className="oi-control" onClick={()=>void refresh().catch(()=>setRefreshFailed(true))}>Refresh</button></p>}
      {error&&<p role="alert" className="chat-error">{error}</p>}
      {view==='files'?<WorkspaceFiles client={client}/>:chat?<>
        <div className="chat-flow">{!selected&&!live&&<div className="chat-empty"><Layers3 size={32}/><h1>What’s on your mind?</h1>
          {!state?<p className="oi-muted">Loading workspace…</p>:state.session&&ready?<p className="chat-current-model"><span className="session-status-dot" aria-hidden="true"/>Current model: {model}</p>:
            <><p className="chat-no-model"><span className="session-status-dot" aria-hidden="true"/>No model running</p>
            <button className="oi-button chat-sessions-button" onClick={()=>go('/app/sessions')}>Go to sessions</button></>}
        </div>}
        {selected&&state&&!threads.has(selected)&&!visibleLive?<p>Conversation unavailable.</p>:null}
        {turns.map(t=><div key={t.id}><p className="user-message">{t.prompt}{t.pdf_id&&pdfLink(t.pdf_id,t.pdf_name??'PDF')}</p>{t.prompt&&<div className="model-message"><Layers3 size={18}/><p>{t.answer||t.error||(t.status==='running'?'Generating…':'Reply unavailable.')}</p></div>}</div>)}
        {visibleLive&&live&&<div><p className="user-message">{live.prompt}{live.pdf&&pdfLink(live.pdf.id,live.pdf.name)}</p>{live.prompt&&<div className="model-message"><Layers3 size={18}/><p>{live.answer||'Generating…'}</p></div>}</div>}<div ref={bottom}/></div>
        {canChat?<form className="composer" onSubmit={e=>{e.preventDefault();void send();}}><textarea aria-label="Message" placeholder="Message OpenInfer" maxLength={4000} rows={2} value={draft} disabled={!ready} onChange={e=>setDraft(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(ready)void send();}}}/>
          {pdf&&<p className="pdf-draft">{pdfLink(pdf.id,pdf.name)} <button type="button" aria-label="Remove PDF attachment" onClick={()=>setPdf(null)}>×</button></p>}
          <div><label className="attach-pdf" title="Attach PDF (up to 10 MiB)"><Paperclip size={18}/><input aria-label="Attach PDF" type="file" accept=".pdf,application/pdf" disabled={uploading||working||!ready} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void attach(file);}}/></label><small>{uploading?'Uploading PDF…':phase||(!state?'Loading…':ready?(api?'API session':'Two GPUs available'):'Device pool offline')}</small><button aria-label="Send message" disabled={working||uploading||!ready||(!draft.trim()&&!pdf)||(!!selected&&!threads.has(selected))}><ArrowUp size={20}/></button></div></form>:
          !selected&&!state?.session?<div className="composer composer-disabled"><textarea aria-label="Message" placeholder="Start a session to chat" rows={2} disabled/><div><small>{state?'No model running':'Loading workspace…'}</small><button aria-label="Send message" disabled><ArrowUp size={20}/></button></div></div>:
            <p className="oi-muted">Saved conversation · read only</p>}</>:
      <><h1>{view==='devices'?'Devices':view==='models'?'Models':'Inference sessions'}</h1>
      {view!=='devices'?<>
        {state?.session&&<section className="oi-panel"><p className={`session-status ${ready?'':'session-status-unavailable'}`}><span className="session-status-dot" aria-hidden="true"/>{ready?'Alive':'Unavailable'}</p><h2>{model}</h2>
          <div className="session-actions"><button className="oi-button session-action" onClick={()=>go('/app')}>New chat in session</button><button className="session-action session-end-button" disabled={working} onClick={()=>void deviceAction('end')}>End session</button></div></section>}
        {state&&!state.session&&<section className="oi-panel"><p className="session-status session-status-idle"><span className="session-status-dot" aria-hidden="true"/>No session running</p><h2>Start a session by choosing a model:</h2>
          <div className="session-model-picker"><select aria-label="Model" id="session-model" value={chosenModel} onChange={event=>setChosenModel(event.target.value)}>
            <option value="">Choose a model</option>{state.models?.map(m=><option key={m}>{m}</option>)}</select></div>
          {selectedApi||state.phase==='select_model'?<>
            <p>{selectedApi?'OpenAI-compatible API':stageNames}</p>
            <button className="oi-button session-action" disabled={working||!chosenModel} onClick={()=>void deviceAction('start')}>Start session</button></>:
            <><p>{state.phase==='test_pipeline'?'Test the pipeline before starting a GPU session.':'Connect and bind two devices to start a GPU session.'}</p>
            <button className="oi-button session-action" onClick={()=>go('/app/devices')}>{state.phase==='test_pipeline'?'Check devices':'Configure devices'}</button></>}

        </section>}
        {view==='models'&&state?.models?.map(name=><section key={name} className="oi-panel"><Layers3/><h2>{name}</h2><p>{apiModels.includes(name)?'OpenAI-compatible API':'Two-GPU pipeline · 2,048-token context'}</p></section>)}
        {state?.sessions?.length? <section className="oi-panel"><h2>Session history</h2>{state.sessions.map(session=><details key={session.id} open={session.id===path.split('/')[3]||undefined}><summary>{new Date(session.started_at).toLocaleString()} · {session.ended_at?'Ended':'Active'} · {session.id.slice(0,8)}</summary>
          <div className="session-conversations">{[...new Map(state.history.filter(t=>t.session_id===session.id).map(t=>[t.conversation_id,t.prompt||t.pdf_name||'PDF'])).entries()].map(([id,title])=><button key={id} className="session-conversation" title={title} onClick={()=>go('/app/chats/'+id)}>{shortConversationTitle(title)}</button>)}</div></details>)}</section>:null}
        {state?.history.some(t=>!t.session_id)&&<details className="oi-panel"><summary>Earlier conversations without a recorded session</summary><div className="session-conversations">{state.history.filter(t=>!t.session_id&&t.id===t.conversation_id).map(t=><button key={t.id} className="session-conversation" title={t.prompt} onClick={()=>go('/app/chats/'+t.conversation_id)}>{shortConversationTitle(t.prompt)}</button>)}</div></details>}
      </>:
      <><EnrollAgent client={client}/><div className="oi-grid">{state?.devices.map(d=><article key={d.id} className="oi-card hardware"><Server size={26}/><small><Activity size={13}/>{d.online?'Online':'Offline'} · {d.stage?'Stage '+d.stage:'Available device'}</small><strong>{d.name??d.hostname??d.id}</strong><p><Cpu/>{d.gpu??'Waiting for hardware report'}</p><p><MemoryStick/>{d.memory_mib?Math.round(d.memory_mib/1024)+' GiB':'Unknown memory'}</p>
      <button className="oi-control" disabled={working||!!state.session||(!d.online&&!d.connected)} onClick={()=>void deviceAction(d.connected?'disconnect':'connect',d.id)}>{d.connected?'Disconnect':'Connect'}</button></article>)}</div>
      {state&&!state.session&&state.devices.length>0&&<details className="oi-panel" open={state.phase==='awaiting_backend'||undefined}><summary>Assign pipeline stages</summary>
        <p>Choose the running llama-server and its RPC worker.</p>
        <label>Serving device <select value={first} onChange={e=>setFirst(e.target.value)}><option value="">Choose serving device</option>{state.devices.filter(d=>d.online&&d.pipeline?.role==='service').map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label> Worker <select value={second} onChange={e=>setSecond(e.target.value)}><option value="">Choose worker</option>{state.devices.filter(d=>d.online&&d.pipeline?.role==='worker').map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <button className="oi-control" disabled={working||!first||!second} onClick={()=>void deviceAction('bind')}>Use these devices</button></details>}
      <section className="oi-panel hardware"><h2><Network/>Pipeline test</h2><p>{stageNames}</p>{state?.link&&<p><Activity/>Last successful generation · {state.link.inference_ms.toFixed(0)} ms · {new Date(state.link.tested_at).toLocaleTimeString()}</p>}
      <button className="oi-control" disabled={working||stages.length!==2||!stages.every(d=>d.connected&&d.online)} onClick={()=>void deviceAction('test')}>{testing?'Testing…':'Test pipeline'}</button>{deviceNotice&&<p role="status">{deviceNotice}</p>}</section>
      <button className="oi-button" onClick={()=>go('/app/sessions')}>{state?.session?'Manage inference session':'Configure inference session'}</button></>}</>}
    </div></main>;
}
