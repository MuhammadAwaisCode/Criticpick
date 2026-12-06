export type UserRole = 'super_admin' | 'superadmin' | 'admin' | 'vendor' | 'affiliate' | 'affiliater' | 'customer';

export interface Profile {
  id: string;
  email?: string;
  role?: UserRole;
  status?: string;
}

export { hasRole, requiresAdminMFA, authorizedDestination, isSuperAdmin, isApprovedVendor, getAccount, getApprovedAffiliate, isActiveCustomer, getVendorStatus, isAuthorizedSuperAdmin, portalHome } from './permissions-core.js';
