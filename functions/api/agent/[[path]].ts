import { API_VERSION, DomainError, type Env, type PagesContext } from '../../_lib/types';
import {
  fail,
  isReadonly,
  json,
  methodNotAllowed,
  parseRoomTokens,
  preflight,
  readJsonBody,
  requireAuth,
  segmentsOf,
  text,
} from '../../_lib/http';
import {
  createRoom,
  getRoomBinary,
  listRooms,
  roomExists,
  sendRoomUpdate,
} from '../../_lib/liveblocks';
import {
  addCountryToDoc,
  addEventToDoc,
  deleteCountryInDoc,
  deleteEventInDoc,
  loadDoc,
  mutateDoc,
  patchCountryInDoc,
  patchEventInDoc,
  readCountryFromDoc,
  readEventFromDoc,
  readRoom,
  readRoomMeta,
  seedRoomInDoc,
} from '../../_lib/room';
import {
  normalizeCountryPatch,
  normalizeEventPatch,
  normalizeNewCountry,
  normalizeNewEvent,
  normalizeRoomId,
} from '../../_lib/validate';
import { roomToMarkdown } from '../../_lib/markdown';
import { OPENAPI_SPEC } from '../../_lib/openapi';
import { toSortable } from '../../../src/lib/time';
import type { Country, PersistedData, TimelineEvent } from '../../../src/types';

/* ================================================================== *
 * /api/agent/* 路由
 *
 * 数据层：Liveblocks REST 的 Yjs 接口
 *   GET  /v2/rooms/:roomId/ydoc-binary  → 整份 Y.Doc
 *   PUT  /v2/rooms/:roomId/ydoc         → 合并一个增量 update
 * 写入只发送「本次新增的结构」，所以和浏览器里的多人编辑不冲突。
 * ================================================================== */

function randomRoomId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0')).join('');
}

function boolParam(url: URL, name: string, fallback: boolean): boolean {
  const raw = url.searchParams.get(name);
  if (raw === null) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

function intParam(url: URL, name: string, fallback: number, min: number, max: number): number {
  const raw = url.searchParams.get(name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), min), max);
}

function timeBoundary(value: string | null, field: string): number | null {
  if (!value || !value.trim()) return null;
  const number = toSortable(value.trim());
  if (!Number.isFinite(number)) {
    throw new DomainError(400, 'VALIDATION_ERROR', `${field} 时间「${value}」无法识别。`);
  }
  return number;
}

function roomUrl(roomId: string, origin: string): string {
  return `${origin}/#/b/${roomId}`;
}

function configured(env: Env) {
  const roomTokens = parseRoomTokens(env.AGENT_ROOM_TOKENS);
  return {
    liveblocksSecretKey: Boolean((env.LIVEBLOCKS_SECRET_KEY ?? '').trim()),
    agentToken: Boolean((env.AGENT_API_TOKEN ?? '').trim()),
    roomTokens: roomTokens === null ? 0 : Object.keys(roomTokens).length,
    roomTokensValid: roomTokens !== null,
    readonly: isReadonly(env),
  };
}

