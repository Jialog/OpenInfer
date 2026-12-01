import {readFileSync} from 'node:fs';
import {z} from 'zod';
import {Fault} from './protocol.js';
import {readDevicePool, requirePipeline} from './device-pool.js';

export const defaultModel = 'Qwen2.5-1.5B-Instruct';
const entry = z.object({
  name: z.string().min(1), model: z.string().min(1), group: z.uuid(),
  baseUrl: z.url({protocol: /^https?$/}), apiKeyEnv: z.string().min(1).optional(),
  stages: z.tuple([z.uuid(), z.uuid()]).optional(),
}).strict();
export type ModelEntry = z.infer<typeof entry>;
type Resources = Awaited<ReturnType<typeof readDevicePool>>;

export function loadSessionModels(): ModelEntry[] {
  const path = process.env.OPENINFER_MODEL_CONFIG;
  if (!path) return [];
  const models = z.array(entry).parse(JSON.parse(readFileSync(path,'utf8')));
  const names = new Set<string>();
  for (const model of models) {
    const key = model.group + '/' + model.name;
    if (names.has(key) || model.name === defaultModel) throw new Error('Duplicate session model');
    names.add(key);
  }
  return models;
}

export function workspaceModels(models: ModelEntry[], group: string, resources: Resources) {
  return models.filter(m => m.group === group && (!m.stages ||
    m.stages.every((id, index) => resources.stages[index]?.id === id)));
}

export function modelTarget(name: string, entries: ModelEntry[], resources: Resources) {
  if (name === defaultModel) return {endpoint: requirePipeline(resources), path:'/v1/chat/completions',
    alias:'openinfer-pp', api:false, headers:{'content-type':'application/json'} as Record<string,string>};
  const entry = entries.find(m => m.name === name);
  if (!entry) throw new Fault('invalid_input',400,'model',{message:'This model is unavailable in this workspace.'});
  if (entry.stages) requirePipeline(resources);
  const headers: Record<string,string> = {'content-type':'application/json'};
  if (entry.apiKeyEnv) {
    const key = process.env[entry.apiKeyEnv];
    if (!key) throw new Fault('engine_unavailable',503,null,{message:'The API credential is missing on the server.'});
    headers.authorization = 'Bearer ' + key;
  }
  return {endpoint:entry.baseUrl.replace(/\/?$/, '/'), path:'chat/completions', alias:entry.model,
    api:!entry.stages, headers};
}
