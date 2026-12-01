import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { onRequest } from './.agent-bundle.mjs';

/* ------------------------------------------------------------------ *
 * 用内存里的 Y.Doc 模拟 Liveblocks REST 的 Yjs 接口：
 *   GET /rooms/:id/ydoc-binary
 *   PUT /rooms/:id/ydoc
 * 这样可以在没有 secret key、没有网络的情况下把整个 Agent API 跑一遍。
 * ------------------------------------------------------------------ */

const SECRET = 'sk_test';
const TOKEN = 'token_test';
const rooms = new Map();
let getDelayMs = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function jsonRes(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function ensureRoom(id) {
  if (!rooms.has(id)) rooms.set(id, new Y.Doc());
  return rooms.get(id);
}

function headerValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) ?? '';
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? String(headers[key]) : '';
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (!url.href.startsWith('https://api.liveblocks.io/v2')) {
    throw new Error(`未预期的 fetch：${url.href}`);
  }
  if (headerValue(init.headers, 'Authorization') !== `Bearer ${SECRET}`) {
    return jsonRes({ error: 'INVALID_SECRET_KEY', message: 'Invalid secret key.' }, 403);
  }

  const method = (init.method ?? 'GET').toUpperCase();
  const parts = url.pathname.replace(/^\/v2\/?/, '').split('/').filter(Boolean);

  if (parts[0] !== 'rooms') return jsonRes({ error: 'NOT_FOUND' }, 404);

  if (parts.length === 1) {
    if (method === 'GET') {
      return jsonRes({
        data: [...rooms.keys()].map((id) => ({ id, createdAt: new Date().toISOString() })),
      });
    }
    if (method === 'POST') {
      const body = JSON.parse(String(init.body ?? '{}'));
      ensureRoom(body.id);
      return jsonRes({ id: body.id, defaultAccesses: body.defaultAccesses ?? [] });
    }
  }

  const roomId = parts[1];
  if (!roomId) return jsonRes({ error: 'NOT_FOUND' }, 404);

  if (parts.length === 2) {
    if (!rooms.has(roomId)) {
      return jsonRes({ error: 'ROOM_NOT_FOUND', message: 'Room not found.' }, 404);
    }
    return jsonRes({ id: roomId, createdAt: new Date().toISOString() });
  }

  if (parts[2] === 'ydoc-binary') {
    if (!rooms.has(roomId)) {
      return jsonRes({ error: 'ROOM_NOT_FOUND', message: 'Room not found.' }, 404);
    }
    if (getDelayMs) await sleep(getDelayMs);
    const update = Y.encodeStateAsUpdate(rooms.get(roomId));
    return new Response(update, {
      status: 200,
      headers: { 'Content-Type': 'application/octet-stream' },
    });
  }

  if (parts[2] === 'ydoc' && method === 'PUT') {
    if (!rooms.has(roomId)) {
      return jsonRes({ error: 'ROOM_NOT_FOUND', message: 'Room not found.' }, 404);
    }
    const body = init.body;
    let update;
    if (body instanceof Uint8Array) update = body;
    else if (body instanceof ArrayBuffer) update = new Uint8Array(body);
    else if (body && typeof body.arrayBuffer === 'function') update = new Uint8Array(await body.arrayBuffer());
    else throw new Error('PUT /ydoc 的 body 类型不认识');
    Y.applyUpdate(rooms.get(roomId), update);
    return new Response(null, { status: 200 });
  }

  return jsonRes({ error: 'NOT_FOUND', message: `${method} ${url.pathname}` }, 404);
};

/* ------------------------------ 调用助手 ------------------------------ */

const baseEnv = {
  LIVEBLOCKS_SECRET_KEY: SECRET,
  AGENT_API_TOKEN: TOKEN,
};

