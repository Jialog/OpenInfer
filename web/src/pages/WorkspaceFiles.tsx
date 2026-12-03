import {useEffect,useState,type ChangeEvent} from 'react';
import {Download,FileText,Upload} from 'lucide-react';
import type {ApiClient} from '@/api/client';
import type {PromptFile} from '@/api/types';

type Document = PromptFile & {object_key:string};
type Library = {storage:'bucket'|'memory';files:Document[]};
export function WorkspaceFiles({client}:{client:ApiClient}) {
  const [library,setLibrary]=useState<Library|null>(null);
  const [working,setWorking]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let current=true;
    client.get<Library>('/documents').then(result=>{if(current)setLibrary(result);})
      .catch(()=>{if(current)setError('Could not load the file list.');});
    return ()=>{current=false;};
  },[client,revision]);

  async function upload(event:ChangeEvent<HTMLInputElement>){
    const file=event.target.files?.[0];
    event.target.value='';
    if(!file)return;
    setNotice('');setError('');
    if(!/\.pdf$/i.test(file.name)||file.size>10*1024*1024){
      setError('Choose a PDF up to 10 MiB.');return;
    }
    setWorking(true);
    try{
      await client.upload('/documents',file);
      setNotice('Uploaded '+file.name);
      setRevision(n=>n+1);
    }catch(e){setError(e instanceof Error?e.message:'Upload failed.');}
    finally{setWorking(false);}
  }

  return <><p className="oi-label">Personal workspace</p><h1>Files</h1>
    <section className="oi-panel"><h2>PDF library</h2>
      <p>Upload a PDF to share with this workspace. Maximum 10 MiB per file.</p>
      <label className="oi-button pdf-upload"><Upload size={16}/>{working?'Uploading…':'Upload PDF'}
        <input type="file" aria-label="Upload PDF" accept=".pdf,application/pdf" disabled={working} onChange={upload}/></label>
      {error&&<p role="alert">{error} <button className="oi-control" onClick={()=>{setError('');setRevision(n=>n+1);}}>Refresh list</button></p>}
      {notice&&<p role="status">{notice}</p>}
      {library?.storage==='memory'&&<p>Temporary storage · files expire on server restart.</p>}
      {library?.files.map(file=><article className="pdf-row" key={file.id}><FileText size={21}/>
        <div><strong>{file.name}</strong><small>{Math.ceil(file.size_bytes/1024)} KiB · {file.object_key}</small></div>
        <a href={'/api/v1/files/'+file.id+'/content'} download={file.name} aria-label={'Download '+file.name}><Download size={18}/></a></article>)}
      {library?.files.length===0&&<p>No PDFs uploaded yet.</p>}
    </section></>;
}
