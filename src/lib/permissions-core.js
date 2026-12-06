// Shared session checks. Database RLS and RPC checks remain authoritative.
const known = ['customer', 'vendor', 'affiliate', 'superadmin'];
export const hasRole = (account, role) => Array.isArray(account?.roles) && known.includes(role) && account.roles.includes(role);
export const isSuperAdmin = account => hasRole(account, 'superadmin');
export const isApprovedVendor = vendor => vendor?.is_approved === true && vendor.account_status === 'active';
const active = account => Boolean(account?.id && account.email_confirmed_at && account.profile?.id === account.id && account.profile.status === 'active');

export async function getAccount(supabase) {
  try {
    const { data, error } = await supabase.auth.getUser();
    const user = data?.user;
    if (error || !user?.id) return null;
    const [profileResult, roleResult] = await Promise.all([
      supabase.from('profiles').select('id,role,status,full_name,display_currency,phone,region,address,created_at').eq('id', user.id).single(),
      supabase.from('user_roles').select('user_id,roles!user_roles_role_id_fkey(name)').eq('user_id', user.id),
    ]);
    const profile = profileResult.data;
    if (profileResult.error || profile?.id !== user.id || roleResult.error || !Array.isArray(roleResult.data)) return null;
    if (roleResult.data.some(row => row.user_id !== user.id || !known.includes(row.roles?.name))) return null;
    const roles = [...new Set(roleResult.data.map(row => row.roles.name))];
    if (!roles.length) return null;
    const account = { ...user, profile, roles, role: roles.includes(profile.role) ? profile.role : known.find(role => roles.includes(role)), adminAuthorized: false, adminMfaRequired: false };
    if (active(account) && isSuperAdmin(account)) {
      const result = await supabase.rpc('is_superadmin');
      account.adminAuthorized = !result.error && result.data === true;
      if (!account.adminAuthorized && !result.error && result.data === false) {
        const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        account.adminMfaRequired = !assurance.error && assurance.data?.currentLevel === 'aal1';
      }
    }
    return account;
  } catch { return null; }
}

export async function getApprovedAffiliate(supabase, account) {
  account ??= await getAccount(supabase);
  if (!active(account) || !hasRole(account, 'affiliate')) return null;
  const { data, error } = await supabase.from('affiliates').select('id,status').eq('id', account.id).maybeSingle();
  if (error || data?.id !== account.id || data.status !== 'approved') return null;
  return { id: account.id, email: account.email };
}

export const isActiveCustomer = account => active(account) && hasRole(account, 'customer');
export async function getVendorStatus(supabase, account) {
  if (!active(account) || !hasRole(account, 'vendor')) return null;
  const { data, error } = await supabase.from('vendors').select('id,user_id,is_approved,account_status').eq('id', account.id).eq('user_id', account.id).maybeSingle();
  return !error && data?.id === account.id && data.user_id === account.id && isApprovedVendor(data) ? 'active' : null;
}
export const isAuthorizedSuperAdmin = account => active(account) && isSuperAdmin(account) && account.adminAuthorized === true;
export const requiresAdminMFA = account => active(account) && isSuperAdmin(account) && account.adminMfaRequired === true;
export function portalHome(role) {
  switch (role) {
    case 'customer': return '/profile';
    case 'vendor': return '/vendoradmin/profile';
    case 'affiliate': case 'affiliater': return '/affiliaterdashboard';
    case 'admin': case 'super_admin': case 'superadmin': return '/superadmin';
    default: return null;
  }
}
export async function authorizedDestination(supabase, account, requestedRole) {
  const role = ['admin','super_admin'].includes(requestedRole) ? 'superadmin' : requestedRole === 'affiliater' ? 'affiliate' : requestedRole;
  if (role === 'superadmin') return isAuthorizedSuperAdmin(account) ? portalHome(role) : requiresAdminMFA(account) ? '/account/mfa' : null;
  if (role === 'customer') return isActiveCustomer(account) ? portalHome(role) : null;
  if (role === 'vendor') return await getVendorStatus(supabase, account) === 'active' ? portalHome(role) : null;
  if (role === 'affiliate') return await getApprovedAffiliate(supabase, account) ? portalHome(role) : null;
  return null;
}
