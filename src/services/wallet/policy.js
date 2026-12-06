import 'server-only';

// Master File 3 defaults, in PKR minor units and integer basis points.
// Pure calculations only. Never accept browser-supplied amounts as authoritative.
export const WALLET_POLICY = Object.freeze({
  minimumOrder: 250000,
  redemptionCap: 50000,
  redemptionBps: 2000,
  vendorCashbackCap: 25000,
  vendorPromoBudgetBps: 4000,
  inHouseCashbackBps: Object.freeze([1000, 1200]),
  vendorCashbackBps: Object.freeze([300, 500]),
  inHouseCouponBps: 1000,
  vendorCouponBps: 500,
  unlockDay: 8,
  expiryCalendarDays: 45,
});

const validMoney = amount => Number.isSafeInteger(amount) && amount >= 0;
function fraction(amount, bps) {
  return Number(BigInt(amount) * BigInt(bps) / 10000n);
}

// A ceiling, not a debit or an order quote. Only call on trusted PKR amounts.
export function redemptionCeiling(input) {
  const { currency, subtotal, activeBalance, eligiblePayable } = input ?? {};
  if (currency !== 'PKR' || ![subtotal, activeBalance, eligiblePayable].every(validMoney)) return null;
  if (subtotal < WALLET_POLICY.minimumOrder) return 0;
  return Math.min(activeBalance, eligiblePayable, fraction(subtotal, WALLET_POLICY.redemptionBps), WALLET_POLICY.redemptionCap);
}

// The marketplace-funded coupon and partner payout are reserved first.
// Return null if the proposed costs already breach the budget; do not approve an order.
export function vendorCashbackCeiling(input) {
  const { currency, commission, couponCost, partnerCost } = input ?? {};
  if (currency !== 'PKR' || ![commission, couponCost, partnerCost].every(validMoney)) return null;
  const budget = fraction(commission, WALLET_POLICY.vendorPromoBudgetBps);
  if (couponCost > budget || partnerCost > budget - couponCost) return null;
  return Math.min(WALLET_POLICY.vendorCashbackCap, budget - couponCost - partnerCost);
}