function apiRoot(url: URL, env: Env) {
  return {
    name: 'history-tree-agent-api',
    version: API_VERSION,
    description: '读取和写入历史事件树状图房间；写入会实时同步给同一房间的浏览器。',
    roomIdHelp: '房间号是网页端地址 #/b/ 后面的那串字符，例如 #/b/abc123…。按房间 Token 只对它对应的房间号有效。',
    auth: 'Authorization: Bearer <管理员 AGENT_API_TOKEN，或该房间的 Token>',
    authHelp:
      '两种 Token：AGENT_API_TOKEN 是管理员，能访问所有房间并列出/创建房间；AGENT_ROOM_TOKENS 是 JSON 映射 {"房间号":"token"}，只能访问对应房间。',
    configured: configured(env),
    openapi: `${url.origin}/api/agent/openapi.json`,
    llms: `${url.origin}/api/agent/llms.txt`,
    endpoints: [
      { method: 'GET', path: '/api/agent/health', summary: '健康检查（公开）' },
      { method: 'GET', path: '/api/agent/rooms', summary: '列出房间' },
      { method: 'POST', path: '/api/agent/rooms', summary: '创建房间' },
      { method: 'GET', path: '/api/agent/rooms/{roomId}', summary: '房间摘要' },
      { method: 'GET', path: '/api/agent/rooms/{roomId}/snapshot', summary: '完整快照（?format=markdown）' },
      { method: 'GET', path: '/api/agent/rooms/{roomId}/markdown', summary: 'Markdown 视图' },
      { method: 'GET', path: '/api/agent/rooms/{roomId}/events', summary: '搜索 / 列出事件' },
      { method: 'POST', path: '/api/agent/rooms/{roomId}/events', summary: '新增事件' },
      { method: 'POST', path: '/api/agent/rooms/{roomId}/events/batch', summary: '批量新增（≤50）' },
      { method: 'GET', path: '/api/agent/rooms/{roomId}/events/{eventId}', summary: '读取事件' },
      { method: 'PATCH', path: '/api/agent/rooms/{roomId}/events/{eventId}', summary: '修改事件' },
      { method: 'DELETE', path: '/api/agent/rooms/{roomId}/events/{eventId}', summary: '删除事件（墓碑）' },
      { method: 'GET', path: '/api/agent/rooms/{roomId}/countries', summary: '列出国家分支' },
      { method: 'POST', path: '/api/agent/rooms/{roomId}/countries', summary: '新增国家分支' },
      { method: 'PATCH', path: '/api/agent/rooms/{roomId}/countries/{countryId}', summary: '修改分支' },
      { method: 'DELETE', path: '/api/agent/rooms/{roomId}/countries/{countryId}', summary: '删除分支' },
      { method: 'POST', path: '/api/agent/rooms/{roomId}/seed', summary: '写入教材骨架' },
    ],
    quickstart: [
      '按房间发钥匙：AGENT_ROOM_TOKENS={"<roomId>":"<token>"}，请求头用 Bearer <token>；只对该房间有效。',
      `curl -H "Authorization: Bearer $AGENT_API_TOKEN" ${url.origin}/api/agent/rooms/<roomId>/snapshot`,
      `curl -H "Authorization: Bearer $AGENT_API_TOKEN" ${url.origin}/api/agent/rooms/<roomId>/snapshot?format=markdown`,
      `curl -X POST -H "Authorization: Bearer $AGENT_API_TOKEN" -H "Content-Type: application/json" -d '{"title":"示例事件","countryId":"china","time":"2012-11-08","detail":"..."}' ${url.origin}/api/agent/rooms/<roomId>/events`,
    ],
  };
}

