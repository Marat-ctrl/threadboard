import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { makeAIHandler } from '../scripts/ai.mjs';

const sample = {
  provider: 'openai', model: 'gpt-6.1-terra', task: 'Summarize',
  note: { title: 'Example', body: 'No real workspace data.' }, apiKey: 'sk-mock-only',
};

async function start(run, fakeFetch) {
  const ai = makeAIHandler(fakeFetch);
  const server = createServer(async (req, res) => {
    if (!await ai(req, res)) res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const send = (body, headers = {}, path = '/api/ai') => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  try { await run(send); } finally { server.close(); await once(server, 'close'); }
}

test('OpenAI receives only the explicit request at the standard endpoint', async () => {
  await start(async send => {
    const result = await send(sample);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await result.json(), {text: 'Synthetic response.'});
  }, async (url, params) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(params.redirect, 'error');
    assert.equal(params.headers.Authorization, 'Bearer sk-mock-only');
    const body = JSON.parse(params.body);
    assert.equal(body.store, false);
    assert.equal(body.model, sample.model);
    assert.match(body.messages.at(-1).content, /No real workspace data/);
    assert.equal(body.tools, undefined);
    return Response.json({choices:[{message:{content:'Synthetic response.'}}]});
  });
});

test('rejects cross-origin, custom endpoints, missing keys and invalid uploads without a provider call', async () => {
  await start(async send => {
    assert.equal((await send(sample,{Origin:'https://example.com'})).status, 403);
    assert.equal((await send(sample,{Origin:'http://127.0.0.1:4455'})).status, 403);
    assert.equal((await send(sample,{'Content-Type':'text/plain'})).status, 415);
    assert.equal((await send('not JSON')).status, 400);
    assert.equal((await send({...sample,apiKey:undefined})).status, 400);
    assert.equal((await send({...sample, endpoint:'https://example.com'})).status, 400);
    assert.equal((await send({...sample, provider:'ollama',model:'example:14b-cloud',apiKey:undefined})).status, 400);
    assert.equal((await send('x'.repeat(200_000))).status, 413);
    assert.equal((await send(sample,{},'/other')).status, 404);
  }, () => { assert.fail('Denied request reached a provider'); });
});

test('Ollama uses the fixed local URL and does not receive an API key', async () => {
  await start(async send => {
    const result = await send({...sample, provider:'ollama',model:'qwen2.5:7b',apiKey:undefined});
    assert.deepEqual(await result.json(),{text:'Local response.'});
  }, async (url,params) => {
    assert.equal(url,'http://127.0.0.1:11434/api/chat');
    assert.equal(params.headers.Authorization,undefined);
    assert.equal(JSON.parse(params.body).stream,false);
    return Response.json({message:{content:'Local response.'}});
  });
});
