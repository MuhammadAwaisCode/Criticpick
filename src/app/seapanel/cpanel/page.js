import { redirect } from 'next/navigation';
import { guardPortal } from '@/lib/portal-access';

export default async function CPanelPage() {
  await guardPortal('admin');
  redirect('/superadmin');
}
