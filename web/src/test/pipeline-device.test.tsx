import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {ApiClient} from '@/api/client';
import {ApiError,networkError} from '@/api/errors';
import {LandingPage} from '@/pages/LandingPage';
import {PipelinePage} from '@/pages/PipelinePage';

const snapshot={devices:['vgpu','vgpu12'].map((id,i)=>({id,stage:i+1,online:true,connected:true})),history:[],session:null,link:null};
function setup(){
  const client=new ApiClient({csrfToken:()=>null,onUnauthorized:()=>{}});
  const read=vi.spyOn(client,'get').mockResolvedValue(snapshot);
  const post=vi.spyOn(client,'post');
  render(<PipelinePage csrf="test" client={client} email="demo@example.org" onLogout={async()=>{}}/>);
  return {read,post};
}
beforeEach(()=>history.replaceState(null,'','/app/devices'));

it('keeps the explanation below the homepage GPU diagram',()=>{
  render(<LandingPage/>);
  for(const name of ['How a request runs','Connect the devices','Check the link','Trace the result'])expect(screen.getByRole('heading',{name})).toBeVisible();
});

it('shows the signed-in account and a sign-out action on the landing page',async()=>{
  const signOut=vi.fn().mockResolvedValue(undefined);
  render(<LandingPage email="demo@example.org" onSignOut={signOut}/>);
  expect(screen.getByText('demo@example.org')).toBeVisible();
  expect(screen.queryByRole('link',{name:'Sign in'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Sign out'}));
  await waitFor(()=>expect(signOut).toHaveBeenCalledOnce());
});

it('does not show sign-in before account restoration finishes',()=>{
  render(<LandingPage email={undefined}/>);
  expect(screen.getByText('Checking account…')).toBeVisible();
  expect(screen.queryByRole('link',{name:'Sign in'})).toBeNull();
});

it('shows the server reason, allows retry and clears the error after success',async()=>{
  const {post}=setup();
  const reason='A reply is being generated. Wait for it to finish, then test again.';
  post.mockRejectedValueOnce(new ApiError(409,{code:'request_busy',message:reason,field:null,phase:null,device_id:null,retryable:true})).mockResolvedValueOnce(undefined);
  await screen.findByText('vgpu12');
  fireEvent.click(screen.getByRole('button',{name:'Test pipeline'}));
  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  fireEvent.click(screen.getByRole('button',{name:'Test pipeline'}));
  expect(await screen.findByText('Both GPU stages generated a test token.')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('distinguishes a committed test from a failed snapshot refresh',async()=>{
  const {post,read}=setup();post.mockResolvedValue(undefined);
  await screen.findByText('vgpu12');read.mockRejectedValueOnce(networkError('unreachable'));
  fireEvent.click(screen.getByRole('button',{name:'Test pipeline'}));
  expect(await screen.findByText(/Showing the last known state/)).toBeVisible();
  expect(screen.getByText('Both GPU stages generated a test token.')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
  await screen.findByText('vgpu12');
});

it('requires explicit model selection and start before enabling chat',async()=>{
  history.replaceState(null,'','/app');
  const client=new ApiClient({csrfToken:()=>null,onUnauthorized:()=>{}});
  vi.spyOn(client,'get').mockResolvedValue({...snapshot,phase:'select_model',models:['Qwen2.5-1.5B-Instruct'],sessions:[]});
  const post=vi.spyOn(client,'post').mockResolvedValue(undefined);
  render(<PipelinePage csrf="test" client={client} email="demo@example.org" onLogout={async()=>{}}/>);
  expect(screen.getByRole('textbox',{name:'Message'})).toBeDisabled();
  fireEvent.click(await screen.findByRole('button',{name:'Go to sessions'}));
  const start=await screen.findByRole('button',{name:'Start session'});
  expect(start).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Model'),{target:{value:'Qwen2.5-1.5B-Instruct'}});
  fireEvent.click(start);
  expect(post).toHaveBeenCalledWith('/pipeline/actions',expect.objectContaining({action:'start',model:'Qwen2.5-1.5B-Instruct'}));
});
