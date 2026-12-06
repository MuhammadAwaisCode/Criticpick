import DashboardShell from './DashboardShell';
import { guardPortal } from '@/lib/portal-access';

export default async function AffiliateLayout({ children }) {
  await guardPortal('affiliate');
  return <DashboardShell>{children}</DashboardShell>;
}
