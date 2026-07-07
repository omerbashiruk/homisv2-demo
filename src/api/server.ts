/**
 * Fastify entrypoint (the engine). Serves the §7 contract (delegating to the same
 * @homis/core domain logic the app already runs) plus the card-present payment
 * routes for Stripe Terminal Tap to Pay. Point the native app / web app at this
 * with RAMADAN_CLOSE_BACKEND=http.
 */

import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { pathToFileURL } from 'node:url';
import { ApiError } from '@homis/core';
import { contractRoutes } from './routes/contract';
import { paymentRoutes } from './routes/payments';
import { stripeConfigured } from './stripe';

export function buildServer(opts: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? true });

  // Capture the raw JSON body (needed verbatim for Stripe webhook signature
  // verification) while still parsing JSON for every other route. The webhook
  // verifies rawBody itself, so we DON'T JSON.parse it — that decouples webhook
  // delivery from JSON-parseability (a malformed body must reach the handler as a
  // controlled 400, not a 500 that makes Stripe retry forever).
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString();
    (req as { rawBody?: string }).rawBody = raw;
    if (req.url.startsWith('/webhooks/stripe')) {
      done(null, {});
      return;
    }
    try {
      done(null, raw.length ? JSON.parse(raw) : {});
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  app.register(cors, { origin: true });

  // Map typed domain errors (ApiError) straight onto HTTP status + {code,message},
  // which is exactly what the contract's HttpBackend expects to read back.
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError) {
      reply.status(err.httpStatus).send({ code: err.code, message: err.message });
      return;
    }
    req.log.error(err);
    reply.status(500).send({ code: 'internal', message: 'internal server error' });
  });

  app.get('/health', async () => ({
    status: 'ok',
    service: 'homis',
    backend: process.env.RAMADAN_CLOSE_BACKEND ?? 'mock',
    stripe: stripeConfigured() ? 'configured' : 'not_configured',
  }));

  app.register(contractRoutes);
  app.register(paymentRoutes);

  return app;
}

async function start(): Promise<void> {
  const app = buildServer();
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '0.0.0.0';
  try {
    await app.listen({ port, host });
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

const isDirectRun = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (isDirectRun) {
  void start();
}
