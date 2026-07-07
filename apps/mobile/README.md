# Homis Collect — native operator app (Tap to Pay on iPhone)

The operator's **iPhone becomes the card reader**. A donor taps a contactless card
or their own phone/watch (Apple Pay / Google Pay) on the back of this device — no
separate reader. This is **Tap to Pay on iPhone** via **Stripe Terminal**, the
capability the web app physically cannot provide.

It reuses the whole Homis domain from `@homis/core` (funds, money, the
`CardPresentReader` seam) and talks to the engine for connection tokens,
PaymentIntents, and settlement.

> **iOS-first.** Android config is still present in `app.json` but the build path,
> commands, and gates below are written for iPhone.

```
apps/mobile
├── App.tsx                     StripeTerminalProvider + tokenProvider
├── app.json                    Expo config + Stripe Terminal plugin (tapToPayCheck, appDelegate)
├── eas.json                    cloud-build profiles (dev client, internal distribution)
├── metro.config.js             monorepo resolution of @homis/core source
└── src
    ├── api.ts                  thin client for the engine (shared types from @homis/core)
    ├── config.ts               EXPO_PUBLIC_* runtime config
    ├── payments/useTapToPay.ts the real CardPresentReader impl (Stripe Terminal)
    └── screens/CollectScreen.tsx  choose cause → enter amount → tap
```

## No Xcode? Use EAS cloud builds.

This Mac has no Xcode — that's fine. **Expo EAS Build** compiles the iOS app in
the cloud and hands back an installable build; you never need Xcode locally. It
will **not** run in Expo Go (the Stripe Terminal SDK ships custom native code).

**The one unavoidable cost: a paid Apple Developer Program ($99/yr).** There is no
free way to install on a physical iPhone. And the **Tap to Pay entitlement
requires the Organization tier** (a legal entity + D-U-N-S number) — an Individual
account can build/install but cannot get the entitlement for a real tap.

## "Simulated reader" — read this before testing

Stripe overloads the word, and it matters here:

| Path | Apple entitlement? | Where it runs |
|---|---|---|
| Generic simulated reader (`discoverReaders({ simulated: true })`, non-Tap-to-Pay) | **No** | Simulator or device |
| **Simulated Tap to Pay** (`discoveryMethod: 'tapToPay', simulated: true`) | **Yes (dev entitlement)** | Physical iPhone only |
| **Real tap** | **Yes (dev entitlement)** | Physical iPhone XS+ |

`useTapToPay.ts` currently uses the **Tap to Pay** discovery method, so even its
simulated mode needs the development entitlement on a real device. To prove the
app/EAS/Stripe plumbing on a phone *before* the entitlement lands, switch
discovery to the generic simulated reader (see the Stripe RN "connect to a
simulated reader" docs) — or just use the **web demo** to show the flow.

## Setup (iOS, via EAS — no Xcode)

```bash
npm i -g eas-cli                       # once
cd apps/mobile && npm install
cp .env.example .env                   # fill in values (engine URL, connected acct, location)
eas login                              # your Expo account
eas build:configure                    # links the project to EAS

npm run device                         # register your iPhone's UDID (eas device:create)
npm run build:ios                      # cloud build → install link / QR onto the iPhone
npm start                              # dev server; open the installed app, connect
```
Run the engine alongside it (repo root): `STRIPE_SECRET_KEY=sk_test_... PORT=8081 npm run start:api`.
On a physical iPhone set `EXPO_PUBLIC_API_BASE_URL` to your machine's LAN IP.

## Device requirements (real taps)

- **iPhone XS or later, iOS 16.7+** (UK), non-beta. **No Simulator** — Tap to Pay
  needs NFC + the Secure Element, which the Simulator lacks.

## Go-live gates, in order (you do these — they have lead time)

1. **Apple Developer Program — Organization** (needs a D-U-N-S number; 1–2+ weeks if
   you don't have one). Required for the entitlement. ~$99/yr.
2. **Request the development Tap to Pay entitlement**
   (`developer.apple.com/contact/request/tap-to-pay-on-iphone`) — typically granted
   in ~1–2 business days. **This alone unlocks real taps in a dev build** — you do
   NOT wait for the distribution review to demo.
3. **Stripe account** — Terminal enabled, a `Location` created, test-mode keys now
   (live + Connect later). Minutes.
4. **Add the entitlement** to `app.json` `ios.entitlements`
   (`com.apple.developer.proximity-reader.payment.acceptance: true`) *after* Apple
   grants it, then `npm run build:ios`.
5. **Operator accepts Apple's Tap to Pay T&Cs** on first connect (per Stripe account).
6. **Distribution entitlement + App Store review** (weeks; needs the "How to Tap"
   overlay + flow recordings) — only for TestFlight / public release, not for a dev demo.

## Version note

`@stripe/stripe-terminal-react-native` is in active preview; method names
(`discoveryMethod: 'tapToPay'`, `connectReader`, `confirm` vs `process`) have
changed across versions. After `npm install`, run `npm run typecheck` and reconcile
`src/payments/useTapToPay.ts` with the installed SDK's types.
