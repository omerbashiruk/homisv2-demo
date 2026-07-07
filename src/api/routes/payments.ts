/**
 * Card-present payment routes — the server side of Stripe Terminal "Tap to Pay".
 *
 * Flow: the operator's phone (apps/mobile) fetches a connection token here, then
 * asks this server to create a card_present PaymentIntent as a Connect
 * DESTINATION CHARGE (the only pattern Tap to Pay supports with Connect): the
 * PaymentIntent is created on the PLATFORM account but routed to the mosque's
 * connected account via on_behalf_of + transfer_data[destination], with the Homis
 * fee as application_fee_amount. The phone then collects + confirms the tap.
 *
 * Money truth comes from webhooks, never the device — they are signature-verified
 * and must be processed idempotently (Stripe retries and reorders them).
 *
 * SECURITY TODO(auth): every route here is currently UNAUTHENTICATED because the
 * app's auth is still mocked. Before production, gate /terminal/connection_token,
 * /session/:id/payment_intent, and the /connect/* routes behind operator/mosque
 * auth, and derive connectedAccountId from the authenticated mosque (not the body).
 */

import type { FastifyInstance } from 'fastify';
import { ApiError, getSession, recordTapDonation } from '@homis/core';
import { computeApplicationFeePence, getStripe, stripeConfigured } from '../stripe';

interface PaymentIntentBody {
  amountPence: number;
  fundId: string;
  /** The mosque's Stripe Connect account — donations settle here. */
  connectedAccountId: string;
  currency?: string;
  /** REQUIRED stable idempotency key for this tap attempt (set by the device). */
  idempotencyKey: string;
}

// Guards. The fee is ALWAYS computed server-side — never trusted from the client.
const ALLOWED_CURRENCIES = new Set(['gbp']);
const MAX_DONATION_PENCE = Number(process.env.HOMIS_MAX_DONATION_PENCE ?? '1000000'); // £10,000

