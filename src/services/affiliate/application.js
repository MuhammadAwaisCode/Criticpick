// Controlled application submission; this module does not grant any role.
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function applicationEnabled(env) {
  if (
    env.AFFILIATE_PRODUCTION_REF ||
    env.AFFILIATE_APPLICATION_PRODUCTION_ENABLED === 'true'
  ) {
    return (
      env.AFFILIATE_APPLICATION_PRODUCTION_ENABLED === 'true' &&
      env.AFFILIATE_PRODUCTION_REF === 'tyalwttsquvgccpxqkeo' &&
      env.NEXT_PUBLIC_SUPABASE_URL ===
        'https://tyalwttsquvgccpxqkeo.supabase.co'
    );
  }

  const match = typeof env.NEXT_PUBLIC_SUPABASE_URL === 'string' && /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(env.NEXT_PUBLIC_SUPABASE_URL);
  return env.AFFILIATE_APPLICATION_STAGING_ENABLED === 'true' && !!match &&
    match[1] !== 'tyalwttsquvgccpxqkeo' && match[1] === env.AFFILIATE_APPLICATION_STAGING_REF;
}
export function eligibleApplicant(account) {
  return typeof account?.id === 'string' && account.id.length === 36 && uuid.test(account.id) &&
    !!account.email_confirmed_at && account.profile?.id === account.id && account.profile.status === 'active' &&
    Array.isArray(account.roles) && account.roles.some(role => role === 'customer' || role === 'vendor') &&
    !account.roles.some(role => role === 'affiliate' || role === 'superadmin') &&
    account.user_metadata?.registration_intent === 'affiliate';
}
export async function submitApplication(db, account, form, env) {
  if (!applicationEnabled(env)) return 'unavailable';
  if (!eligibleApplicant(account)) return 'denied';
  const raw = form?.get('sponsorCode');
  if (typeof raw !== 'string' || raw.length > 128 || form.get('terms') !== 'accepted') return 'invalid';
  const code = raw.trim();
  if (code && !/^[A-Za-z0-9_-]{1,128}$/.test(code)) return 'invalid';
  try {
    const { data, error } = await db.rpc('cp_submit_affiliate_application_v1', {
      p_sponsor_code: code || null, p_terms_accepted: true
    });
    if (error || data?.id !== account.id || data.status !== 'pending' || data.sponsor_bound !== Boolean(code)) return 'unconfirmed';
    return 'recorded';
  } catch { return 'unconfirmed'; }
}
