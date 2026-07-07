/**
 * Card-present payment seam (§4). Provider-neutral by design: the domain calls a
 * `CardPresentReader` and never knows which acquirer is behind it.
 *
 * Today a deterministic sandbox reader stands in so the whole donate flow is
 * exercisable with no hardware. The REAL device layer — Stripe Terminal
 * "Tap to Pay" running on the operator's own phone, no separate reader — lives in
 * `apps/mobile` and implements this same interface, injected there. (This is the
 * swap this seam was always built for; it used to be sketched as a Zettle reader.)
 *
 * The fund tag is NEVER the provider's — it is attached by us at save time (§4.4)
 * and joined to the provider transaction by our own `reference`.
 */

import { randomId } from '../core/runtime';
import type { FundId, Money, ReaderStatus, UUID } from '../core/types';

export interface CardPresentChargeInput {
  amountPence: Money;
  /** Internal draft reference — our idempotency key, not the provider's. */
  reference: string;
}

export type ChargeOutcome = 'success' | 'declined' | 'cancelled';

export interface ChargeResult {
  outcome: ChargeOutcome;
  /** Provider transaction id (e.g. a Stripe PaymentIntent / charge id). */
  providerTxnId?: string;
  reason?: string;
}

export interface ProviderRefund {
  refundId: string;
}

/**
 * The device-layer seam. `SandboxCardPresentReader` implements it for
 * dev/test/web; `apps/mobile` implements it with Stripe Terminal Tap to Pay on a
 * real phone.
 */
export interface CardPresentReader {
  getStatus(): ReaderStatus;
  pair(): Promise<ReaderStatus>;
  charge(input: CardPresentChargeInput): Promise<ChargeResult>;
  refund(providerTxnId: string | undefined, amountPence: Money): Promise<ProviderRefund>;
}

/**
 * Deterministic sandbox reader. Test hooks so every branch is reachable:
 *   amountPence === 1 → declined
 *   amountPence === 2 → cancelled
 *   otherwise         → success
 */
export class SandboxCardPresentReader implements CardPresentReader {
  private connected = true;
  private readonly readerName = 'Tap to Pay (sandbox)';

  getStatus(): ReaderStatus {
    return { connected: this.connected, readerName: this.connected ? this.readerName : undefined };
  }

  async pair(): Promise<ReaderStatus> {
    this.connected = true;
    return this.getStatus();
  }

  async charge(input: CardPresentChargeInput): Promise<ChargeResult> {
    if (input.amountPence === 1) return { outcome: 'declined', reason: 'card_declined' };
    if (input.amountPence === 2) return { outcome: 'cancelled' };
    return { outcome: 'success', providerTxnId: `sb_${randomId()}` };
  }

  async refund(_providerTxnId: string | undefined, _amountPence: Money): Promise<ProviderRefund> {
    return { refundId: `rfnd_sb_${randomId()}` };
  }
}

/** Process-wide sandbox reader. The real Stripe Terminal bridge replaces this in apps/mobile. */
export const sandboxReader: CardPresentReader = new SandboxCardPresentReader();

// ---------------------------------------------------------------------------
// §4.3 named surface — the thin reader-facing primitives the backend calls. The
// orchestration (persisting the Donation, attaching the fund tag) lives in the
// use-case layer (the backend), not here.
// ---------------------------------------------------------------------------

export function isReaderConnected(): boolean {
  return sandboxReader.getStatus().connected;
}

export async function pairReader(): Promise<void> {
  await sandboxReader.pair();
}

export async function chargeForDonation(
  _fund: FundId,
  amountPence: Money,
  sessionId: UUID,
): Promise<ChargeResult> {
  const reference = `draft_${sessionId}_${randomId()}`;
  return sandboxReader.charge({ amountPence, reference });
}

export async function refundDonationCharge(
  providerTxnId: string,
  amountPence: Money,
): Promise<ProviderRefund> {
  return sandboxReader.refund(providerTxnId, amountPence);
}
