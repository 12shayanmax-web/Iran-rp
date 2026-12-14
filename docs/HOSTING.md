# Render hosting

Iran RP can run on Render as a Node.js web service. The game simulation, account system, moderation, analytics and proximity voice share one server process. The browser connects to the same host for HTTP, gameplay WebSocket (`/ws`) and voice WebSocket (`/voice`).

## Render service settings

Use these settings when creating or updating the Render web service:

- **Branch:** `main`
- **Region:** Frankfurt
- **Build command:** `npm ci --include=dev && npm run build`
- **Start command:** `npm run start:render`
- **Health check path:** `/health`
- **Runtime:** Node.js 22.12 or newer

The repository includes a `render.yaml` Blueprint with these defaults. If you already created the service manually, update its build and start commands in the Render dashboard; adding the Blueprint file does not automatically change an existing manually-created service.

## Environment variables

Set private values in the Render dashboard, never in Git:

- `ADMIN_TOKEN`: a long, random operator token for server administration and backups.
- `ANALYTICS_READ_TOKEN`: a separate read-only token for analytics and logs.
- `SERVER_PASSWORD`: optional; leave unset to allow players to join without a server password.
- `ALLOWED_ORIGINS`: optional comma-separated list of extra allowed origins. Same-origin requests work by default.
- `DATABASE_PATH`: SQLite file path. The default Blueprint value is `./data/iran-rp.sqlite`.

The server listens on Render's `PORT` environment variable and binds to `0.0.0.0`. It serves the built Vite assets, health endpoint, account/admin APIs and both WebSocket endpoints from one service.

## Important data persistence limitation

Render Free services have an ephemeral filesystem and can spin down after inactivity. This means SQLite world data, accounts, bans and logs can be lost when a free instance restarts, spins down or redeploys. The free service is suitable for testing, not as the only long-term save location for a persistent roleplay world.

For persistent local SQLite storage, use a paid Render service with a persistent disk mounted at `/var/data`, then set:

```text
DATABASE_PATH=/var/data/iran-rp.sqlite
```

A persistent disk is attached at runtime, so the build step must not try to write to it. Keep the service to one instance while using its SQLite file.

## Local development and Cloudflare

Local development and the optional Cloudflare deployment remain available:

- `npm run dev` starts the local Wrangler Worker development environment.
- `npm run start:worker` starts Wrangler directly.
- `npm run deploy` builds and deploys the Cloudflare Worker.

The Render entry point uses the shared `WorldRuntime` and does not run Wrangler's local development server as a production service.
