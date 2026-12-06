import 'server-only';
import { redirect } from 'next/navigation';
import { getAccount, authorizedDestination } from './permissions.js';
import { createClient } from './supabase/server';
const signIn = { admin: '/signin?role=admin', vendor: '/signin/vendor', customer: '/signin/customer', affiliate: '/signin/affiliater' };
export async function guardPortal(role) {
  const db = await createClient();
  const account = await getAccount(db);
  if (!account) redirect(signIn[role] || '/signin');
  const destination = await authorizedDestination(db, account, role);
  if (destination === '/account/mfa') redirect(destination);
  if (!destination) redirect('/');
}