function llmsText(url: URL): string {
  const base = url.origin;
  return `# 历史事件树状图 · Agent API

Base: ${base}/api/agent
Auth: Authorization: Bearer <token>

两种 Token：
- 管理员 AGENT_API_TOKEN：可访问所有房间，也能列出/创建房间。
- 房间 Token：AGENT_ROOM_TOKENS={"<roomId>":"<token>"}，只对对应房间有效。
下面的 $AGENT_API_TOKEN 可以换成该房间的 token。

房间号就是网页链接里 #/b/ 后面的那串字符。

## 1. 先看有什么
curl -H "Authorization: Bearer $AGENT_API_TOKEN" \\
  "${base}/api/agent/rooms/<roomId>/snapshot"

## 2. 更适合 LLM 的 Markdown
curl -H "Authorization: Bearer $AGENT_API_TOKEN" \\
  "${base}/api/agent/rooms/<roomId>/markdown"

## 3. 搜索
curl -H "Authorization: Bearer $AGENT_API_TOKEN" \\
  "${base}/api/agent/rooms/<roomId>/events?q=一带一路&limit=20"

## 4. 新增事件
curl -X POST -H "Authorization: Bearer $AGENT_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"示例事件","countryId":"china","time":"2012-11-08","detail":"用 Markdown 写详情","tags":["示例"]}' \\
  "${base}/api/agent/rooms/<roomId>/events"

## 5. 修改 / 删除
curl -X PATCH -H "Authorization: Bearer $AGENT_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"新标题"}' \\
  "${base}/api/agent/rooms/<roomId>/events/<eventId>"

curl -X DELETE -H "Authorization: Bearer $AGENT_API_TOKEN" \\
  "${base}/api/agent/rooms/<roomId>/events/<eventId>"

## 6. 国家分支
curl -H "Authorization: Bearer $AGENT_API_TOKEN" \\
  "${base}/api/agent/rooms/<roomId>/countries"

curl -X POST -H "Authorization: Bearer $AGENT_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"印度","side":"right","color":"#f97316"}' \\
  "${base}/api/agent/rooms/<roomId>/countries"

## 约定
- 所有写入都是软删除墓碑，和网页端一致；GET 默认过滤掉已删除内容。
- PATCH 只写传入字段，不会覆盖别人同时修改的其他字段。
- 事件 time 可以是 "2012-11-08" 这样的字符串，也可以是 {start,end,precision,display} 对象。
- 完整机器可读描述：${base}/api/agent/openapi.json
`;
}

/* ------------------------------ 读 / 写房间 ------------------------------ */

async function readRoomData(env: Env, roomId: string, includeDeleted = false) {
  const binary = await getRoomBinary(env, roomId);
  if (binary === null && !(await roomExists(env, roomId))) {
    throw new DomainError(404, 'NOT_FOUND', `房间「${roomId}」不存在。先用网页端打开一次，或 POST /api/agent/rooms 创建。`);
  }
  const doc = loadDoc(binary);
  return { doc, data: readRoom(doc, { includeDeleted }) };
}

/**
 * 读整份文档 → 执行修改 → 只把增量 update 发回去。
 * createIfMissing=true 时，房间不存在会自动创建（新增事件/分支/种子用）。
 */
async function writeRoom<T>(
  env: Env,
  roomId: string,
  createIfMissing: boolean,
  mutate: (doc: import('yjs').Doc) => T,
): Promise<T> {
  const binary = await getRoomBinary(env, roomId);
  if (binary === null && !createIfMissing) {
    throw new DomainError(404, 'NOT_FOUND', `房间「${roomId}」不存在。`);
  }
  const doc = loadDoc(binary);
  const { result, update } = mutateDoc(doc, mutate);
  // 先校验/改完，再创建房间：校验失败不会留下一个空房间
  if (binary === null && createIfMissing) await createRoom(env, roomId);
  if (update) await sendRoomUpdate(env, roomId, update);
  return result;
}

function decorateEvent(event: TimelineEvent, country: Country | undefined) {
  return {
    ...event,
    ...(country ? { countryName: country.name, countryColor: country.color } : {}),
  };
}

