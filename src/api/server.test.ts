/**
 * Engine route tests — drive the real Fastify app in-process via `inject` (no
 * network, no DB, no Stripe keys). Covers the §7 contract, the card-present
 * payment guards, and the idempotent record_tap reconciliation path.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from './server';

const MOSQUE = 'mosque_aln';
const OPERATOR = 'op_mosque';
const FUND = 'fund_zakat';

let app: FastifyInstance;

beforeAll(async () => {
  app = buildServer({ logger: false });
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

async function newSession(label = 'test'): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/session',
    payload: { mosqueId: MOSQUE, operatorId: OPERATOR, label },
  });
  expect(res.statusCode).toBe(200);
  return res.json().id as string;
}

describe('health + contract', () => {
  it('reports health with mock backend and no stripe', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', backend: 'mock', stripe: 'not_configured' });
  });

  it('runs the donate flow with the sandbox reader (confirmed/declined/cancelled)', async () => {
    const sid = await newSession();
    const confirmed = await app.inject({
      method: 'POST',
      url: `/session/${sid}/donate`,
      payload: { fundId: FUND, amountPence: 2500 },
    });
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json().status).toBe('confirmed');

    // Sandbox hooks: 1 → declined, 2 → cancelled.
    const declined = await app.inject({ method: 'POST', url: `/session/${sid}/donate`, payload: { fundId: FUND, amountPence: 1 } });
    expect(declined.json().status).toBe('declined');
    const cancelled = await app.inject({ method: 'POST', url: `/session/${sid}/donate`, payload: { fundId: FUND, amountPence: 2 } });
    expect(cancelled.json().status).toBe('cancelled');
  });

  it('serves funds and treasury for the seeded mosque', async () => {
    const funds = await app.inject({ method: 'GET', url: `/funds?mosqueId=${MOSQUE}` });
    expect(funds.statusCode).toBe(200);
    expect(Array.isArray(funds.json())).toBe(true);
    const treasury = await app.inject({ method: 'GET', url: `/treasury?mosqueId=${MOSQUE}` });
    expect(treasury.statusCode).toBe(200);
    expect(treasury.json().mosqueId).toBe(MOSQUE);
  });
});

describe('record_tap (reconciliation, idempotent by paymentIntentId)', () => {
  it('records a confirmed tap and dedupes a repeat of the same PaymentIntent', async () => {
    const sid = await newSession('tap');
    const body = { fundId: FUND, amountPence: 3300, paymentIntentId: 'pi_test_abc', paymentMethod: 'card_present' };

    const first = await app.inject({ method: 'POST', url: `/session/${sid}/record_tap`, payload: body });
    expect(first.statusCode).toBe(200);
    expect(first.json().status).toBe('confirmed');
    const id1 = first.json().donation.id;
    expect(first.json().donation.paymentIntentId).toBe('pi_test_abc');

    const second = await app.inject({ method: 'POST', url: `/session/${sid}/record_tap`, payload: body });
    expect(second.statusCode).toBe(200);
    expect(second.json().donation.id).toBe(id1); // idempotent — same donation, not a second

    // Exactly one donation landed in this fresh session.
    const state = await app.inject({ method: 'GET', url: `/session/${sid}` });
    expect(state.json().donationCount).toBe(1);
    expect(state.json().totalPence).toBe(3300);
  });

  it('rejects a tap with no paymentIntentId', async () => {
    const sid = await newSession();
    const res = await app.inject({
      method: 'POST',
      url: `/session/${sid}/record_tap`,
      payload: { fundId: FUND, amountPence: 1000 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('validation');
  });
});

describe('payment_intent guards (no Stripe key in test env)', () => {
  it('400 when idempotencyKey is missing', async () => {
    const sid = await newSession();
    const res = await app.inject({
      method: 'POST',
      url: `/session/${sid}/payment_intent`,
      payload: { amountPence: 2500, fundId: FUND, connectedAccountId: 'acct_x' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('validation');
  });

  it('400 on unsupported currency', async () => {
    const sid = await newSession();
    const res = await app.inject({
      method: 'POST',
      url: `/session/${sid}/payment_intent`,
      payload: { amountPence: 2500, fundId: FUND, connectedAccountId: 'acct_x', idempotencyKey: 'k1', currency: 'usd' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('404 for a non-existent session', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/session/nope/payment_intent`,
      payload: { amountPence: 2500, fundId: FUND, connectedAccountId: 'acct_x', idempotencyKey: 'k1' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('503 stripe_not_configured for valid input with no key', async () => {
    const sid = await newSession();
    const res = await app.inject({
      method: 'POST',
      url: `/session/${sid}/payment_intent`,
      payload: { amountPence: 2500, fundId: FUND, connectedAccountId: 'acct_x', idempotencyKey: 'k1' },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe('stripe_not_configured');
  });

  it('503 for connection_token and webhook without Stripe configured', async () => {
    const ct = await app.inject({ method: 'POST', url: '/terminal/connection_token' });
    expect(ct.statusCode).toBe(503);
    const wh = await app.inject({ method: 'POST', url: '/webhooks/stripe', payload: {} });
    expect(wh.statusCode).toBe(503);
  });
});
