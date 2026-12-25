import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export default async function MFALayout({ children }) {
  const { data, error } = await (await createClient()).auth.getUser();
  if (error || !data?.user?.id) redirect('/signin/customer');
  return children;
}