function searchEvents(
  data: PersistedData,
  url: URL,
): { total: number; items: ReturnType<typeof decorateEvent>[]; offset: number; limit: number } {
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
  const countryRef = (url.searchParams.get('countryId') ?? '').trim();
  const tag = (url.searchParams.get('tag') ?? '').trim().toLowerCase();
  const from = timeBoundary(url.searchParams.get('from'), 'from');
  const to = timeBoundary(url.searchParams.get('to'), 'to');
  const sort = url.searchParams.get('sort') === 'created' ? 'created' : 'time';
  const includeDetail = boolParam(url, 'includeDetail', true);
  const limit = intParam(url, 'limit', 100, 1, 500);
  const offset = intParam(url, 'offset', 0, 0, 100_000);

  const countryById = new Map(data.countries.map((country) => [country.id, country]));
  let countryFilter: string | null = null;
  if (countryRef) {
    const lower = countryRef.toLowerCase();
    const country = data.countries.find(
      (item) => item.id === countryRef || item.name === countryRef || item.name.toLowerCase() === lower,
    );
    if (!country) {
      throw new DomainError(400, 'VALIDATION_ERROR', `找不到国家「${countryRef}」。`, {
        availableCountries: data.countries.map((item) => ({ id: item.id, name: item.name })),
      });
    }
    countryFilter = country.id;
  }

  const filtered = data.events.filter((event) => {
    if (countryFilter && event.countryId !== countryFilter) return false;
    if (from !== null && toSortable(event.time.start) < from) return false;
    if (to !== null && toSortable(event.time.start) > to) return false;
    if (tag && !(event.tags ?? []).some((item) => item.toLowerCase() === tag)) return false;
    if (q) {
      const country = countryById.get(event.countryId);
      const haystack = [
        event.title,
        event.detail,
        ...(event.tags ?? []),
        country?.name ?? '',
      ]
        .join('\n')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sort === 'created') {
      return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
    }
    return (
      toSortable(a.time.start) - toSortable(b.time.start) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id)
    );
  });

  const items = sorted.slice(offset, offset + limit).map((event) => {
    const country = countryById.get(event.countryId);
    const output = decorateEvent(includeDetail ? event : { ...event, detail: '' }, country);
    return output;
  });

  return { total: sorted.length, items, offset, limit };
}

/* ------------------------------ 路由 ------------------------------ */

