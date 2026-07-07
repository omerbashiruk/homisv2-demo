/**
 * The REAL device-layer implementation of the @homis/core CardPresentReader seam,
 * driving Stripe Terminal "Tap to Pay" on the operator's own phone.
 *
 * It returns the same `ChargeResult` shape (`success | declined | cancelled`) the
 * sandbox reader returns, so the rest of the domain is unchanged — this is exactly
 * the swap src/payments/index.ts was built for.
 *
 * Charge flow (server creates the intent, device collects the tap):
 *   1. POST /session/:id/payment_intent  → Connect destination charge (server)
 *   2. retrievePaymentIntent(clientSecret)                            (device)
 *   3. collectPaymentMethod  → donor taps card / Apple Pay / Google Pay (device)
 *   4. confirmPaymentIntent  → auto-captures                          (device)
 * The webhook on the server is the durable source of truth for the donation.
 *
 * Reader connection is asynchronous: discoverReaders() only returns `{ error }`;
 * the discovered readers arrive via the onUpdateDiscoveredReaders callback, at
 * which point we connect to the built-in Tap to Pay reader. Observe `connected`.
 *
 * VERSION NOTE: @stripe/stripe-terminal-react-native is in active preview; method
 * names/signatures churn across versions. After `npm install`, run `npm run
 * typecheck` and reconcile this file with the installed SDK's types.
 */

import { useCallback, useRef } from 'react';
import { useStripeTerminal } from '@stripe/stripe-terminal-react-native';
import type { ChargeResult } from '@homis/core';
import { createPaymentIntent } from '../api';
import { MOSQUE_CONNECTED_ACCOUNT_ID, STRIPE_LOCATION_ID, USE_SIMULATED_READER } from '../config';

export function useTapToPay() {
  const connectingRef = useRef(false);

  const {
    initialize,
    discoverReaders,
    connectReader,
    retrievePaymentIntent,
    collectPaymentMethod,
    confirmPaymentIntent,
    connectedReader,
  } = useStripeTerminal({
    // Readers surface here (not from discoverReaders' return) — connect the first.
    onUpdateDiscoveredReaders: async (readers) => {
      if (connectingRef.current || connectedReader || readers.length === 0) return;
      connectingRef.current = true;
      try {
        await connectReader({
          discoveryMethod: 'tapToPay',
          reader: readers[0],
          locationId: STRIPE_LOCATION_ID,
        });
      } finally {
        connectingRef.current = false;
      }
    },
  });

  /** Initialise the SDK and start discovering the phone's built-in Tap to Pay reader. */
  const connect = useCallback(async (): Promise<void> => {
    const init = await initialize();
    if (init.error) throw new Error(`initialize: ${init.error.message}`);
    // simulated:true uses Stripe's built-in reader — no hardware/Apple needed (dev).
    const disc = await discoverReaders({ discoveryMethod: 'tapToPay', simulated: USE_SIMULATED_READER });
    if (disc.error) throw new Error(`discoverReaders: ${disc.error.message}`);
    // Connection completes asynchronously in onUpdateDiscoveredReaders; observe `connected`.
  }, [initialize, discoverReaders]);

  /** Collect one donation by tap. Returns the provider-neutral ChargeResult. */
  const charge = useCallback(
    async (sessionId: string, fundId: string, amountPence: number): Promise<ChargeResult> => {
      // Stable idempotency key for THIS attempt — reused across any internal retry
      // of the create call, so a flaky network can't double-charge.
      const idempotencyKey = `${sessionId}:${fundId}:${amountPence}:${Date.now()}`;
      const { clientSecret, id } = await createPaymentIntent(sessionId, {
        amountPence,
        fundId,
        connectedAccountId: MOSQUE_CONNECTED_ACCOUNT_ID,
        idempotencyKey,
      });

      const retrieved = await retrievePaymentIntent(clientSecret);
      if (retrieved.error || !retrieved.paymentIntent) {
        return { outcome: 'declined', reason: retrieved.error?.message ?? 'retrieve_failed' };
      }

      const collected = await collectPaymentMethod({ paymentIntent: retrieved.paymentIntent });
      if (collected.error) {
        const cancelled = collected.error.code === 'Canceled';
        return cancelled
          ? { outcome: 'cancelled' }
          : { outcome: 'declined', reason: collected.error.message };
      }

      const confirmed = await confirmPaymentIntent({ paymentIntent: collected.paymentIntent });
      if (confirmed.error) {
        return { outcome: 'declined', reason: confirmed.error.message };
      }

      return { outcome: 'success', providerTxnId: id };
    },
    [retrievePaymentIntent, collectPaymentMethod, confirmPaymentIntent],
  );

  return { connect, charge, connected: Boolean(connectedReader) };
}
