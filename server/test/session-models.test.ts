import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadSessionModels} from '../src/session-models.ts';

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