export async function paymentRoutes(app: FastifyInstance): Promise<void> {
  // The Terminal SDK on the phone calls this to authenticate (platform key; no
  // Stripe-Account header — the destination-charge model handles routing).
  app.post('/terminal/connection_token', async () => {
    const stripe = getStripe();
    const token = await stripe.terminal.connectionTokens.create();
    return { secret: token.secret };
  });

  // Create a card_present PaymentIntent for a tap, as a Connect destination charge.
  app.post<{ Params: { id: string }; Body: PaymentIntentBody }>(
    '/session/:id/payment_intent',
    async (req) => {
      const sessionId = req.params.id;
      const b = req.body;
      if (!b || !Number.isInteger(b.amountPence) || b.amountPence <= 0) {
        throw new ApiError('validation', 'amountPence must be a positive integer (pence)', 400);
      }
      if (b.amountPence > MAX_DONATION_PENCE) {
        throw new ApiError('validation', `amountPence exceeds the maximum (${MAX_DONATION_PENCE})`, 400);
      }
      if (!b.connectedAccountId) {
        throw new ApiError('validation', 'connectedAccountId is required (the mosque receives the funds)', 400);
      }
      if (!b.idempotencyKey) {
        throw new ApiError('validation', 'idempotencyKey is required (stable per tap attempt)', 400);
      }
      const currency = (b.currency ?? 'gbp').toLowerCase();
      if (!ALLOWED_CURRENCIES.has(currency)) {
        throw new ApiError('validation', `unsupported currency: ${currency}`, 400);
      }
      // Validate the session exists (throws 404 if not) before charging.
      await getSession(sessionId);

      const stripe = getStripe();
      // Fee is computed server-side ONLY — the client cannot reduce or bypass it.
      const applicationFee = computeApplicationFeePence(b.amountPence);

      const intent = await stripe.paymentIntents.create(
        {
          amount: b.amountPence,
          currency,
          payment_method_types: ['card_present'],
          capture_method: 'automatic',
          on_behalf_of: b.connectedAccountId,
          transfer_data: { destination: b.connectedAccountId },
          ...(applicationFee > 0 ? { application_fee_amount: applicationFee } : {}),
          metadata: { sessionId, fundId: b.fundId, draftRef: b.idempotencyKey },
        },
        { idempotencyKey: b.idempotencyKey },
      );

      return { id: intent.id, clientSecret: intent.client_secret, draftRef: b.idempotencyKey };
    },
  );

  // ---- Stripe Connect (Express) onboarding for a mosque ----
  // SECURITY TODO(auth): authenticate; validate returnUrl/refreshUrl against an
  // allowlist of known app origins to prevent open-redirect-style abuse.
  app.post<{ Body: { mosqueId: string; email?: string; businessName?: string } }>(
    '/connect/accounts',
    async (req) => {
      const stripe = getStripe();
      const b = req.body ?? { mosqueId: '' };
      const account = await stripe.accounts.create({
        type: 'express',
        country: 'GB',
        business_type: 'non_profit',
        ...(b.email ? { email: b.email } : {}),
        ...(b.businessName ? { business_profile: { name: b.businessName } } : {}),
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        metadata: { mosqueId: b.mosqueId },
      });
      return { accountId: account.id };
    },
  );

  app.get<{ Querystring: { accountId: string; returnUrl: string; refreshUrl: string } }>(
    '/connect/onboarding_link',
    async (req) => {
      const stripe = getStripe();
      const { accountId, returnUrl, refreshUrl } = req.query;
      if (!accountId) throw new ApiError('validation', 'accountId is required', 400);
      const link = await stripe.accountLinks.create({
        account: accountId,
        refresh_url: refreshUrl,
        return_url: returnUrl,
        type: 'account_onboarding',
      });
      return { url: link.url };
    },
  );

  // ---- Webhook: the source of truth for settlement ----
  app.post('/webhooks/stripe', async (req, reply) => {
    if (!stripeConfigured()) {
      return reply.status(503).send({ code: 'stripe_not_configured', message: 'webhooks unavailable' });
    }
    const stripe = getStripe();
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    const sig = req.headers['stripe-signature'];
    const raw = (req as { rawBody?: string }).rawBody;
    if (!secret || typeof sig !== 'string' || raw === undefined) {
      return reply.status(400).send({ code: 'invalid_webhook', message: 'missing signature, secret, or raw body' });
    }

    let event: import('stripe').Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(raw, sig, secret);
    } catch (err) {
      req.log.error({ err }, 'stripe signature verification failed');
      return reply.status(400).send({ code: 'invalid_signature', message: 'signature verification failed' });
    }

    // Durable side of the reconciliation loop. recordTapDonation is idempotent by
    // paymentIntentId, so this is safe alongside the device's optimistic call and
    // safe under Stripe's retries/reordering.
    //
    // P5 TODO: also dedupe by event.id, enrich feePence/netPence from the
    // BalanceTransaction (expand latest_charge.balance_transaction), and handle
    // charge.refunded → refunded + payout.paid → Treasury reconciliation. With a
    // durable (Prisma) backend, a failed write here should return non-2xx so Stripe
    // retries; the in-memory backend can't, so we log and 200.
    try {
      if (event.type === 'payment_intent.succeeded') {
        const pi = event.data.object as import('stripe').Stripe.PaymentIntent;
        const sessionId = pi.metadata?.sessionId;
        const fundId = pi.metadata?.fundId;
        const chargeId = typeof pi.latest_charge === 'string' ? pi.latest_charge : pi.latest_charge?.id;
        if (sessionId && fundId) {
          await recordTapDonation(sessionId, {
            fundId,
            amountPence: pi.amount,
            paymentIntentId: pi.id,
            chargeId,
            paymentMethod: 'card_present',
            currency: pi.currency,
          });
          req.log.info({ id: pi.id }, 'tap donation recorded from webhook');
        } else {
          req.log.warn({ id: pi.id }, 'payment_intent.succeeded missing sessionId/fundId metadata');
        }
      } else {
        req.log.info({ type: event.type, id: event.id }, 'stripe event received (no handler yet)');
      }
    } catch (err) {
      req.log.error({ err, type: event.type }, 'webhook processing failed (logged; in-memory backend cannot retry)');
    }

    return reply.status(200).send({ received: true });
  });
}
