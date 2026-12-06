import { guardPortal } from '@/lib/portal-access';
export default async function ProfileLayout({ children }) {
  await guardPortal('customer');
  return children;
}
