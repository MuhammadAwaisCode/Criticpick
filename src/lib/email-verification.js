import { readSubmission } from './vendor-submission.js';

export function verificationInput(email, token) {
  if (typeof email !== 'string' || email.length > 254) return null;
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return null;
  if (token !== undefined && (typeof token !== 'string' || !/^\d{6,10}$/.test(token.trim()))) return null;
  return { email: address, ...(token === undefined ? {} : { token: token.trim() }) };
}
export function verificationIntent(value) {
  return ['vendor', 'affiliate'].includes(value) ? value : 'customer';
}
export async function verificationDestination(db, account, intent, permissions) {
  const { isActiveCustomer, hasRole, authorizedDestination } = permissions;
  if (intent === 'affiliate') {
    if (!account?.id || !account.email_confirmed_at || account.profile?.id !== account.id || account.profile.status !== 'active') return null;
    const destination = await authorizedDestination(db, account, 'affiliate');
    return destination === '/affiliaterdashboard' ? destination : '/affiliate-application';
  }
  if (intent === 'vendor') {
    const destination = await authorizedDestination(db, account, 'vendor');
    if (destination === '/vendoradmin/profile') return destination;
    if (isActiveCustomer(account) && !hasRole(account, 'vendor') && !hasRole(account, 'superadmin')) {
      try {
        const application = await readSubmission(db);
        if (application.stage === 'submitted') return '/vendor-application/submit';
      } catch {
        // The application page independently checks eligibility and can retry its draft read.
      }
      return '/vendor-application';
    }
    return null;
  }
  return isActiveCustomer(account) ? '/profile' : null;
}

export function affiliateVerificationRedirect(origin) {
  return new URL('/auth/callback?role=affiliate', origin).href;
}

export async function affiliateApplicationStatus(db, account) {
  if (!account?.id || !account.email_confirmed_at || account.profile?.id !== account.id || account.profile.status !== 'active') return null;
  try {
    const { data, error } = await db.from('affiliates').select('id,status').eq('id', account.id).maybeSingle();
    if (error) return 'unverified';
    if (data === null) return 'not_found';
    if (!data || data.id !== account.id) return 'unverified';
    return ['pending', 'rejected', 'approved', 'suspended'].includes(data.status) ? data.status : 'unverified';
  } catch { return 'unverified'; }
}
