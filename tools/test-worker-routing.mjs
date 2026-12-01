import assert from 'node:assert/strict';
import worker from './.worker-bundle.mjs';

let assetCalls = 0;
const env = {
  LIVEBLOCKS_SECRET_KEY: 'sk_test',
  AGENT_ROOM_TOKENS: JSON.stringify({ ra: 'token-ra' }),
  ASSETS: {
    async fetch(request) {
      assetCalls += 1;
      return new Response('<html>asset</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  },
};

const health = await worker.fetch(
  new Request('https://site.example/api/agent/health'),
  env,
);
assert.equal(health.status, 200);
assert.match(health.headers.get('content-type') ?? '', /application\/json/);
assert.equal((await health.json()).ok, true);
assert.equal(assetCalls, 0);

const root = await worker.fetch(new Request('https://site.example/api/agent'), env);
assert.equal(root.status, 200);
assert.match(root.headers.get('content-type') ?? '', /application\/json/);
assert.equal(assetCalls, 0);

const preflight = await worker.fetch(
  new Request('https://site.example/api/agent/rooms/ra/snapshot', { method: 'OPTIONS' }),
  env,
);
assert.equal(preflight.status, 204);
assert.ok(preflight.headers.get('access-control-allow-origin'));
assert.equal(assetCalls, 0);

const asset = await worker.fetch(new Request('https://site.example/whatever'), env);
assert.equal(asset.status, 200);
assert.equal(await asset.text(), '<html>asset</html>');
assert.equal(assetCalls, 1);

const notApi = await worker.fetch(new Request('https://site.example/api/agentish'), env);
assert.equal(notApi.status, 200);
assert.equal(await notApi.text(), '<html>asset</html>');
assert.equal(assetCalls, 2);

console.log('✓ Worker 入口：/api/agent 走 Functions，其余走 ASSETS');
