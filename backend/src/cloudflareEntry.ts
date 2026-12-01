import { handleAsNodeRequest } from 'cloudflare:node';
import { DurableObject } from 'cloudflare:workers';
import { isIP } from 'node:net';
import { createApp, prepareDatabase } from '../index.js';
import { createAppLogger } from './observability/logger.js';
import { createMockSmsProvider, createSmtpEmailProvider } from './outbox/notificationProvider.js';
import { parseCryptoConfig } from './security/crypto.js';
import { createDeliveryWorker, resolveAppBaseUrl } from './worker/deliveryWorker.js';
import mongoose from 'mongoose';

interface ExpressBinding {
  getByName(name: string): {
    fetch(request: Request): Promise<Response>;
    runScheduled(): Promise<void>;
  };
}

interface WorkerEnv extends Record<string, unknown> {
  EXPRESS_ORIGIN: ExpressBinding;
}

let nodeEnv: NodeJS.ProcessEnv | undefined;

function configureProcessEnv(bindings: WorkerEnv): NodeJS.ProcessEnv {
  if (!nodeEnv) {
    const strings = Object.entries(bindings).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
    Object.assign(process.env, Object.fromEntries(strings));
    // The public Worker overwrites the forwarding headers before the DO sees the request.
    process.env.TRUST_PROXY_HOPS = '1';
    nodeEnv = process.env;
  }
  return nodeEnv;
}

const originName = 'primary';

export class ExpressOrigin extends DurableObject<WorkerEnv> {
  private runtime?: { port: number; delivery: ReturnType<typeof createDeliveryWorker> };
  private cronCycle?: Promise<void>;

  private async getRuntime() {
    if (this.runtime) return this.runtime;
    // Keep the database client inside the Durable Object. Plain Workers cannot share
    // the underlying TCP connections across independent fetch and scheduled events.
    return this.ctx.blockConcurrencyWhile(async () => {
      if (this.runtime) return this.runtime;
      const env = configureProcessEnv(this.env);
      if (!env.CORS_ORIGINS?.trim() || !env.APP_BASE_URL?.trim()) {
        throw new Error('Missing Worker origin configuration.');
      }
      const logger = createAppLogger({ level: env.LOG_LEVEL });
      const providers = { email: createSmtpEmailProvider(env), sms: createMockSmsProvider() };
      const app = createApp(env, { providers, logger, knowledgeDirectory: '/bundle/ai/knowledge' });
      const delivery = createDeliveryWorker({
        crypto: parseCryptoConfig(env),
        providers,
        logger,
        appBaseUrl: resolveAppBaseUrl(env),
        async findSenderName(ownerId) {
          const user = await mongoose.connection.collection('users').findOne({ _id: new mongoose.Types.ObjectId(ownerId) });
          return typeof user?.name === 'string' && user.name ? user.name : 'ProtectHerZone user';
        },
      });

      await prepareDatabase(env);

      // The port is a routing key in workerd. It is not a public TCP listener.
      const server = app.listen(0);
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Could not start the Express adapter.');
      this.runtime = { port: address.port, delivery };
      return this.runtime;
    });
  }

  async fetch(request: Request) {
    const { port } = await this.getRuntime();
    return handleAsNodeRequest(port, request);
  }

  async runScheduled() {
    this.cronCycle ??= this.processBatch().finally(() => { this.cronCycle = undefined; });
    await this.cronCycle;
  }

  private async processBatch() {
    const { delivery } = await this.getRuntime();
    await delivery.processOverdueJourneys();
    await delivery.processDueDeliveries();
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const headers = new Headers(request.headers);
    const clientIp = headers.get('CF-Connecting-IP') || '';
    const url = new URL(request.url);
    headers.delete('X-Forwarded-Host');
    headers.set('X-Forwarded-For', isIP(clientIp) ? clientIp : '127.0.0.1');
    headers.set('X-Forwarded-Proto', url.protocol.slice(0, -1));
    try {
      return await env.EXPRESS_ORIGIN.getByName(originName).fetch(new Request(request, { headers }));
    } catch {
      console.error('Cloudflare Express origin unavailable.');
      return Response.json({ error: { message: 'Service temporarily unavailable.' } },
        { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  },

  scheduled(_controller: unknown, env: WorkerEnv, ctx: { waitUntil(promise: Promise<void>): void }) {
    ctx.waitUntil(env.EXPRESS_ORIGIN.getByName(originName).runScheduled().catch(() => {
      throw new Error('Cloudflare delivery and journey cycle failed.');
    }));
  },
};
