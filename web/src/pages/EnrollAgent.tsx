import {useState, type FormEvent} from 'react';
import {ArrowRight, Check, ChevronDown, Copy, Download, Plus, Terminal} from 'lucide-react';
import type {Enrollment} from '@/api/types';
import type {ApiClient} from '@/api/client';

export function EnrollAgent({client}: {client: ApiClient}) {
  const [name, setName] = useState('');
  const [issued, setIssued] = useState<Enrollment | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [role, setRole] = useState('worker');
  const [copied, setCopied] = useState('');
  const [visible, setVisible] = useState(false);
  const flags = role === 'worker' ? '--port 50052' : '--port 30003 --peer WORKER_IP:50052';
  const command = [
    'python3 -m venv .venv',
    '.venv/bin/pip install websockets==15.0.1',
    '.venv/bin/python openinfer-agent.py ' + String.fromCharCode(92),
    '  --origin ' + location.origin + ' ' + String.fromCharCode(92),
    '  --role ' + role + ' ' + flags,
  ].join('\n');

  async function issue(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      setIssued(await client.post<Enrollment>('/enrollment-tokens', {device_name: name.trim()}));
      setVisible(false);
      setCopied('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create token.');
    } finally {
      setPending(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setError('');
    } catch {
      setVisible(true);
      setError('Clipboard unavailable. Select the text to copy it.');
    }
  }

  return <details className="enroll-panel">
    <summary><span className="enroll-icon"><Plus size={18}/></span>Add a device<ChevronDown size={16}/></summary>
    <div className="enroll-body">
      {!issued ? <form onSubmit={issue}>
        <label htmlFor="enroll-name">Device name</label>
        <div className="enroll-row"><input id="enroll-name" placeholder="e.g. Lab GPU" maxLength={80} required value={name} onChange={e => setName(e.target.value)}/>
          <button className="oi-button" disabled={pending || !name.trim()}>{pending ? 'Creating…' : 'Create token'}<ArrowRight size={15}/></button>
        </div>
      </form> : <>
        <div className="enroll-heading"><div><h3>Pair {issued.device_name}</h3><small>Token expires {new Date(issued.expires_at).toLocaleString()}</small></div>
          <button className="enroll-link" onClick={() => {setIssued(null); setName(''); setError('');}}>Add another</button></div>
        <div className="enroll-token"><button title={visible ? 'Hide token' : 'Show token'} aria-label={visible ? 'Hide token' : 'Show token'} onClick={() => setVisible(!visible)}>{visible ? issued.token : '•••• •••• •••• ••••'}</button>
          <button className="oi-control" onClick={() => void copy(issued.token!)}>{copied === issued.token ? <Check size={14}/> : <Copy size={14}/>} {copied === issued.token ? 'Copied' : 'Copy token'}</button></div>
        <details className="enroll-guide"><summary><Terminal size={16}/>Agent setup<ChevronDown size={15}/></summary>
          <p>On the Linux GPU host, download the agent and run it as the user running llama.cpp. Paste the token when prompted.</p>
          <a href="/openinfer-agent.py" download><Download size={14}/> Download agent</a>
          <div className="enroll-roles" aria-label="Device role">{['worker', 'service'].map(r => <button key={r} aria-pressed={role === r} onClick={() => setRole(r)}>{r === 'worker' ? 'RPC worker' : 'Serving host'}</button>)}</div>
          {role === 'service' && <p>Replace WORKER_IP with the worker’s private address. Adjust the ports to match your deployment.</p>}
          <div className="enroll-terminal"><button onClick={() => void copy(command)} aria-label="Copy commands">{copied === command ? <Check size={16}/> : <Copy size={16}/>}</button><pre>{command}</pre></div>
          <small>Requires a running Qwen2.5-1.5B-Instruct Q4_K_M pipeline with model alias openinfer-pp. Keep the agent running.</small>
        </details>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </details>;
}
