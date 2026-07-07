/**
 * Stripe client + platform-fee config for the engine.
 *
 * Lazily constructed so the server boots in environments with NO Stripe keys
 * (CI, the sandbox-reader dev flow): payment endpoints then return a clear
 * `stripe_not_configured` error instead of crashing at startup.
 */

import Stripe from 'stripe';
import { ApiError } from '@homis/core';

let cached: Stripe | null = null;

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new ApiError(
      'stripe_not_configured',
      'STRIPE_SECRET_KEY is not set — card-present payments are unavailable in this environment.',
      503,
    );
  }
  if (!cached) cached = new Stripe(key);
  return cached;
}

/**
 * Homis platform fee, in addition to Stripe's own processing fee. Configured via
 * env so it can be tuned per environment. On a destination charge this becomes
 * `application_fee_amount` — what the platform retains from the mosque's donation.
 */
const PLATFORM_FEE_BPS = Number(process.env.HOMIS_PLATFORM_FEE_BPS ?? '0');
const PLATFORM_FEE_FIXED_PENCE = Number(process.env.HOMIS_PLATFORM_FEE_FIXED_PENCE ?? '0');

export function computeApplicationFeePence(amountPence: number): number {
  const pct = Math.round((amountPence * PLATFORM_FEE_BPS) / 10_000);
  return pct + PLATFORM_FEE_FIXED_PENCE;
}
