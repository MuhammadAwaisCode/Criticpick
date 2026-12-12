import {redirect} from 'next/navigation';
import {guardPortal} from '@/lib/portal-access';

// The canonical category creation page performs its own Super Admin and MFA checks.
export default async function CatalogueAdministration() {
  await guardPortal('admin');
  redirect('/superadmin/catalogue');
}
