import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createMockApi} from './mock-api.ts';

const root=fileURLToPath(new URL('../..',import.meta.url));
const mock=createMockApi();
mock.listen(0,'127.0.0.1',()=>{
  const address=mock.address();
  if (!address || typeof address==='string') throw new Error('Mock API has no TCP port');
  const url=`http://127.0.0.1:${address.port}/v1`;
  console.info(`Local simulated API: ${url}`);
  const child=spawn('npm',['run','demo'],{
    cwd:root,stdio:'inherit',env:{...process.env,VITE_OPENINFER_PP:'1',OPENINFER_LOCAL_MOCK:'1',OPENINFER_LOCAL_MOCK_URL:url},
  });
  child.on('error',error=>{console.error(error);mock.close();process.exitCode=1;});
  child.on('exit',(code,signal)=>{mock.close();process.exitCode=code??(signal?1:0);});
  process.on('SIGINT',()=>child.kill('SIGINT'));
  process.on('SIGTERM',()=>child.kill('SIGTERM'));
});
