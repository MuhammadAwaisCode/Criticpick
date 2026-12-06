// Server-side preparation only. Never imports a carrier client or sends requests.
import { createHash } from 'node:crypto';
import { buildNormalBookingPreview } from './postex-booking-preview.mjs';
const fail = reason => ({state:'blocked',reason,bookingAllowed:false});
export function freezeBookingPayload(input, expected) {
  if (!Number.isSafeInteger(expected?.policyRevision) || expected.policyRevision < 0 || expected.policyRevision > 2147483647) return fail('POLICY_REVISION_INVALID');
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('MISSING_CONTEXT');
  const preview = buildNormalBookingPreview(input);
  if (preview.state !== 'preview') return fail(preview.reason);
  if (preview.payload.orderRefNumber !== expected.reference || input.order.totalMinor !== expected.totalMinor) return fail('PROPOSAL_MISMATCH');
  // Store and hash exact UTF-8 bytes, never reserialize before a future send.
  const body = JSON.stringify(preview.payload);
  if (Buffer.byteLength(body,'utf8') > 8192) return fail('PAYLOAD_TOO_LARGE');
  return Object.freeze({state:'frozen_preview',bookingAllowed:false,policyRevision:expected.policyRevision,payloadBody:body,payloadSha256:createHash('sha256').update(body,'utf8').digest('hex')});
}
export function frozenPayloadMatches(body, digest) {
  return typeof body==='string' && Buffer.byteLength(body,'utf8')<=8192 && typeof digest==='string' && /^[0-9a-f]{64}$/.test(digest) && createHash('sha256').update(body,'utf8').digest('hex')===digest;
}
