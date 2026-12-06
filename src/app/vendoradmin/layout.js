import { guardPortal } from '@/lib/portal-access';
import DashboardShell from './DashboardShell';

export default async function Layout({ children }) {
  await guardPortal('vendor');
  return <DashboardShell>{children}</DashboardShell>;
}
