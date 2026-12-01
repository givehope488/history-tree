import { onRequest } from '../functions/api/agent/[[path]].ts';
import type { Env } from '../functions/_lib/types';

/**
 * Cloudflare Worker 入口。
 *
 * 当前线上是 Worker + 静态资源，不是 Pages，所以 functions/ 不会自动变成路由。
 * 这里把 /api/agent 和 /api/agent/* 交给现有的 Pages Functions 路由处理，
 * 其余请求交给 ASSETS（Vite 构建产物，带 SPA 回退）。
 */
interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

interface WorkerEnv extends Env {
  ASSETS: AssetFetcher;
}

const API_PREFIX = '/api/agent';

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const isApi =
      url.pathname === API_PREFIX || url.pathname.startsWith(`${API_PREFIX}/`);

    if (!isApi) return env.ASSETS.fetch(request);

    const rest = url.pathname.slice(API_PREFIX.length).replace(/^\/+/, '');
    return onRequest({
      request,
      env,
      params: { path: rest ? rest.split('/') : [] },
    });
  },
};
