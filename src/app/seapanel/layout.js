import { guardPortal } from '@/lib/portal-access';

export default async function Layout({ children }) {
  await guardPortal('admin');
  return <div className="portal-workspace">{children}</div>;
}
