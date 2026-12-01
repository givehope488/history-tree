import { API_VERSION, type Env } from './types';

const JSON_TYPE = 'application/json; charset=utf-8';
const MAX_BODY_BYTES = 1_500_000;

function corsHeaders(env: Env, request: Request): Record<string, string> {
  const configured = (env.AGENT_ALLOWED_ORIGIN ?? '*').trim() || '*';
  const origin = request.headers.get('Origin') ?? '';
  let allowOrigin = '*';

  if (configured !== '*') {
    const allowed = configured
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    allowOrigin = origin && allowed.includes(origin) ? origin : allowed[0] ?? 'null';
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Agent-Token',
    'Access-Control-Expose-Headers': 'X-Agent-Api-Version, X-Request-Id',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function baseHeaders(env: Env, request: Request, contentType: string): Record<string, string> {
  return {
    ...corsHeaders(env, request),
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Agent-Api-Version': API_VERSION,
    'X-Request-Id': crypto.randomUUID(),
  };
}

export function json(env: Env, request: Request, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: baseHeaders(env, request, JSON_TYPE),
  });
}

export function text(
  env: Env,
  request: Request,
  body: string,
  status = 200,
  contentType = 'text/plain; charset=utf-8',
): Response {
  return new Response(body, {
    status,
    headers: baseHeaders(env, request, contentType),
  });
}

export function fail(
  env: Env,
  request: Request,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): Response {
  return json(env, request, { error: code, message, ...(details === undefined ? {} : { details }) }, status);
}

export function preflight(env: Env, request: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(env, request) });
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

export type AuthResult =
  | { ok: true }
  | { ok: false; status: number; code: string; message: string };

export type RoomTokenMap = Record<string, string[]>;

/**
 * 解析 AGENT_ROOM_TOKENS：
 *   { "房间号": "token" }
 *   { "房间号": ["token1", "token2"] }
 * 空值返回空表；格式错误返回 null（调用方按 500 配置错误处理）。
 */
export function parseRoomTokens(raw: string | undefined | null): RoomTokenMap | null {
  const text = (raw ?? '').trim();
  if (!text) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  const out: RoomTokenMap = {};
  for (const [rawRoomId, value] of Object.entries(parsed as Record<string, unknown>)) {
    const roomId = rawRoomId.trim();
    if (!roomId) continue;
    const list = Array.isArray(value) ? value : [value];
    const tokens = list
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
    if (tokens.length > 0) out[roomId] = [...new Set(tokens)];
  }
  return out;
}

function tokenFrom(request: Request): string {
  const header = (request.headers.get('Authorization') ?? '').trim();
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return (request.headers.get('X-Agent-Token') ?? '').trim();
}

function unauthorized(): AuthResult {
  return {
    ok: false,
    status: 401,
    code: 'UNAUTHORIZED',
    message: '缺少或错误的 Agent Token，或没有这个房间的权限。',
  };
}

/**
 * 鉴权：
 * - AGENT_API_TOKEN 是可选的管理员 token，能访问所有房间，也能列出/创建房间。
 * - AGENT_ROOM_TOKENS 按房间发钥匙，只能访问对应房间。
 * - 两者都没配时返回 500；配了但格式错误也返回 500。
 */
export function requireAuth(request: Request, env: Env, roomId?: string): AuthResult {
  const master = (env.AGENT_API_TOKEN ?? '').trim();
  const rawRoomTokens = (env.AGENT_ROOM_TOKENS ?? '').trim();

  if (!master && !rawRoomTokens) {
    return {
      ok: false,
      status: 500,
      code: 'MISSING_CONFIG',
      message:
        '服务端还没有配置 AGENT_API_TOKEN 或 AGENT_ROOM_TOKENS。请至少配置一种 Agent Token。',
    };
  }

  const token = tokenFrom(request);
  if (!token) return unauthorized();

  // 管理员 token：所有房间 + 房间列表/创建
  if (master && safeEqual(token, master)) return { ok: true };

  // 没有房间号：只有管理员能列出/创建房间
  if (!roomId) {
    if (!master) {
      return {
        ok: false,
        status: 403,
        code: 'MASTER_TOKEN_REQUIRED',
        message:
          '列出或创建房间需要管理员 Token（AGENT_API_TOKEN）；按房间 Token 只能访问自己那个房间。',
      };
    }
    return unauthorized();
  }

  const roomTokens = parseRoomTokens(rawRoomTokens);
  if (roomTokens === null) {
    return {
      ok: false,
      status: 500,
      code: 'INVALID_CONFIG',
      message:
        'AGENT_ROOM_TOKENS 不是合法 JSON。格式示例：{"房间号":"token"} 或 {"房间号":["token1","token2"]}。',
    };
  }
  if (!master && Object.keys(roomTokens).length === 0) {
    return {
      ok: false,
      status: 500,
      code: 'MISSING_CONFIG',
      message: 'AGENT_ROOM_TOKENS 是空的，且没有配置 AGENT_API_TOKEN。',
    };
  }

  const allowed = roomTokens[roomId] ?? [];
  if (allowed.some((candidate) => safeEqual(token, candidate))) return { ok: true };
  return unauthorized();
}

export function isReadonly(env: Env): boolean {
  return (env.AGENT_READONLY ?? '').trim() === '1';
}

/** 把 [[path]] 参数统一成 ['rooms', 'xxx', ...] */
export function segmentsOf(params: Record<string, string | string[] | undefined>): string[] {
  const raw = params.path;
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split('/') : [];
  return list
    .map((item) => {
      try {
        return decodeURIComponent(item);
      } catch {
        return item;
      }
    })
    .filter((item) => item !== '');
}

export type JsonResult = { ok: true; value: unknown } | { ok: false; response: Response };

export async function readJsonBody(request: Request, env: Env): Promise<JsonResult> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: fail(env, request, 413, 'BODY_TOO_LARGE', '请求体太大，单次最多 1.5 MB。'),
    };
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, response: fail(env, request, 400, 'BAD_BODY', '无法读取请求体。') };
  }
  if (raw.length > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: fail(env, request, 413, 'BODY_TOO_LARGE', '请求体太大，单次最多 1.5 MB。'),
    };
  }
  if (!raw.trim()) return { ok: true, value: {} };

  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, response: fail(env, request, 400, 'BAD_JSON', '请求体不是合法 JSON。') };
  }
}

export function methodNotAllowed(env: Env, request: Request, allowed: string[]): Response {
  const response = fail(env, request, 405, 'METHOD_NOT_ALLOWED', `只支持 ${allowed.join(' / ')}。`);
  response.headers.set('Allow', allowed.join(', '));
  return response;
}
