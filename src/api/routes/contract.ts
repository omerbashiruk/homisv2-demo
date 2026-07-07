/**
 * §7 HTTP routes — the wire API the contract's HttpBackend expects. Each route
 * delegates to the SAME domain logic the app already runs (imported from
 * @homis/core), so the native app can point at this server with
 * RAMADAN_CLOSE_BACKEND=http and exercise the full donate flow (today against the
 * sandbox card reader; later against a Prisma-backed store).
 *
 * Paths mirror src/core/http-backend.ts exactly — that file is the contract.
 */

import type { FastifyInstance } from 'fastify';
import {
  startSession,
  getSession,
  closeSession,
  donate,
  recordTapDonation,
  undoDonation,
  refundDonation,
  pairReader,
  getReaderStatus,
  getFunds,
  getDashboard,
  getReport,
  searchDonors,
  createFund,
  updateFund,
  setFundArchived,
  listTeamMembers,
  addTeamMember,
  removeTeamMember,
  getTreasury,
  recordDisbursement,
  scheduleDisbursement,
  completeDisbursement,
  voidDisbursement,
  onboard,
  chargeActivationFee,
  createSubscription,
  getBillingStatus,
  type AddTeamMemberInput,
  type CreateFundInput,
  type DonateInput,
  type OnboardInput,
  type RecordDisbursementInput,
  type RecordTapDonationInput,
  type ScheduleDisbursementInput,
  type StartSessionInput,
  type UpdateFundInput,
} from '@homis/core';

export async function contractRoutes(app: FastifyInstance): Promise<void> {
  // ---- Sessions ----
  app.post<{ Body: StartSessionInput }>('/session', (req) => startSession(req.body));
  app.get<{ Params: { id: string } }>('/session/:id', (req) => getSession(req.params.id));
  app.post<{ Params: { id: string } }>('/session/:id/close', (req) => closeSession(req.params.id));

  // ---- Donations (critical path) ----
  app.post<{ Params: { id: string }; Body: DonateInput }>('/session/:id/donate', (req) =>
    donate(req.params.id, req.body),
  );
  // Record a tap already charged on the device (Tap to Pay) — idempotent by paymentIntentId.
  app.post<{ Params: { id: string }; Body: RecordTapDonationInput }>('/session/:id/record_tap', (req) =>
    recordTapDonation(req.params.id, req.body),
  );
  app.post<{ Params: { id: string } }>('/donation/:id/undo', (req) => undoDonation(req.params.id));
  app.post<{ Params: { id: string } }>('/donation/:id/refund', (req) => refundDonation(req.params.id));

  // ---- Reader (sandbox here; the real reader lives on the operator's phone) ----
  app.post('/reader/pair', () => pairReader());
  app.get('/reader/status', () => getReaderStatus());

  // ---- Read models ----
  app.get<{ Querystring: { mosqueId: string } }>('/funds', (req) => getFunds(req.query.mosqueId));
  app.get<{ Querystring: { mosqueId: string; from?: string; to?: string } }>('/dashboard', (req) =>
    getDashboard(req.query.mosqueId, { from: req.query.from, to: req.query.to }),
  );
  app.get<{ Querystring: { mosqueId: string; from?: string; to?: string } }>('/report', (req) =>
    getReport(req.query.mosqueId, { from: req.query.from, to: req.query.to }),
  );
  app.get<{ Querystring: { mosqueId: string; q: string } }>('/donors/search', (req) =>
    searchDonors(req.query.mosqueId, req.query.q),
  );

  // ---- Donation options (funds) ----
  app.post<{ Body: CreateFundInput & { mosqueId: string } }>('/funds', (req) => {
    const { mosqueId, ...input } = req.body;
    return createFund(mosqueId, input);
  });
  app.patch<{ Params: { id: string }; Body: UpdateFundInput }>('/funds/:id', (req) =>
    updateFund(req.params.id, req.body),
  );
  app.post<{ Params: { id: string }; Body: { archived: boolean } }>('/funds/:id/archive', (req) =>
    setFundArchived(req.params.id, req.body.archived),
  );

  // ---- Team ----
  app.get<{ Querystring: { mosqueId: string } }>('/team', (req) => listTeamMembers(req.query.mosqueId));
  app.post<{ Body: AddTeamMemberInput & { mosqueId: string } }>('/team', (req) => {
    const { mosqueId, ...input } = req.body;
    return addTeamMember(mosqueId, input);
  });
  app.delete<{ Params: { id: string } }>('/team/:id', (req) => removeTeamMember(req.params.id));

  // ---- Treasury ----
  app.get<{ Querystring: { mosqueId: string } }>('/treasury', (req) => getTreasury(req.query.mosqueId));
  app.post<{ Body: RecordDisbursementInput & { mosqueId: string } }>('/disbursements', (req) => {
    const { mosqueId, ...input } = req.body;
    return recordDisbursement(mosqueId, input);
  });
  app.post<{ Body: ScheduleDisbursementInput & { mosqueId: string } }>('/disbursements/schedule', (req) => {
    const { mosqueId, ...input } = req.body;
    return scheduleDisbursement(mosqueId, input);
  });
  app.post<{ Params: { id: string } }>('/disbursements/:id/complete', (req) =>
    completeDisbursement(req.params.id),
  );
  app.post<{ Params: { id: string } }>('/disbursements/:id/void', (req) =>
    voidDisbursement(req.params.id),
  );

  // ---- Onboarding + billing ----
  app.post<{ Body: OnboardInput }>('/onboard', (req) => onboard(req.body));
  app.post<{ Body: { mosqueId: string } }>('/billing/activation', (req) =>
    chargeActivationFee(req.body.mosqueId),
  );
  app.post<{ Body: { mosqueId: string } }>('/billing/subscription', (req) =>
    createSubscription(req.body.mosqueId),
  );
  app.get<{ Querystring: { mosqueId: string } }>('/billing/status', (req) =>
    getBillingStatus(req.query.mosqueId),
  );
}
