import 'server-only';

// Fail closed until the local demo endpoint, session ownership and isolated
// synthetic datastore have been reviewed. Environment flags alone cannot
// establish these guarantees.
export function demoEnabled() {
  return false;
}

// Preserve the existing interface for other demo consumers. Never forward
// operations or credentials while the endpoint contract remains unverified.
export async function demoRequest(_op, _data) {
  throw new Error('Synthetic order service is temporarily unavailable.');
}
