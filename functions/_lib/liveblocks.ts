import { DomainError, type Env } from './types';

const API_BASE = 'https://api.liveblocks.io/v2';

function secretKey(env: Env): string {
  const key = (env.LIVEBLOCKS_SECRET_KEY ?? '').trim();
  if (!key) {
    throw new DomainError(
      500,
      'MISSING_CONFIG',
      '服务端还没有配置 LIVEBLOCKS_SECRET_KEY。请到 Liveblocks 后台复制 secret key，加到 Cloudflare 环境变量里。',
    );
  }
  return key;
}

function authHeaders(env: Env): Record<string, string> {
  return { Authorization: `Bearer ${secretKey(env)}` };
}

async function upstreamError(response: Response): Promise<DomainError> {
  let code = '';
  let message = response.statusText || `HTTP ${response.status}`;
  try {
    const body = (await response.json()) as { error?: string; message?: string; suggestion?: string };
    code = body.error ?? '';
    message = body.message ?? message;
    if (body.suggestion) message = `${message} ${body.suggestion}`;
  } catch {
    /* 非 JSON 响应，保留默认信息 */
  }
  return new DomainError(502, 'UPSTREAM_ERROR', `Liveblocks 返回 ${response.status}：${message}`, {
    upstreamStatus: response.status,
    upstreamCode: code || undefined,
  });
}

/** 读取房间的 Yjs 文档（二进制 update）；房间不存在时返回 null */
export async function getRoomBinary(env: Env, roomId: string): Promise<Uint8Array | null> {
  const response = await fetch(
    `${API_BASE}/rooms/${encodeURIComponent(roomId)}/ydoc-binary`,
    { headers: authHeaders(env) },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw await upstreamError(response);
  return new Uint8Array(await response.arrayBuffer());
}

/** 把一个 Yjs 二进制 update 合并到房间里 */
export async function sendRoomUpdate(env: Env, roomId: string, update: Uint8Array): Promise<void> {
  const response = await fetch(`${API_BASE}/rooms/${encodeURIComponent(roomId)}/ydoc`, {
    method: 'PUT',
    headers: {
      ...authHeaders(env),
      'Content-Type': 'application/octet-stream',
    },
    body: update as unknown as BodyInit,
  });
  if (!response.ok) throw await upstreamError(response);
}

/** 创建房间；已存在时按 idempotent 返回原房间 */
export async function createRoom(env: Env, roomId: string): Promise<void> {
  const response = await fetch(`${API_BASE}/rooms?idempotent`, {
    method: 'POST',
    headers: {
      ...authHeaders(env),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: roomId,
      // 和网页端匿名房间保持一致：拿到链接的人都能编辑
      defaultAccesses: ['*:write'],
    }),
  });
  if (!response.ok) throw await upstreamError(response);
}

export async function roomExists(env: Env, roomId: string): Promise<boolean> {
  const response = await fetch(`${API_BASE}/rooms/${encodeURIComponent(roomId)}`, {
    headers: authHeaders(env),
  });
  if (response.status === 404) return false;
  if (!response.ok) throw await upstreamError(response);
  return true;
}

export interface RoomSummary {
  id: string;
  createdAt?: string;
  lastConnectionAt?: string;
  metadata?: Record<string, unknown>;
}

/** 列出项目里的房间，方便 Agent 先发现再读取 */
export async function listRooms(env: Env, limit = 50): Promise<RoomSummary[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 50, 1), 100);
  const response = await fetch(`${API_BASE}/rooms?limit=${safeLimit}`, {
    headers: authHeaders(env),
  });
  if (!response.ok) throw await upstreamError(response);
  const body = (await response.json()) as {
    data?: Array<{ id?: unknown; createdAt?: unknown; lastConnectionAt?: unknown; metadata?: unknown }>;
  };
  const out: RoomSummary[] = [];
  for (const room of body.data ?? []) {
    if (typeof room.id !== 'string') continue;
    out.push({
      id: room.id,
      createdAt: typeof room.createdAt === 'string' ? room.createdAt : undefined,
      lastConnectionAt: typeof room.lastConnectionAt === 'string' ? room.lastConnectionAt : undefined,
      metadata:
        room.metadata && typeof room.metadata === 'object'
          ? (room.metadata as Record<string, unknown>)
          : undefined,
    });
  }
  return out;
}
