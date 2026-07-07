/**
 * @homis/core — the shared, provider-neutral domain.
 *
 * Consumed by three surfaces:
 *   • the web app   (root `src/ui`, bundled by Vite)
 *   • the engine    (root `src/api`, Fastify + Prisma, run by tsx)
 *   • the native app (`apps/mobile`, the operator's Tap-to-Pay device, bundled by Metro)
 *
 * Everything below the contract is isomorphic: it runs unchanged in Node, the
 * browser, and React Native. The contract (`./core/api-client`) is the single
 * import surface — consumers import ONLY from `@homis/core`, never deep paths.
 */
export * from './core/api-client';
export * from './db/money';
// Funds helpers the engine/seed need that the contract doesn't already re-export.
export { DEFAULT_FUNDS, findFund, validateFundAgainst, type FundDefinition } from './funds';
