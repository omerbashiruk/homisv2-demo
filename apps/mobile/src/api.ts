/**
 * Thin client for the Homis engine. Types are shared from @homis/core so the app
 * and server never drift. (The full contract HttpBackend in @homis/core can also
 * be wired here later; for the operator's narrow surface this is enough.)
 */

import type { Fund, Session } from '@homis/core';
import { API_BASE_URL, MOSQUE_ID, OPERATOR_ID } from './config';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let message = `request failed (${res.status})`;
    try {
      const payload = (await res.json()) as { message?: string };
      if (payload.message) message = payload.message;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

/** The Terminal SDK's tokenProvider — fetches a connection token from the engine. */
export async function fetchConnectionToken(): Promise<string> {
  const { secret } = await request<{ secret: string }>('POST', '/terminal/connection_token', {});
  return secret;
}

export function getFunds(): Promise<Fund[]> {
  return request<Fund[]>('GET', `/funds?mosqueId=${encodeURIComponent(MOSQUE_ID)}`);
}

/** Open an invisible collecting session (no session naming — see product direction). */
export function startSession(label = 'Tap to Pay'): Promise<Session> {
  return request<Session>('POST', '/session', { mosqueId: MOSQUE_ID, operatorId: OPERATOR_ID, label });
}

export interface CreatedIntent {
  id: string;
  clientSecret: string;
  draftRef: string;
}

export function createPaymentIntent(
  sessionId: string,
  input: { amountPence: number; fundId: string; connectedAccountId: string; idempotencyKey: string },
): Promise<CreatedIntent> {
  return request<CreatedIntent>('POST', `/session/${encodeURIComponent(sessionId)}/payment_intent`, input);
}

/**
 * Optimistically record a successful tap so the operator sees it immediately. The
 * Stripe webhook records the same donation durably; both are idempotent by
 * paymentIntentId, so this never double-counts.
 */
export function recordTap(
  sessionId: string,
  input: { fundId: string; amountPence: number; paymentIntentId: string; paymentMethod?: string },
): Promise<unknown> {
  return request('POST', `/session/${encodeURIComponent(sessionId)}/record_tap`, input);
}
