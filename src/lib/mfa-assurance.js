import 'server-only';

// Use a request-scoped server Supabase client. This is not a role check.
export async function hasVerifiedAAL2(supabase, expectedUserId) {
  try {
    if (typeof expectedUserId !== 'string' || !expectedUserId) return false;
    const { data, error } = await supabase.auth.getUser();
    if (error || data?.user?.id !== expectedUserId) return false;
    const result = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    return !result.error && result.data?.currentLevel === 'aal2';
  } catch { return false; }
}
