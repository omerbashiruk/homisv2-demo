/**
 * Runtime config. Values come from EXPO_PUBLIC_* env vars (inlined into the
 * bundle at build time); the fallbacks point at a local engine + the seeded demo
 * mosque so the app is runnable in development. In production these come from the
 * authenticated mosque, not constants.
 */

function env(key: string, fallback: string): string {
  const v = (process.env as Record<string, string | undefined>)[key];
  return v && v.length > 0 ? v : fallback;
}

/** Base URL of the Homis engine (the Fastify server in the repo root). */
export const API_BASE_URL = env('EXPO_PUBLIC_API_BASE_URL', 'http://localhost:8081');

/** The mosque tenant id (used for read calls like funds). */
export const MOSQUE_ID = env('EXPO_PUBLIC_MOSQUE_ID', 'mosque_aln');

/** Shared collecting operator account for the device (no per-person tracking). */
export const OPERATOR_ID = env('EXPO_PUBLIC_OPERATOR_ID', 'op_mosque');

/**
 * The mosque's Stripe Connect (Express) account id — donations settle here.
 * Required for real taps (the destination of the Connect charge).
 */
export const MOSQUE_CONNECTED_ACCOUNT_ID = env('EXPO_PUBLIC_CONNECTED_ACCOUNT_ID', '');

/** Stripe Terminal Location id the Tap to Pay reader binds to. */
export const STRIPE_LOCATION_ID = env('EXPO_PUBLIC_STRIPE_LOCATION_ID', '');

/**
 * Use Stripe's built-in SIMULATED reader instead of the phone's real NFC. Lets
 * the whole discover → connect → collect → confirm flow run in a dev build with
 * no card, no eligible device, and no Apple approval. Set EXPO_PUBLIC_USE_SIMULATED_READER=1.
 */
export const USE_SIMULATED_READER = env('EXPO_PUBLIC_USE_SIMULATED_READER', '') === '1';
