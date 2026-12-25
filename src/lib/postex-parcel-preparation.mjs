import { isUuid } from './postex-booking-plans.mjs';

const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const revision = v => integer(v, 0, 2147483646);
const weight = v => integer(v, 1, 2147483647);
const pieces = v => integer(v, 1, 99);
const unit = v => v === 'kg' || v === 'g';
const division = v => v === 0 || v === 1;

function one(form, name) {
  const values = form?.getAll?.(name);
  return Array.isArray(values) && values.length === 1 && typeof values[0] === 'string'
    ? values[0] : null;
}

function number(form, name) {
  const value = one(form, name);
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,9})$/.test(value)
    ? Number(value) : NaN;
}

export function parseParcelForm(form) {
  const id = one(form, 'request');
  const rev = number(form, 'revision');
  const grams = number(form, 'weightGrams');
  const count = number(form, 'pieces');
  if (!isUuid(id) || !revision(rev) || !weight(grams) || !pieces(count)) return null;
  return {p_request:id,p_expected_revision:rev,p_weight_grams:grams,p_pieces:count};
}

export function parseCarrierDraftForm(form) {
  const id = one(form, 'request');
  const rev = number(form, 'policyRevision');
  const weightUnit = one(form, 'weightUnit');
  const invoiceDivision = number(form, 'invoiceDivision');
  if (!isUuid(id) || !revision(rev) || !unit(weightUnit) || !division(invoiceDivision)) return null;
  return {id,args:{p_revision:rev,p_weight_unit:weightUnit,p_invoice_division:invoiceDivision}};
}

export function validParcelContext(value,id) {
  if (!isUuid(id) || value?.requestId !== id ||
      !integer(value.policyRevision,0,2147483647) ||
      !(value.weightUnit === null || unit(value.weightUnit)) ||
      !(value.invoiceDivision === null || division(value.invoiceDivision)) ||
      !['bookingEnabled','canConfigure','canEdit'].every(key => typeof value[key] === 'boolean') ||
      (value.bookingEnabled && (value.canConfigure || value.canEdit))) return false;
  const m=value.measurement;
  return m === null || (!!m && integer(m.revision,1,2147483647) &&
    weight(m.weightGrams) && pieces(m.pieces) &&
    typeof m.measuredAt === 'string' && Number.isFinite(Date.parse(m.measuredAt)));
}

export function savedParcel(value,args) {
  return !!args && value?.requestId === args.p_request &&
    value.revision === args.p_expected_revision + 1 &&
    value.weightGrams === args.p_weight_grams && value.pieces === args.p_pieces;
}

export function savedCarrierDraft(value,args) {
  return !!args && value?.policyRevision === args.p_revision + 1 &&
    value.weightUnit === args.p_weight_unit &&
    value.invoiceDivision === args.p_invoice_division &&
    value.bookingEnabled === false;
}