async function routeRooms(context: PagesContext, rest: string[], url: URL): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();

  if (rest.length === 0) {
    if (method === 'GET') {
      const rooms = await listRooms(env, intParam(url, 'limit', 50, 1, 100));
      return json(env, request, {
        rooms: rooms.map((room) => ({ ...room, url: roomUrl(room.id, url.origin) })),
      });
    }
    if (method === 'POST') {
      const bodyResult = await readJsonBody(request, env);
      if (!bodyResult.ok) return bodyResult.response;
      const body = (bodyResult.value ?? {}) as Record<string, unknown>;
      const roomId = body.id === undefined || body.id === null || body.id === ''
        ? randomRoomId()
        : normalizeRoomId(String(body.id));
      const existed = await roomExists(env, roomId);
      if (!existed) await createRoom(env, roomId);
      return json(env, request, { roomId, url: roomUrl(roomId, url.origin), existed }, existed ? 200 : 201);
    }
    return methodNotAllowed(env, request, ['GET', 'POST']);
  }

  const roomId = normalizeRoomId(rest[0]);

  if (rest.length === 1) {
    if (method !== 'GET') return methodNotAllowed(env, request, ['GET']);
    const { doc, data } = await readRoomData(env, roomId);
    return json(env, request, {
      roomId,
      url: roomUrl(roomId, url.origin),
      counts: { countries: data.countries.length, events: data.events.length },
      countries: data.countries,
      meta: readRoomMeta(doc),
    });
  }

  const section = rest[1];

  if (section === 'snapshot') {
    if (method !== 'GET') return methodNotAllowed(env, request, ['GET']);
    const includeDeleted = boolParam(url, 'includeDeleted', false);
    const { data } = await readRoomData(env, roomId, includeDeleted);
    const wantsMarkdown =
      url.searchParams.get('format') === 'markdown' ||
      (request.headers.get('Accept') ?? '').includes('text/markdown');
    if (wantsMarkdown) {
      const includeDetail = boolParam(url, 'includeDetail', true);
      return text(
        env,
        request,
        roomToMarkdown(data, roomId, { includeDetail }),
        200,
        'text/markdown; charset=utf-8',
      );
    }
    return json(env, request, {
      roomId,
      ...data,
      counts: { countries: data.countries.length, events: data.events.length },
    });
  }

  if (section === 'markdown') {
    if (method !== 'GET') return methodNotAllowed(env, request, ['GET']);
    const { data } = await readRoomData(env, roomId);
    return text(
      env,
      request,
      roomToMarkdown(data, roomId, { includeDetail: boolParam(url, 'includeDetail', true) }),
      200,
      'text/markdown; charset=utf-8',
    );
  }

  if (section === 'events') {
    const eventId = rest[2];

    if (!eventId) {
      if (method === 'GET') {
        const { data } = await readRoomData(env, roomId);
        const result = searchEvents(data, url);
        return json(env, request, {
          roomId,
          total: result.total,
          count: result.items.length,
          offset: result.offset,
          limit: result.limit,
          items: result.items,
        });
      }
      if (method === 'POST') {
        const bodyResult = await readJsonBody(request, env);
        if (!bodyResult.ok) return bodyResult.response;
        const event = await writeRoom(env, roomId, true, (doc) => {
          const countries = readRoom(doc).countries;
          return addEventToDoc(doc, normalizeNewEvent(bodyResult.value, countries));
        });
        return json(env, request, { event }, 201);
      }
      return methodNotAllowed(env, request, ['GET', 'POST']);
    }

    if (eventId === 'batch') {
      if (method !== 'POST') return methodNotAllowed(env, request, ['POST']);
      const bodyResult = await readJsonBody(request, env);
      if (!bodyResult.ok) return bodyResult.response;
      const body = (bodyResult.value ?? {}) as Record<string, unknown>;
      if (!Array.isArray(body.events)) {
        throw new DomainError(400, 'VALIDATION_ERROR', 'events 必须是数组。');
      }
      const rawEvents: unknown[] = body.events;
      if (rawEvents.length === 0) {
        throw new DomainError(400, 'VALIDATION_ERROR', 'events 不能为空。');
      }
      if (rawEvents.length > 50) {
        throw new DomainError(400, 'VALIDATION_ERROR', '一次最多 50 条事件。');
      }
      const created = await writeRoom(env, roomId, true, (doc) => {
        const countries = readRoom(doc).countries;
        return rawEvents.map((item, index) => {
          try {
            return addEventToDoc(doc, normalizeNewEvent(item, countries));
          } catch (error) {
            if (error instanceof DomainError) {
              throw new DomainError(error.status, error.code, `第 ${index + 1} 条：${error.message}`, error.details);
            }
            throw error;
          }
        });
      });
      return json(env, request, { created: created.length, events: created }, 201);
    }

    if (method === 'GET') {
      const { data } = await readRoomData(env, roomId);
      const event = data.events.find((item) => item.id === eventId);
      if (!event) throw new DomainError(404, 'NOT_FOUND', `事件「${eventId}」不存在。`);
      const country = data.countries.find((item) => item.id === event.countryId);
      return json(env, request, { event: decorateEvent(event, country) });
    }

    if (method === 'PATCH') {
      const bodyResult = await readJsonBody(request, env);
      if (!bodyResult.ok) return bodyResult.response;
      const event = await writeRoom(env, roomId, false, (doc) => {
        const countries = readRoom(doc).countries;
        return patchEventInDoc(doc, eventId, normalizeEventPatch(bodyResult.value, countries));
      });
      return json(env, request, { event });
    }

    if (method === 'DELETE') {
      await writeRoom(env, roomId, false, (doc) => deleteEventInDoc(doc, eventId));
      return json(env, request, { deleted: true, eventId });
    }

    return methodNotAllowed(env, request, ['GET', 'PATCH', 'DELETE']);
  }

  if (section === 'countries') {
    const countryId = rest[2];

    if (!countryId) {
      if (method === 'GET') {
        const { data } = await readRoomData(env, roomId);
        return json(env, request, { roomId, countries: data.countries });
      }
      if (method === 'POST') {
        const bodyResult = await readJsonBody(request, env);
        if (!bodyResult.ok) return bodyResult.response;
        const country = await writeRoom(env, roomId, true, (doc) => {
          const countries = readRoom(doc).countries;
          return addCountryToDoc(doc, normalizeNewCountry(bodyResult.value, countries));
        });
        return json(env, request, { country }, 201);
      }
      return methodNotAllowed(env, request, ['GET', 'POST']);
    }

    if (method === 'GET') {
      const { doc } = await readRoomData(env, roomId);
      const country = readCountryFromDoc(doc, countryId);
      if (!country) throw new DomainError(404, 'NOT_FOUND', `国家分支「${countryId}」不存在。`);
      return json(env, request, { country });
    }

    if (method === 'PATCH') {
      const bodyResult = await readJsonBody(request, env);
      if (!bodyResult.ok) return bodyResult.response;
      const country = await writeRoom(env, roomId, false, (doc) => {
        const countries = readRoom(doc).countries;
        const current = readCountryFromDoc(doc, countryId);
        if (!current) throw new DomainError(404, 'NOT_FOUND', `国家分支「${countryId}」不存在。`);
        return patchCountryInDoc(doc, countryId, normalizeCountryPatch(bodyResult.value, countries, current));
      });
      return json(env, request, { country });
    }

    if (method === 'DELETE') {
      const removedEvents = await writeRoom(env, roomId, false, (doc) =>
        deleteCountryInDoc(doc, countryId),
      );
      return json(env, request, { deleted: true, countryId, removedEvents });
    }

    return methodNotAllowed(env, request, ['GET', 'PATCH', 'DELETE']);
  }

  if (section === 'seed') {
    if (method !== 'POST') return methodNotAllowed(env, request, ['POST']);
    const bodyResult = await readJsonBody(request, env);
    if (!bodyResult.ok) return bodyResult.response;
    const body = (bodyResult.value ?? {}) as Record<string, unknown>;
    const seed = await writeRoom(env, roomId, true, (doc) =>
      seedRoomInDoc(doc, body.force === true),
    );
    return json(env, request, {
      seeded: true,
      counts: { countries: seed.countries.length, events: seed.events.length },
    });
  }

  throw new DomainError(404, 'NOT_FOUND', `未知路径 /api/agent/rooms/${roomId}/${section}。`);
}

