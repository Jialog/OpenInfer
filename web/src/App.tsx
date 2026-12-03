import {useCallback, useEffect, useMemo, useReducer, useRef, useState} from 'react';
import {ApiClient} from '@/api/client';
import {ApiError} from '@/api/errors';
import type {Identity} from '@/api/types';
import {AuthPage} from '@/pages/AuthPage';
import {LandingPage} from '@/pages/LandingPage';
import {PipelinePage} from '@/pages/PipelinePage';
import {useRoute} from '@/lib/route';
import {Workspace} from '@/pages/Workspace';
import {identityReducer, initialIdentity} from '@/state/identity';

export function App() {
  useRoute();
  const [identity, dispatch] = useReducer(identityReducer, initialIdentity);
  const csrf = useRef<string | null>(null);
  csrf.current = identity.status === 'signed_in' ? identity.identity.csrf_token : null;

  const client = useMemo(
    () => new ApiClient({csrfToken: () => csrf.current, onUnauthorized: () => dispatch({type: 'signed_out'})}),
    [],
  );

  // Whether new accounts are allowed, so that a closed control plane shows no registration form. If it cannot be
  // read, the form is shown and a refusal is reported when it is sent.
  const [registration, setRegistration] = useState<'open' | 'closed' | null>(null);
  useEffect(() => {
    client
      .get<{registration: 'open' | 'closed'}>('/auth/registration', {anonymous: true})
      .then((r) => setRegistration(r.registration))
      .catch(() => setRegistration(null));
  }, [client]);

  useEffect(() => {
    client
      .get<Identity>('/auth/me', {anonymous: true})
      .then((me) => dispatch({type: 'succeeded', identity: me}))
      .catch(() => dispatch({type: 'restore_failed'}));
  }, [client]);

  const authenticate = useCallback(
    async (mode: 'login' | 'register', email: string, password: string) => {
      dispatch({type: 'submit', email});
      try {
        const me = await client.post<Identity>(`/auth/${mode}`, {email, password}, {anonymous: true});
        dispatch({type: 'succeeded', identity: me});
      } catch (e) {
        dispatch({type: 'failed', error: (e as ApiError).body});
      }
    },
    [client],
  );

  const signOutFromLanding = useCallback(async () => {
    await client.post('/auth/logout', {});
    dispatch({type: 'signed_out'});
  }, [client]);

  const pp = import.meta.env.VITE_OPENINFER_PP === '1';
  const path=window.location.pathname;
  const appPath=path==='/app'||path.startsWith('/app/');
  useEffect(()=>{
    if(!pp)return;
    if(path==='/' && window.location.hash==='#/pipeline')window.location.replace('/app');
    if(appPath && identity.status==='signed_out')window.location.replace('/login?next='+encodeURIComponent(path));
    if(path==='/login' && identity.status==='signed_in'){
      const next=new URLSearchParams(window.location.search).get('next')??'';
      window.location.replace(/^\/app(?:\/[a-z0-9/-]*)?$/.test(next)?next:'/app');
    }
  },[pp,path,appPath,identity.status]);
  if (pp && path==='/' && ['', '#', '#/'].includes(window.location.hash))
    return <LandingPage email={identity.status==='signed_in'?identity.identity.email:identity.status==='signed_out'?null:undefined} onSignOut={signOutFromLanding}/>;
  if (pp && identity.status === 'signed_in' && appPath) return <PipelinePage email={identity.identity.email} csrf={identity.identity.csrf_token} client={client} onLogout={async()=>{await client.post('/auth/logout',{});dispatch({type:'signed_out'});window.location.assign('/');}}/>;
  if (identity.status === 'signed_in') {
    return (
      <Workspace
        key={identity.identity.user_id}
        identity={identity.identity}
        client={client}
        onSignedOut={() => dispatch({type: 'signed_out'})}
      />
    );
  }
  if (identity.status === 'submitting' && identity.restoring) {
    return <p className="flex min-h-svh items-center justify-center text-sm text-muted-foreground">Loading…</p>;
  }
  return (
    <div className={pp?'oi-auth':''}><AuthPage
      submitting={identity.status === 'submitting'}
      initialEmail={identity.email}
      error={identity.status === 'signed_out' ? identity.error : null}
      registrationClosed={registration === 'closed'}
      onSubmit={authenticate}
    /></div>
  );
}
