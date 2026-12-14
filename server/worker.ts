import { maybeMarkdown } from './markdown-negotiation.ts';
import { DurableObject } from 'cloudflare:workers';
import { WorldRuntime, type WorldRuntimeContext, type WorldRuntimeEnv } from './world.ts';

type WorkerEnv = Env & {
  ADMIN_TOKEN?: string;
  ANALYTICS_READ_TOKEN?: string;
  SERVER_PASSWORD?: string;
};

export class World extends DurableObject<WorkerEnv> {
  private readonly runtime: WorldRuntime;

  constructor(ctx: DurableObjectState, env: WorkerEnv) {
    super(ctx, env);
    this.runtime = new WorldRuntime(ctx as unknown as WorldRuntimeContext, env as unknown as WorldRuntimeEnv);
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/ws' || path === '/voice') {
      const admission = await this.runtime.prepareSocket(request);
      if (admission instanceof Response) return admission;
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.binaryType = 'arraybuffer';
      server.accept();
      this.runtime.attachSocket(server, admission);
      return new Response(null, { status: 101, webSocket: client });
    }
    return this.runtime.fetch(request);
  }

  alarm(): Promise<void> {
    return this.runtime.alarm();
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    try {
      const path = new URL(request.url).pathname;
      if (request.body) {
        const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
        ctx.waitUntil(request.body.pipeTo(writable).catch(() => {}));
        request = new Request(request, { body: readable });
      }
      const response =
        ['/', '/index.html', '/ws', '/voice', '/health'].includes(path) || path.startsWith('/api/')
          ? await env.WORLD.get(env.WORLD.idFromName('official')).fetch(request)
          : await maybeMarkdown(request, await env.ASSETS.fetch(request));
      if (response.status === 101) return response;
      const secured = new Response(response.body, response);
      secured.headers.set('X-Content-Type-Options', 'nosniff');
      secured.headers.set('Referrer-Policy', 'same-origin');
      secured.headers.set('X-Frame-Options', 'SAMEORIGIN');
      secured.headers.set('Permissions-Policy', 'microphone=(self), camera=()');
      return secured;
    } catch {
      console.error(JSON.stringify({ event: 'worker_request_failed' }));
      return Response.json({ error: 'World unavailable' }, { status: 503 });
    }
  },
} satisfies ExportedHandler<WorkerEnv>;
