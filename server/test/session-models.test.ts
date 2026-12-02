import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadSessionModels,workspaceModels} from '../src/session-models.ts';

test('loads an operator-configured loopback model endpoint', async () => {
  const dir = await mkdtemp(join(tmpdir(),'openinfer-models-'));
  const previous = process.env.OPENINFER_MODEL_CONFIG;
  try {
    const file = join(dir,'models.json');
    const model = {name:'Local API',model:'local-model',group:randomUUID(),baseUrl:'http://127.0.0.1:30004/v1'};
    await writeFile(file,JSON.stringify([model]));
    process.env.OPENINFER_MODEL_CONFIG=file;
    assert.deepEqual(loadSessionModels(),[model]);
  } finally {
    if(previous===undefined)delete process.env.OPENINFER_MODEL_CONFIG;
    else process.env.OPENINFER_MODEL_CONFIG=previous;
    await rm(dir,{recursive:true,force:true});
  }
});

test('local mock appears only when the workspace demo enables it', () => {
  const previous=process.env.OPENINFER_LOCAL_MOCK;
  const previousUrl=process.env.OPENINFER_LOCAL_MOCK_URL;
  const group=randomUUID();
  try {
    process.env.OPENINFER_LOCAL_MOCK='1';
    process.env.OPENINFER_LOCAL_MOCK_URL='http://127.0.0.1:30004/v1';
    const models=workspaceModels([],group,{stages:[]} as never);
    assert.deepEqual(models,[{name:'Local simulated API',model:'openinfer-local-mock',group,baseUrl:'http://127.0.0.1:30004/v1'}]);
    process.env.OPENINFER_LOCAL_MOCK='0';
    assert.deepEqual(workspaceModels([],group,{stages:[]} as never),[]);
  } finally {
    if(previous===undefined)delete process.env.OPENINFER_LOCAL_MOCK;else process.env.OPENINFER_LOCAL_MOCK=previous;
    if(previousUrl===undefined)delete process.env.OPENINFER_LOCAL_MOCK_URL;else process.env.OPENINFER_LOCAL_MOCK_URL=previousUrl;
  }
});
