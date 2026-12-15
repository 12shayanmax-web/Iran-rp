import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';

async function availablePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a local port.');
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}

function launchServer(port: number, databasePath: string, adminToken: string) {
  const child = spawn(
    process.execPath,
    ['--experimental-sqlite', '--import', 'tsx', 'server/render.ts'],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        DATABASE_PATH: databasePath,
        ADMIN_TOKEN: adminToken,
        ALLOWED_ORIGINS: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let logs = '';
  child.stdout.on('data', (chunk: Buffer) => { logs += chunk.toString(); });
  child.stderr.on('data', (chunk: Buffer) => { logs += chunk.toString(); });
  return { child, get logs() { return logs; } };
}

async function waitForHealth(port: number, child: ChildProcess, getLogs: () => string): Promise<void> {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Render server exited before becoming healthy.\n${getLogs()}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok && (await response.text()) === 'ok') return;
    } catch {
      // The service may still be opening its SQLite database and binding the port.
    }
    await new Promise((resolve) => setTimeout(resolve, 125));
  }
  throw new Error(`Render server did not become healthy.\n${getLogs()}`);
}

async function stopServer(child: ChildProcess, getLogs: () => string): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  const result = await Promise.race([
    exited,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
  ]);
  if (result === null) {
    child.kill('SIGKILL');
    throw new Error(`Render server did not shut down cleanly.\n${getLogs()}`);
  }
}

test(
  'Render Node adapter serves assets, accepts gameplay WebSocket joins and restores SQLite saves',
  { timeout: 45_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'iran-rp-render-test-'));
    const databasePath = join(directory, 'iran-rp.sqlite');
    const port = await availablePort();
    const adminToken = 'render-adapter-test-token';
    let server = launchServer(port, databasePath, adminToken);
    t.after(async () => {
      await stopServer(server.child, () => server.logs).catch(() => {});
      await rm(directory, { recursive: true, force: true });
    });

    await waitForHealth(port, server.child, () => server.logs);
    const base = `http://127.0.0.1:${port}`;
    const home = await fetch(base);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /<html/i);

    const status = (await (await fetch(`${base}/api/status`)).json()) as { players: number };
    assert.equal(status.players, 0);

    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const welcomed = new Promise<{ type: string; name: string }>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Gameplay join did not receive welcome.')), 8000);
      socket.on('message', (raw) => {
        const message = JSON.parse(raw.toString()) as { type: string; name?: string };
        if (message.type === 'welcome') {
          clearTimeout(timeout);
          resolve({ type: message.type, name: message.name || '' });
        }
      });
      socket.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });
    await once(socket, 'open');
    socket.send(JSON.stringify({ type: 'join', name: 'Render Persistence Test' }));
    const welcome = await welcomed;
    assert.equal(welcome.type, 'welcome');
    assert.equal(welcome.name, 'Render Persistence Test');

    const initialState = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Initial game state was not sent after join.')), 3000);
      const onMessage = (raw: Buffer) => {
        const message = JSON.parse(raw.toString()) as { type: string; players?: unknown[] };
        if (message.type !== 'state') return;
        clearTimeout(timeout);
        socket.off('message', onMessage);
        assert.ok(Array.isArray(message.players));
        assert.equal(message.players.length, 1);
        resolve();
      };
      socket.on('message', onMessage);
    });
    await initialState;

    const closed = once(socket, 'close');
    socket.close();
    await closed;

    await stopServer(server.child, () => server.logs);
    server = launchServer(port, databasePath, adminToken);
    await waitForHealth(port, server.child, () => server.logs);

    const savedResponse = await fetch(`${base}/api/admin/world`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(savedResponse.status, 200);
    const saved = (await savedResponse.json()) as { profiles?: unknown[] };
    assert.ok(Array.isArray(saved.profiles));
    assert.ok(saved.profiles.length >= 1, 'the joined player profile should survive a server restart');
  },
);
