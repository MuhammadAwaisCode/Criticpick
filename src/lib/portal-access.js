import 'server-only';
import { redirect } from 'next/navigation';
import { getAccount, authorizedDestination } from './permissions.js';
import { createClient } from './supabase/server';
import { hasVerifiedAffiliateSession } from '@/services/affiliate/native-session.mjs';
const signIn = { admin: '/signin?role=admin', vendor: '/signin/vendor', customer: '/signin/customer', affiliate: '/signin/affiliater' };
export async function guardPortal(role) {
  const db = await createClient();
  const account = await getAccount(db);
  if (!account) redirect(signIn[role] || '/signin');

  if (
    role === 'affiliate' &&
    !await hasVerifiedAffiliateSession(db)
  ) {
    redirect('/signin/affiliater');
  }
  const destination = await authorizedDestination(db, account, role);
  if (destination === '/account/mfa') redirect(destination);
  if (!destination) redirect('/');
}
