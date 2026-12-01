import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inferenceLines} from '../src/inference-lines.ts';

test('an upstream disconnect rejects the pending read inside the request', async () => {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const lines = inferenceLines(new ReadableStream({start(controller) {stream = controller;}}));
  const next = lines.next();
  stream.error(new Error('Agent disconnected'));
  await assert.rejects(next, /Agent disconnected/);
});

test('a late transport failure after DONE stays inside the released body', async () => {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const lines = inferenceLines(new ReadableStream({start(controller) {stream = controller;}}));
  for (const byte of new TextEncoder().encode('data: 蓝\r\ndata: [DONE]\n'))
    stream.enqueue(Uint8Array.of(byte));
  assert.equal((await lines.next()).value, 'data: 蓝\r');
  assert.equal((await lines.next()).value, 'data: [DONE]');
  await lines.return();
  stream.error(new Error('late abort'));
});
