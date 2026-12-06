'use server';

// Format checking alone is not proof of coupon validity or eligibility.
export async function validateCheckoutCoupon(input) {
  if (typeof input !== 'string' || input.length > 128 || !/^[A-Za-z0-9_-]{1,64}$/.test(input.trim())) {
    return { success: false, error: 'Enter a valid coupon code format.' };
  }
  // The verified coupon, attribution, pricing and usage-limit transaction is pending.
  return { success: false, error: 'Coupon verification is temporarily unavailable.' };
}
