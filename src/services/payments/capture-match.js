import 'server-only';

const identifier = value => typeof value === 'string' && value.length > 0 && value.length <= 200 && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
// A matching event is NOT proof of provider authentication or permission to write.
export function matchesCapture(intent, event) {
  if (!intent || !event || intent.environment !== 'live' || event.environment !== 'live' || intent.synthetic !== false || event.synthetic !== false || intent.status !== 'pending' || event.status !== 'captured' || !['card','wallet'].includes(intent.method) || intent.method !== event.method || intent.currency !== 'PKR' || event.currency !== 'PKR' || !Number.isSafeInteger(intent.amountMinor) || intent.amountMinor <= 0 || event.amountMinor !== intent.amountMinor || !identifier(event.eventId)) return false;
  return ['orderId','provider','merchantId','paymentReference'].every(k => identifier(intent[k]) && intent[k] === event[k]);
}
