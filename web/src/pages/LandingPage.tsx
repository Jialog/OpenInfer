import {ArrowRight, ArrowUpRight, Cpu, Layers3, Network, Database} from 'lucide-react';
import './openinfer.css';

export function Brand(){
  return <a className="oi-brand" href="/"><Layers3 aria-hidden size={25}/>OpenInfer</a>;
}

export function LandingPage(){
  return <main className="oi-site">
    <header className="oi-nav"><Brand/><a href="/login">Sign in <ArrowUpRight size={15}/></a></header>
    <section className="oi-hero">
      <div><p className="oi-label">Collaborative inference</p>
        <h1>Your GPUs.<br/>One <em>conversation.</em></h1>
        <p className="oi-intro">Bring your devices into one workspace and chat with a model running across them.</p>
        <a className="oi-button" href="/app">Open workspace <ArrowRight size={17}/></a>
      </div>
      <figure className="pool-diagram" aria-label="OpenInfer coordinates two GPU stages to generate each token of a shared reply">
        <div className="pool-hub"><Layers3/> OpenInfer</div>
        <div className="pool-branches" aria-hidden="true"/>
        <div className="pool-nodes">{['Early layers','Final layers'].map((label,i)=><div key={label} className={'pool-gpu gpu-'+i}><Cpu size={32}/><strong>GPU {i+1}</strong><small>{label}</small></div>)}<div className="pool-transfer" aria-hidden="true"><i/></div></div>
        <figcaption>Two GPU stages compute each new token.</figcaption>
      </figure>
    </section>
    <section className="oi-overview"><h2>How a request runs</h2><div className="oi-columns">
      <article><Cpu/><h3>Connect the devices</h3><p>Each agent reports its GPU and memory. Choose the two machines that will serve your session.</p></article>
      <article><Network/><h3>Check the link</h3><p>Generate a test token through both GPU stages before starting a conversation.</p></article>
      <article><Database/><h3>Trace the result</h3><p>Watch the answer stream in, then reopen the conversation to see your prompt and the saved reply.</p></article>
    </div></section>
  </main>;
}
