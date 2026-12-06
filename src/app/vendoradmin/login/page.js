import { redirect } from 'next/navigation';
import { guardPortal } from '@/lib/portal-access';

export default async function VendorAdminLoginRedirect() {
  await guardPortal('vendor');
  redirect('/vendoradmin/profile');
}
