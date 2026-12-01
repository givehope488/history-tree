/**
 * Cloudflare Pages Functions 里用到的最小类型定义。
 * 不依赖 @cloudflare/workers-types：这里只用到标准 Request/Response。
 */

export const API_VERSION = '1.2.0';

export interface Env {
  /** Liveblocks 项目后台的 secret key；只放在 Cloudflare 环境变量里 */
  LIVEBLOCKS_SECRET_KEY?: string;
  /**
   * 可选的管理员 Token：能访问所有房间，也能列出/创建房间。
   * 只想按房间发钥匙时留空。
   */
  AGENT_API_TOKEN?: string;
  /**
   * 按房间发放的 Token，JSON 字符串：
   *   {"房间号":"token"} 或 {"房间号":["token1","token2"]}
   * 只能访问对应房间；不能列出/创建房间。
   */
  AGENT_ROOM_TOKENS?: string;
  /** 允许跨域的来源，默认 *；多个用英文逗号分隔 */
  AGENT_ALLOWED_ORIGIN?: string;
  /** 设为 "1" 时，Agent 接口只读 */
  AGENT_READONLY?: string;
}

export interface PagesContext {
  request: Request;
  env: Env;
  params: Record<string, string | string[] | undefined>;
}

/** 业务层错误：路由层统一转成 JSON 响应 */
export class DomainError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'DomainError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
