# Homis Tap to Pay — architecture & go-live

The web app cannot accept contactless taps (browsers have no NFC/Secure-Element
access). "Phone-to-phone like Zettle" = the **operator's phone is the card reader**;
the donor taps a card or their phone wallet on it. That requires a **native app** +
a payment provider's SDK. This repo now has the foundation for it.

> **iOS-first (2026-06-21 pivot).** Target is **Tap to Pay on iPhone**, built via
> **Expo EAS** cloud builds (no local Xcode needed). Android config remains in the
> repo but is not the active target.

## Stack

| Layer | Choice |
|---|---|
| Payments | **Stripe Terminal — Tap to Pay on iPhone**, already a dependency |
| Mobile | **React Native via Expo**, built with **EAS** (cloud; no local Xcode) — `apps/mobile` |
| Settlement | **Stripe Connect, Express, destination charges** — each mosque gets its own funds; Homis never holds money |
| Backend | the existing **Fastify + Prisma engine** (root `src/api`) |

## Fastest path to a real tap on an iPhone

1. **Apple Developer Program — Organization** (D-U-N-S; 1–2+ wks if you don't have
   one). Required for the entitlement; Individual tier can't get it. ~$99/yr.
2. **Request the development Tap to Pay entitlement** (~1–2 business days). This
   alone unlocks **real taps in a dev build** — no waiting for the distribution review.
3. **Stripe** test-mode keys + a Terminal `Location` (minutes).
4. **EAS build** the dev client onto a registered **iPhone XS+** (`npm run device`
   then `npm run build:ios` — cloud, no Xcode), add the entitlement to
   `app.json` `ios.entitlements`, tap.

The long pole is the Apple **Organization** account (D-U-N-S). Until it lands, the
**web demo** shows the full product flow. See `apps/mobile/README.md` for commands.

## What changed in this repo

- **`packages/core` (`@homis/core`)** — the shared, isomorphic domain (contract,
  funds, treasury, money, payment seam). Imported by web, engine, and mobile.
- **Payment seam** (`packages/core/src/payments/index.ts`) — renamed from the
  Zettle-specific reader to a provider-neutral **`CardPresentReader`**; the sandbox
  reader stays as the test/web double. `apps/mobile` provides the real Stripe impl.
- **Data model** — `Donation` gained `paymentIntentId`, `chargeId`, `paymentMethod`,
  `feePence`/`netPence`, `currency`, `payoutId`; `Mosque` gained
  `stripeConnectedAccountId`/`connectAccountStatus`; new `Payout` model. The
  persisted txn id is now provider-neutral (`providerTxnId`).
- **Engine** (`src/api`) — implements the §7 contract over HTTP (delegating to the
  same domain logic) **plus**: `POST /terminal/connection_token`,
  `POST /session/:id/payment_intent` (Connect destination charge),
  `POST /session/:id/record_tap` (records a device-charged tap), `POST /connect/accounts`,
  `GET /connect/onboarding_link`, `POST /webhooks/stripe` (signature-verified). Covered
  by a Fastify-`inject` test suite (`src/api/server.test.ts`).
- **Reconciliation loop** — `recordTapDonation` (contract method, idempotent by
  `paymentIntentId`) persists a tap that already charged on the device. Both the
  **device** (optimistically, for instant confirmation) and the **webhook**
  (`payment_intent.succeeded`, durably) call it, so a donation lands exactly once.
- **`apps/mobile`** — the Expo Tap to Pay operator app.

## Hard constraints (verified)

- **Direct charges over Tap to Pay are unsupported.** Must use the
  **destination-charge** pattern: PaymentIntent on the platform with
  `on_behalf_of` + `transfer_data[destination]` + `application_fee_amount`, and the
  connected account id passed into the Tap to Pay connection config — or charges fail.
- **Per-mosque Apple ToS** must be accepted before that mosque's first iPhone tap.
- **Webhooks are the source of truth**; process them idempotently (they retry/reorder).

## Security — before production (flagged by review, not yet built)

Auth is still mocked app-wide, so these are explicit TODOs (marked in
`src/api/routes/payments.ts`):
- **Authenticate** `/terminal/connection_token`, `/session/:id/payment_intent`,
  and `/connect/*`; derive `connectedAccountId` from the authenticated mosque,
  not the request body.
- **Validate** Connect `returnUrl`/`refreshUrl` against an allowlist (no open redirect).
- **Webhook (P5):** dedupe by `event.id` under a unique constraint and only
  return 200 after the ledger write commits, so failures get retried.

(Already enforced server-side: the platform fee is computed on the server — never
trusted from the client; the idempotency key is required; currency + max-amount are
guarded; the session is verified to exist.)

## Go-live gates (lead time; not code)

1. Apple **organization** Developer account (D-U-N-S) — individual accounts can't get
   the entitlement. **Longest pole — start day one.** ~$99/yr.
2. Apple **development** entitlement for Tap to Pay — ~1–2 business days; **unlocks
   real taps in a dev build** (EAS internal distribution, no Xcode). The separate
   **distribution** entitlement (human-reviewed, ~1–6 wks, needs the "How to Tap"
   overlay + flow recordings) is only for TestFlight / App Store.
3. Stripe **Connect platform** + per-mosque Express KYC (test mode now).
4. A **physical iPhone XS+ on iOS 16.7+** (non-beta). No Simulator.

## Fees (UK, model on real ticket sizes)

1.4% + 10p (EEA cards) / 2.9% + 10p (non-EEA) **+ 10p per Tap to Pay auth**, plus
Connect Express $2/active account/month + 0.25%+$0.25 per payout. On a £2 donation
the fixed parts dominate — set `application_fee_amount` (env
`HOMIS_PLATFORM_FEE_BPS` / `HOMIS_PLATFORM_FEE_FIXED_PENCE`) to cover it.

## Build phases

- **P1 ✅ Monorepo + `@homis/core` + seam rename** — done, web/engine/tests green.
- **P2 ✅ Engine payment endpoints + data model** — done (Stripe test mode).
- **P3 ◑ Wire mobile (iOS via EAS)** — app + `eas.json` in place. Note: simulated
  **Tap to Pay** needs the dev entitlement; the **generic** simulated reader and the
  **web demo** show the flow with no Apple account. Real on-device test = after the
  dev entitlement (a fast ~1–2 day gate, not the weeks-long store review).
- **P4 ◻ Real tap on an iPhone** — `npm run device` + `npm run build:ios` (EAS, no
  Xcode) onto an iPhone XS+, add the entitlement to `app.json`, tap.
- **P5 ◑ Multi-tenant settlement + reconciliation** — destination charges + the
  device/webhook `recordTapDonation` loop are done & tested. Remaining: dedupe by
  `event.id`, enrich `feePence`/`netPence` from the BalanceTransaction, handle
  `charge.refunded` + `payout.paid` → Treasury, and a durable (Prisma) backend so
  the webhook can return non-2xx and be retried.
- **P6 ◻ Apple distribution + pilot.**
