'use server';

// Keep existing action exports while the demo backend and session isolation are reviewed.
// No order, cookie, inventory, payment, reward or shipment mutation is permitted here.
export async function beginDemo() {
  throw new Error('Synthetic checkout is temporarily unavailable.');
}

export async function submitDemo() {
  return { error: 'Synthetic checkout is temporarily unavailable. No order was placed.' };
}

export async function packDemo() {
  throw new Error('Synthetic fulfillment is temporarily unavailable.');
}
