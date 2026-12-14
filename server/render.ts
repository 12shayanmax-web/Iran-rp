import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { Duplex } from 'node:stream';
import type { Socket as NetSocket } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import { WorldRuntime, type WorldRuntimeContext, type WorldRuntimeEnv } from './world.ts';

const databasePath = resolve(process.env.DATABASE_PATH || './data/iran-rp.sqlite');
const assetRoot = resolve(process.env.ASSETS_DIR || './dist');
const port = Number(process.env.PORT || 10000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port.');
}

await mkdir(dirname(databasePath), { recursive: true });

const database = new DatabaseSync(databasePath);
database.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');

function sqlResult<T>(rows: T[]) {
  return {
    [Symbol.iterator]: () => rows[Symbol.iterator](),
    toArray: () => rows.slice(),
    one: () => {
      if (rows.length !== 1) throw new Error(`Expected exactly one SQL row, received ${rows.length}.`);
      return rows[0];
    },
  };
}

const storage = {
  sql: {
    exec<T extends Record<string, string | number | ArrayBuffer | Uint8Array | null>>(
      query: string,
      ...bindings: (string | number | Uint8Array)[]
    ) {
      const statement = database.prepare(query);
      if (/^\s*(?:SELECT|WITH|PRAGMA)\b/i.test(query)) {
        return sqlResult(statement.all(...bindings) as T[]);
      }
      statement.run(...bindings);
      return sqlResult([] as T[]);
    },
  },
  transactionSync<T>(callback: () => T): T {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  },
  async setAlarm(_scheduledTime: number): Promise<void> {
    // Render uses a process timer for daily retention maintenance.
  },
};

const context: WorldRuntimeContext = {
  storage,
  blockConcurrencyWhile: async (callback) => callback(),
  waitUntil: (promise) => {
    void Promise.resolve(promise).catch((error) => {
      console.error('[iran-rp] background task failed:', error);
    });
  },
};

const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

async function serveAsset(request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return new Response('Bad path', { status: 400 });
  }
  if (pathname === '/') pathname = '/index.html';

  const target = resolve(assetRoot, `.${pathname}`);
  if (target !== assetRoot && !target.startsWith(assetRoot + sep)) {
    return new Response('Forbidden', { status: 403 });
  }

  try {
    if (!(await stat(target)).isFile()) return new Response('Not found', { status: 404 });
    const data = await readFile(target);
    const headers = new Headers({
      'Content-Type': contentTypes[extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': target.includes(`${sep}assets${sep}`)
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    });
    return new Response(request.method === 'HEAD' ? null : new Uint8Array(data), {
      status: 200,
      headers,
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Response('Not found', { status: 404 });
    throw error;
  }
}

const env: WorldRuntimeEnv = {
  ADMIN_TOKEN: process.env.ADMIN_TOKEN,
  ANALYTICS_READ_TOKEN: process.env.ANALYTICS_READ_TOKEN,
  SERVER_PASSWORD: process.env.SERVER_PASSWORD,
  SERVER_NAME: process.env.SERVER_NAME || 'Iran RP | Union District',
  STARTING_MONEY: process.env.STARTING_MONEY,
  SALARY_SECONDS: process.env.SALARY_SECONDS,
  JAIL_SECONDS: process.env.JAIL_SECONDS,
  LOG_RETENTION_DAYS: process.env.LOG_RETENTION_DAYS,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS || '',
  ASSETS: { fetch: serveAsset },
};

const world = new WorldRuntime(context, env);

function toRequest(req: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const url = new URL(req.url || '/', `http://${headers.get('host') || 'localhost'}`);
  const method = req.method || 'GET';
  const init: RequestInit & { duplex?: 'half' } = { method, headers };
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>;
    init.duplex = 'half';
  }
  return new Request(url, init);
}

async function sendResponse(response: Response, res: ServerResponse): Promise<void> {
  const secured = new Response(response.body, response);
  secured.headers.set('X-Content-Type-Options', 'nosniff');
  secured.headers.set('Referrer-Policy', 'same-origin');
  secured.headers.set('X-Frame-Options', 'SAMEORIGIN');
  secured.headers.set('Permissions-Policy', 'microphone=(self), camera=()');

  res.statusCode = secured.status;
  secured.headers.forEach((value, key) => res.setHeader(key, value));
  if (!secured.body) {
    res.end();
    return;
  }
  Readable.fromWeb(secured.body as import('node:stream/web').ReadableStream).pipe(res);
}

const httpServer = createServer((req, res) => {
  void (async () => {
    try {
      const response = await world.fetch(toRequest(req));
      await sendResponse(response, res);
    } catch (error) {
      console.error('[iran-rp] http request failed:', error);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal server error');
    }
  })();
});

const websocketServer = new WebSocketServer({
  noServer: true,
  clientTracking: true,
  maxPayload: 64 * 1024,
  perMessageDeflate: false,
});

function rejectUpgrade(socket: Duplex, response: Response): void {
  void response.text().then((body) => {
    if (socket.destroyed) return;
    const statusText = response.statusText || 'Request Rejected';
    socket.end(
      `HTTP/1.1 ${response.status} ${statusText}\r\n` +
        'Connection: close\r\n' +
        'Content-Type: application/json; charset=utf-8\r\n' +
        `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n` +
        body,
    );
  }).catch(() => socket.destroy());
}

httpServer.on('upgrade', (incoming, socket, head) => {
  (socket as NetSocket).setNoDelay(true);
  let request: Request;
  try {
    request = toRequest(incoming);
  } catch {
    socket.destroy();
    return;
  }

  void world.prepareSocket(request).then((admission) => {
    if (admission instanceof Response) {
      rejectUpgrade(socket, admission);
      return;
    }
    websocketServer.handleUpgrade(incoming, socket, head, (client) => {
      world.attachSocket(client as unknown as globalThis.WebSocket, admission);
      websocketServer.emit('connection', client, incoming);
    });
  }).catch((error) => {
    console.error('[iran-rp] websocket upgrade failed:', error);
    socket.destroy();
  });
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`[iran-rp] received ${signal}; saving world and closing connections`);
  try {
    await world.shutdown();
    for (const client of websocketServer.clients) client.terminate();
    await new Promise<void>((resolveClose) => websocketServer.close(() => resolveClose()));
    await new Promise<void>((resolveClose) => httpServer.close(() => resolveClose()));
  } finally {
    database.close();
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void shutdown(signal).catch((error) => {
      console.error('[iran-rp] shutdown failed:', error);
      database.close();
      process.exitCode = 1;
    });
  });
}

const dailyMaintenance = setInterval(() => {
  void world.alarm().catch((error) => console.error('[iran-rp] daily maintenance failed:', error));
}, 24 * 60 * 60 * 1000);
dailyMaintenance.unref();

httpServer.listen(port, '0.0.0.0', () => {
  console.info(`[iran-rp] Render server listening on 0.0.0.0:${port}`);
});
