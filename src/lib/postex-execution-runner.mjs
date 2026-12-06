// Server-side orchestration foundation. No live transport, RPC or credentials.
// Only trusted adapters may supply these dependencies. Never pass browser inputs
// as adapters or claims. No existing route may invoke this until release review.
import { frozenPayloadMatches } from './postex-payload-freeze.mjs';
import { classifyCreation } from './postex-execution-contract.mjs';
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const revision = v => Number.isSafeInteger(v) && v >= 0 && v <= 2147483647;
const result = (state, reason) => ({state, reason, retryAllowed:false, shipmentWriteAllowed:false});

// claim(): MUST atomically change reserved -> sending, commit, and return a
// fresh claim ONLY to the winning caller. Never replay a sending claim.
// send(): MUST send exact UTF-8 bytes once, with no retries or redirects.
// record(): MUST atomically persist evidence for that attempt, then confirm it.
// A claim/record failure requires reconciliation, not another send.
export async function executeClaimedBooking(input, adapters) {
  const {requestId, policyRevision} = input ?? {};
  if (!uuid(requestId) || !revision(policyRevision) ||
      !['claim','send','record'].every(k => typeof adapters?.[k] === 'function')) {
    return result('blocked','INVALID_EXECUTION_CONTEXT');
  }
  let claim;
  try { claim = await adapters.claim({requestId, policyRevision}); }
  catch { return result('reconciliation_required','CLAIM_UNCONFIRMED'); }
  if (claim?.state === 'not_claimed') return result('blocked','NOT_CLAIMED');
  const reference = `CP-${requestId.replaceAll('-', '')}`;
  try {
    if (claim?.state !== 'claimed' || claim.fresh !== true || claim.requestId !== requestId ||
        !uuid(claim.attemptId) || claim.policyRevision !== policyRevision ||
        !frozenPayloadMatches(claim.payloadBody, claim.payloadSha256) ||
        JSON.parse(claim.payloadBody)?.orderRefNumber !== reference) {
      return result('reconciliation_required','CLAIM_INVALID');
    }
  } catch { return result('reconciliation_required','CLAIM_INVALID'); }
  const {attemptId, payloadBody} = claim;
  let evidence = result('uncertain','CREATE_NOT_CONFIRMED');
  try {
    const response = await adapters.send(payloadBody);
    const candidate = classifyCreation(response?.http, response?.data);
    const identity = response?.data?.dist?.orderRefNumber;
    if (candidate.state === 'tracking_received' && (identity === undefined || identity === reference)) {
      evidence = candidate;
    }
  } catch { /* A timeout or lost response never authorizes another send. */ }
  const write = {requestId, attemptId, state:evidence.state,
    ...(evidence.state === 'tracking_received' ? {trackingNumber:evidence.trackingNumber} : {})};
  try {
    const saved = await adapters.record(write);
    if (saved?.requestId !== requestId || saved.attemptId !== attemptId ||
        saved.state !== write.state || (saved.trackingNumber ?? null) !== (write.trackingNumber ?? null)) {
      return result('reconciliation_required','EVIDENCE_UNCONFIRMED');
    }
  } catch { return result('reconciliation_required','EVIDENCE_UNCONFIRMED'); }
  // Tracking received is not identity matched, booked, shipped, or paid.
  return evidence;
}
