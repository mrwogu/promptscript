import Fastify from 'fastify';
import fastifyCors from '@fastify/cors';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyWebsocket from '@fastify/websocket';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { registerHealthRoute } from './routes/health.js';
import { registerConfigRoute } from './routes/config.js';
import { registerRoutes } from './routes/files.js';
import { createFileWatcher, type FileWatchEvent } from './watcher.js';
import { resolveWatchPaths } from './source-dirs.js';
import { closeRefusedUpgrade, createHostGuard, isLoopbackHost } from './host-guard.js';
import type { ServerOptions } from './types.js';

export async function createServer(options: ServerOptions): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: 1_048_576,
    // A malformed URL is refused before any hook runs.
    frameworkErrors: (error, request, reply) => {
      // The reply type here is generic, which send() cannot take.
      const refused: FastifyReply = reply;
      closeRefusedUpgrade(request, refused);
      refused.status(error.statusCode ?? 400).send({ error: error.message });
    },
  });

  // Registered before the plugins, so it also covers preflight requests and
  // WebSocket upgrades.
  app.addHook('onRequest', createHostGuard(options.host));

  await app.register(fastifyCors, {
    // The playground sends the ETag of a file back as If-Match
    exposedHeaders: ['ETag'],
    origin: options.corsOrigin,
    // The default leaves out PUT and DELETE, so the browser blocked every save.
    methods: options.readOnly ? ['GET', 'HEAD'] : ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'],
  });

  await app.register(fastifyRateLimit, { max: 1000, timeWindow: '1 minute' });
  await app.register(fastifyWebsocket, {
    options: {
      // Validate Origin header to prevent cross-origin WebSocket connections.
      // Browser WebSockets don't enforce CORS, so we must check server-side.
      verifyClient: (info, callback) => {
        const origin = info.req.headers.origin;
        if (origin && origin !== options.corsOrigin && options.corsOrigin !== '*') {
          callback(false, 403, 'Origin not allowed');
          return;
        }
        callback(true);
      },
    },
  });

  registerHealthRoute(app);
  registerConfigRoute(
    app,
    {
      mode: options.readOnly ? 'readonly' : 'readwrite',
      workspace: options.workspace,
    },
    options.workspace
  );
  registerRoutes(app, options.workspace, options.readOnly);

  const clients = new Set<import('ws').WebSocket>();

  app.get('/ws', { websocket: true }, (socket) => {
    clients.add(socket);
    socket.on('close', () => clients.delete(socket));
  });

  const watchPaths = await resolveWatchPaths(options.workspace);
  const watcher = createFileWatcher(options.workspace, watchPaths, (event: FileWatchEvent) => {
    const message = JSON.stringify(event);
    for (const client of clients) {
      if (client.readyState === 1) {
        client.send(message);
      }
    }
  });

  app.addHook('onClose', async () => {
    await watcher.close();
    for (const client of clients) {
      client.close();
    }
  });

  return app;
}

export async function startServer(options: ServerOptions): Promise<void> {
  const app = await createServer(options);

  const shutdown = (): void => {
    // Force exit after 3s if graceful close hangs (e.g. polling watcher)
    const forceTimer = setTimeout(() => process.exit(0), 3000);
    forceTimer.unref();
    const exit = (code: number): void => {
      clearTimeout(forceTimer);
      process.exit(code);
    };
    app.close().then(
      () => exit(0),
      () => exit(1)
    );
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  try {
    await app.listen({ port: options.port, host: options.host });
  } catch (err: unknown) {
    if (
      err instanceof Error &&
      'code' in err &&
      (err as NodeJS.ErrnoException).code === 'EADDRINUSE'
    ) {
      console.error(`Port ${options.port} is already in use. Try --port <alternative>`);
      process.exit(1);
    }
    throw err;
  }

  if (!isLoopbackHost(options.host)) {
    const access = options.readOnly ? 'can read' : 'can read and change';
    const advice = options.readOnly
      ? 'Bind to 127.0.0.1 if you do not need remote access.'
      : 'Use --read-only or bind to 127.0.0.1.';
    console.warn(
      `\nWARNING: prs serve has no authentication. Anyone who can reach ` +
        `${options.host}:${options.port} ${access} your source files. ${advice}`
    );
  }

  const displayHost = options.host === '0.0.0.0' ? 'localhost' : options.host;
  const playgroundUrl = `https://getpromptscript.dev/playground/?server=${displayHost}:${options.port}`;

  console.log(`\nPromptScript server running at http://${displayHost}:${options.port}`);
  console.log(`Open playground: ${playgroundUrl}`);
  console.log(
    `\nAll compilation happens locally in your browser — no data is sent to any external server.`
  );
}
