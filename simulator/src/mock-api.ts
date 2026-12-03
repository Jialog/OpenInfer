import {randomUUID} from 'node:crypto';
import {createServer, type Server} from 'node:http';

const MODEL = 'openinfer-local-mock';

/** An OpenAI-compatible response source for the local workspace demo. No model runs. */
export function createMockApi(): Server {
  return createServer(async (request, response) => {
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
      response.writeHead(404).end();
      return;
    }
    try {
      const parts: Buffer[] = [];
      let size = 0;
      for await (const part of request) {
        size += part.length;
        if (size > 64 * 1024) {response.writeHead(413).end();return;}
        parts.push(part);
      }
      const body = JSON.parse(Buffer.concat(parts).toString('utf8')) as {
        model?: unknown; stream?: unknown; messages?: {role?: string; content?: unknown}[];
      };
      if (body.model !== MODEL || !Array.isArray(body.messages)) {
        response.writeHead(400, {'Content-Type': 'application/json'}).end(JSON.stringify({error:{message:'Unknown model or messages.'}}));
        return;
      }
      if (body.stream !== true) {
        response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({
          id:`chatcmpl-${randomUUID()}`, object:'chat.completion', model:MODEL,
          choices:[{index:0,message:{role:'assistant',content:'Ready'},finish_reason:'stop'}],
          usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2},
        }));
        return;
      }
      const prompt = [...body.messages].reverse().find(message => message.role === 'user')?.content;
      const excerpt = typeof prompt === 'string' ? prompt.trim().slice(0,120) : '';
      const chunks = [
        'This is a simulated reply from the local OpenInfer demo. ',
        `Your latest message was: ${excerpt || '(empty)'}. `,
        'OpenInfer saved the session and streamed these pieces to your browser. ',
        'No language model or GPU generated this text.',
      ];
      response.writeHead(200, {'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache'});
      for (const text of chunks) {
        if (response.destroyed) return;
        response.write(`data: ${JSON.stringify({choices:[{index:0,delta:{content:text},finish_reason:null}]})}\n\n`);
        await new Promise(resolve => setTimeout(resolve,250));
      }
      if (!response.destroyed) response.end('data: [DONE]\n\n');
    } catch {
      if (!response.headersSent) response.writeHead(400).end();
      else response.end();
    }
  });
}
