import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMockApi} from '../src/mock-api.ts';

test('workspace mock passes the startup probe and streams an answer',async()=>{
  const server=createMockApi();
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const address=server.address();
    assert.ok(address && typeof address!=='string');
    const url=`http://127.0.0.1:${address.port}/v1/chat/completions`;
    const post=(stream:boolean)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model:'openinfer-local-mock',messages:[{role:'user',content:'Hello'}],stream,max_completion_tokens:stream?192:1})});
    const probe=await post(false);
    assert.equal(probe.status,200);
    const data=await probe.json() as {usage:{completion_tokens:number};choices:unknown[]};
    assert.equal(data.usage.completion_tokens,1);
    assert.equal(data.choices.length,1);
    const reply=await post(true);
    assert.equal(reply.status,200);
    const events=await reply.text();
    assert.match(events,/simulated reply/);
    assert.match(events,/data: \[DONE\]/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
  }
});