/* ------------------------------ 入口 ------------------------------ */

export const onRequest = async (context: PagesContext): Promise<Response> => {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return preflight(env, request);

  const url = new URL(request.url);
  const segments = segmentsOf(context.params);

  try {
    if (segments.length === 0) return json(env, request, apiRoot(url, env));

    const head = segments[0];
    if (head === 'health') {
      const config = configured(env);
      return json(env, request, {
        ok:
          config.liveblocksSecretKey &&
          (config.agentToken || (config.roomTokensValid && config.roomTokens > 0)),
        version: API_VERSION,
        configured: config,
        time: new Date().toISOString(),
      });
    }
    if (head === 'openapi.json') return json(env, request, OPENAPI_SPEC);
    if (head === 'llms.txt') return text(env, request, llmsText(url));

    // /rooms/{roomId}/... 按房间 Token 鉴权；/rooms 列表和创建只认管理员 Token。
    const auth = requireAuth(request, env, head === 'rooms' ? segments[1] : undefined);
    if (!auth.ok) return fail(env, request, auth.status, auth.code, auth.message);

    if (isReadonly(env) && method !== 'GET' && method !== 'HEAD') {
      return fail(env, request, 403, 'READONLY', 'Agent 接口当前开启了只读模式（AGENT_READONLY=1）。');
    }

    if (head !== 'rooms') {
      throw new DomainError(404, 'NOT_FOUND', `未知路径 /api/agent/${segments.join('/')}。先 GET /api/agent 看端点列表。`);
    }
    return await routeRooms(context, segments.slice(1), url);
  } catch (error) {
    if (error instanceof DomainError) {
      return fail(env, request, error.status, error.code, error.message, error.details);
    }
    console.error('agent api error', error);
    return fail(env, request, 500, 'INTERNAL_ERROR', '服务器内部错误。', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