async function call(method, path, options = {}) {
  const url = `https://site.example/api/agent${path}`;
  const headers = {};
  if (options.token !== false) {
    headers.Authorization = `Bearer ${options.token ?? TOKEN}`;
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const request = new Request(url, {
    method,
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const [pathname] = path.split('?');
  const segments = pathname.split('/').filter(Boolean);

  const response = await onRequest({
    request,
    env: { ...baseEnv, ...(options.env ?? {}) },
    params: { path: segments },
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, headers: response.headers, text, json };
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✓ ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.error(`✗ ${name}`);
    console.error(error);
  }
}

async function main() {
  await test('公开接口：自描述 / 健康检查 / OpenAPI / llms.txt', async () => {
    const root = await call('GET', '', { token: false });
    assert.equal(root.status, 200);
    assert.equal(root.json.name, 'history-tree-agent-api');
    assert.ok(root.json.endpoints.length >= 15);

    const health = await call('GET', '/health', { token: false });
    assert.equal(health.status, 200);
    assert.equal(health.json.configured.liveblocksSecretKey, true);
    assert.equal(health.json.configured.agentToken, true);

    const spec = await call('GET', '/openapi.json', { token: false });
    assert.equal(spec.status, 200);
    assert.ok(spec.json.paths['/api/agent/rooms/{roomId}/events']);

    const llms = await call('GET', '/llms.txt', { token: false });
    assert.equal(llms.status, 200);
    assert.match(llms.text, /Agent API/);
    assert.match(String(llms.headers.get('content-type')), /text\/plain/);
  });

  await test('鉴权：无 token → 401，错 token → 401，只读环境不能写', async () => {
    assert.equal((await call('GET', '/rooms/r1/snapshot', { token: false })).status, 401);
    assert.equal((await call('GET', '/rooms/r1/snapshot', { token: 'wrong' })).status, 401);

    const create = await call('POST', '/rooms', { body: { id: 'r1' } });
    assert.equal(create.status, 201);

    const readonly = await call('POST', '/rooms/r1/events', {
      body: { title: '只读测试', countryId: 'china', time: '2012' },
      env: { AGENT_READONLY: '1' },
    });
    assert.equal(readonly.status, 403);
    assert.equal(readonly.json.error, 'READONLY');
    assert.equal((await call('GET', '/rooms/r1', { env: { AGENT_READONLY: '1' } })).status, 200);
  });

  await test('按房间 Token：只能访问自己的房间，管理员仍可全局', async () => {
    const roomEnv = {
      AGENT_API_TOKEN: '',
      AGENT_ROOM_TOKENS: JSON.stringify({
        ra: 'token-ra',
        rb: ['token-rb-1', 'token-rb-2'],
      }),
    };

    // 先用管理员创建房间并播种，方便测试房间 Token 写入
    assert.equal((await call('POST', '/rooms', { body: { id: 'ra' } })).status, 201);
    assert.equal((await call('POST', '/rooms', { body: { id: 'rb' } })).status, 201);
    assert.equal((await call('POST', '/rooms/ra/seed', { body: {} })).status, 200);

    const health = await call('GET', '/health', { token: false, env: roomEnv });
    assert.equal(health.json.ok, true);
    assert.equal(health.json.configured.agentToken, false);
    assert.equal(health.json.configured.roomTokens, 2);

    // 自己的房间：可读可写
    assert.equal((await call('GET', '/rooms/ra', { token: 'token-ra', env: roomEnv })).status, 200);
    const created = await call('POST', '/rooms/ra/events', {
      token: 'token-ra',
      env: roomEnv,
      body: { title: '房间 A 的 Agent', countryId: 'china', time: '2012' },
    });
    assert.equal(created.status, 201);

    // 越权：A 的 token 不能读 B，B 的 token 也不能读 A
    assert.equal((await call('GET', '/rooms/rb', { token: 'token-ra', env: roomEnv })).status, 401);
    assert.equal((await call('GET', '/rooms/ra', { token: 'token-rb-1', env: roomEnv })).status, 401);

    // 数组里的第二个 token 也能用
    assert.equal((await call('GET', '/rooms/rb', { token: 'token-rb-2', env: roomEnv })).status, 200);

    // 房间 Token 不能列出/创建房间
    const list = await call('GET', '/rooms', { token: 'token-ra', env: roomEnv });
    assert.equal(list.status, 403);
    assert.equal(list.json.error, 'MASTER_TOKEN_REQUIRED');

    const createRoom = await call('POST', '/rooms', {
      token: 'token-ra',
      env: roomEnv,
      body: { id: 'rx' },
    });
    assert.equal(createRoom.status, 403);

    // 管理员 Token 仍然可以访问所有房间
    const master = await call('GET', '/rooms/rb', {
      token: TOKEN,
      env: { ...roomEnv, AGENT_API_TOKEN: TOKEN },
    });
    assert.equal(master.status, 200);

    // 没带 token
    assert.equal((await call('GET', '/rooms/ra', { token: false, env: roomEnv })).status, 401);

    // 配置格式错误：失败关闭，不放过请求
    const bad = await call('GET', '/rooms/ra', {
      token: 'token-ra',
      env: { AGENT_API_TOKEN: '', AGENT_ROOM_TOKENS: '{bad' },
    });
    assert.equal(bad.status, 500);
    assert.equal(bad.json.error, 'INVALID_CONFIG');
  });

  await test('创建房间 / 列表 / 摘要', async () => {
    const list = await call('GET', '/rooms');
    assert.equal(list.status, 200);
    assert.ok(list.json.rooms.some((room) => room.id === 'r1'));

    const again = await call('POST', '/rooms', { body: { id: 'r1' } });
    assert.equal(again.status, 200);
    assert.equal(again.json.existed, true);

    const summary = await call('GET', '/rooms/r1');
    assert.equal(summary.status, 200);
    assert.deepEqual(summary.json.counts, { countries: 0, events: 0 });
    assert.equal(summary.json.meta.seeded, false);

    const missing = await call('GET', '/rooms/no-such-room');
    assert.equal(missing.status, 404);
  });

  await test('国家分支：新增 / 同名冲突 / 修改', async () => {
    const created = await call('POST', '/rooms/r1/countries', {
      body: { name: '中国', side: 'right', color: '#dc2626' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.country.name, '中国');
    assert.equal(created.json.country.order, 1);

    const duplicate = await call('POST', '/rooms/r1/countries', { body: { name: '中国' } });
    assert.equal(duplicate.status, 409);

    const patched = await call('PATCH', `/rooms/r1/countries/${created.json.country.id}`, {
      body: { name: '中国（改）', color: '#b91c1c' },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.country.name, '中国（改）');
    assert.equal(patched.json.country.color, '#b91c1c');
  });

  let eventId;
  await test('新增事件：自动补 display、source=agent、写入 Yjs 嵌套 Map', async () => {
    const created = await call('POST', '/rooms/r1/events', {
      body: {
        title: '测试事件',
        countryId: '中国（改）',
        time: '2012-11-08',
        detail: '**详情**\n\n- 第一条',
        tags: ['测试', '时间轴'],
        links: [{ label: '官网', url: 'https://example.com' }],
        createdBy: '测试 Agent',
      },
    });
    assert.equal(created.status, 201);
    eventId = created.json.event.id;
    assert.equal(created.json.event.source, 'agent');
    assert.equal(created.json.event.createdBy, '测试 Agent');
    assert.equal(created.json.event.time.start, '2012-11-08');
    assert.match(created.json.event.time.display, /2012年11月8日/);

    const doc = ensureRoom('r1');
    const events = doc.getMap('events');
    const fields = events.get(eventId);
    assert.ok(fields instanceof Y.Map, '事件应该是一条嵌套 Y.Map');
    assert.equal(fields.get('title'), '测试事件');
    assert.equal(fields.get('source'), 'agent');
    assert.equal(fields.get('createdBy'), '测试 Agent');
    assert.equal(doc.getMap('meta').get('seeded'), true);
    assert.equal(doc.getMap('meta').get('seededBy'), 'agent');
  });

  await test('读取：快照 / 搜索 / Markdown', async () => {
    const snapshot = await call('GET', '/rooms/r1/snapshot');
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.json.events.length, 1);
    assert.equal(snapshot.json.countries.length, 1);

    const hit = await call('GET', '/rooms/r1/events?q=测试');
    assert.equal(hit.json.total, 1);
    const miss = await call('GET', '/rooms/r1/events?q=不存在');
    assert.equal(miss.json.total, 0);

    const byCountry = await call('GET', '/rooms/r1/events?countryId=中国（改）');
    assert.equal(byCountry.json.total, 1);

    const markdown = await call('GET', '/rooms/r1/markdown');
    assert.equal(markdown.status, 200);
    assert.match(String(markdown.headers.get('content-type')), /text\/markdown/);
    assert.match(markdown.text, /### 测试事件/);
    assert.match(markdown.text, /事件 id/);
    assert.match(markdown.text, /添加人：测试 Agent/);

    const mdSnapshot = await call('GET', '/rooms/r1/snapshot?format=markdown');
    assert.equal(mdSnapshot.status, 200);
    assert.match(mdSnapshot.text, /测试事件/);
  });

  await test('校验：缺标题 / 时间坏 / 国家不存在 / 空 PATCH', async () => {
    const noTitle = await call('POST', '/rooms/r1/events', {
      body: { countryId: '中国（改）', time: '2012' },
    });
    assert.equal(noTitle.status, 400);
    assert.equal(noTitle.json.error, 'VALIDATION_ERROR');

    const badTime = await call('POST', '/rooms/r1/events', {
      body: { title: '坏时间', countryId: '中国（改）', time: '不是时间' },
    });
    assert.equal(badTime.status, 400);

    const noCountry = await call('POST', '/rooms/r1/events', {
      body: { title: '坏国家', countryId: '火星', time: '2012' },
    });
    assert.equal(noCountry.status, 400);
    assert.ok(Array.isArray(noCountry.json.details.availableCountries));

    const emptyPatch = await call('PATCH', `/rooms/r1/events/${eventId}`, { body: {} });
    assert.equal(emptyPatch.status, 400);

    const snapshot = await call('GET', '/rooms/r1/snapshot');
    assert.equal(snapshot.json.events.length, 1, '校验失败不应该写入');
  });

  await test('修改事件：只写传入字段，其他字段保持', async () => {
    const before = (await call('GET', `/rooms/r1/events/${eventId}`)).json.event;
    const patched = await call('PATCH', `/rooms/r1/events/${eventId}`, {
      body: { title: '改后标题' },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.event.title, '改后标题');
    assert.equal(patched.json.event.detail, before.detail, '没传 detail 时不能覆盖');
    assert.equal(patched.json.event.countryId, before.countryId);
    assert.equal(patched.json.event.createdBy, before.createdBy, 'PATCH 不应该改添加人');
    assert.notEqual(patched.json.event.updatedAt, before.updatedAt);

    const cleared = await call('PATCH', `/rooms/r1/events/${eventId}`, {
      body: { detail: null, tags: null },
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.json.event.detail, '');
    assert.equal(cleared.json.event.tags, undefined);
  });

  await test('时间对象 + 批量新增', async () => {
    const batch = await call('POST', '/rooms/r1/events/batch', {
      body: {
        events: [
          {
            title: '区间事件',
            countryId: '中国（改）',
            time: { start: '2013-01', end: '2013-06', precision: 'range' },
          },
          {
            title: '只有年份',
            countryId: '中国（改）',
            time: { start: '2014', precision: 'year' },
            detail: '批量第二条',
          },
        ],
      },
    });
    assert.equal(batch.status, 201);
    assert.equal(batch.json.created, 2);
    const snapshot = await call('GET', '/rooms/r1/snapshot');
    assert.equal(snapshot.json.events.length, 3);
    const range = snapshot.json.events.find((event) => event.title === '区间事件');
    assert.equal(range.time.precision, 'range');
    assert.equal(range.time.end, '2013-06');
    assert.equal(range.createdBy, 'Agent');
    const year = snapshot.json.events.find((event) => event.title === '只有年份');
    assert.match(year.time.display, /^2014年/);

    const badBatch = await call('POST', '/rooms/r1/events/batch', {
      body: { events: [{ title: '好的', countryId: '中国（改）', time: '2015' }, { title: '' }] },
    });
    assert.equal(badBatch.status, 400);
    const after = await call('GET', '/rooms/r1/snapshot');
    assert.equal(after.json.events.length, 3, '批量里有一条失败时整批不能写入');
  });

  await test('删除事件：默认过滤，includeDeleted 可见', async () => {
    const deleted = await call('DELETE', `/rooms/r1/events/${eventId}`);
    assert.equal(deleted.status, 200);
    assert.equal(deleted.json.deleted, true);

    const snapshot = await call('GET', '/rooms/r1/snapshot');
    assert.equal(snapshot.json.events.some((event) => event.id === eventId), false);

    const withDeleted = await call('GET', '/rooms/r1/snapshot?includeDeleted=1');
    const tomb = withDeleted.json.events.find((event) => event.id === eventId);
    assert.ok(tomb);
    assert.ok(tomb.deletedAt);

    assert.equal((await call('GET', `/rooms/r1/events/${eventId}`)).status, 404);
    assert.equal((await call('DELETE', `/rooms/r1/events/${eventId}`)).status, 404);
  });

  await test('删除分支：连带删除其事件，主干不可删', async () => {
    const usa = await call('POST', '/rooms/r1/countries', { body: { name: '美国', side: 'right' } });
    assert.equal(usa.status, 201);
    const event = await call('POST', '/rooms/r1/events', {
      body: { title: '美国事件', countryId: '美国', time: '2012-11-06' },
    });
    assert.equal(event.status, 201);

    const removed = await call('DELETE', `/rooms/r1/countries/${usa.json.country.id}`);
    assert.equal(removed.status, 200);
    assert.equal(removed.json.removedEvents, 1);

    const snapshot = await call('GET', '/rooms/r1/snapshot');
    assert.equal(snapshot.json.countries.some((country) => country.name === '美国'), false);
    assert.equal(snapshot.json.events.some((item) => item.title === '美国事件'), false);
  });

  await test('教材骨架：空房间可写入，已有内容需 force', async () => {
    await call('POST', '/rooms', { body: { id: 'r2' } });
    const seeded = await call('POST', '/rooms/r2/seed');
    assert.equal(seeded.status, 200);
    assert.equal(seeded.json.counts.events, 21);
    assert.equal(seeded.json.counts.countries, 8);

    const snapshot = await call('GET', '/rooms/r2/snapshot');
    assert.equal(snapshot.json.events.length, 21);
    assert.equal(snapshot.json.events[0].source, 'textbook');

    const conflict = await call('POST', '/rooms/r2/seed');
    assert.equal(conflict.status, 409);

    const forced = await call('POST', '/rooms/r2/seed', { body: { force: true } });
    assert.equal(forced.status, 200);
  });

  await test('并发写入：两个请求从同一份文档出发，两个事件都要保住', async () => {
    await call('POST', '/rooms', { body: { id: 'r3' } });
    await call('POST', '/rooms/r3/countries', { body: { name: '中国' } });
    getDelayMs = 25;

    const [a, b] = await Promise.all([
      call('POST', '/rooms/r3/events', {
        body: { title: '并发 A', countryId: '中国', time: '2012-01-01' },
      }),
      call('POST', '/rooms/r3/events', {
        body: { title: '并发 B', countryId: '中国', time: '2012-01-02' },
      }),
    ]);
    getDelayMs = 0;
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);

    const snapshot = await call('GET', '/rooms/r3/snapshot');
    const titles = snapshot.json.events.map((event) => event.title).sort();
    assert.deepEqual(titles, ['并发 A', '并发 B']);
  });

  await test('非法房间号 / 未知路径', async () => {
    const badRoom = await call('GET', '/rooms/bad%20id');
    assert.equal(badRoom.status, 400);
    const unknown = await call('GET', '/rooms/r1/nope');
    assert.equal(unknown.status, 404);
    const unknownRoot = await call('GET', '/nope');
    assert.equal(unknownRoot.status, 404);
  });

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
  globalThis.fetch = realFetch;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
