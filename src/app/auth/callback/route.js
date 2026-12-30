import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getAccount, authorizedDestination, isActiveCustomer, hasRole } from '@/lib/permissions.js';
import { verificationDestination } from '@/lib/email-verification';
import {
  nativeAuthEnabled,
  eligibleAccount,
  verifiedGoogleSessionId
} from '@/services/affiliate/native-session.mjs';
function requestedRole(params) {
  const hint = params.get('role');
  if (hint) return hint;
  const path = params.get('next') || '';
  if (/^\/vendoradmin(\/|$)/.test(path)) return 'vendor';
  if (/^\/(affiliaterdashboard|affiliate\/dashboard)(\/|$)/.test(path)) return 'affiliate';
  if (/^\/(superadmin|seapanel)(\/|$)/.test(path)) return 'superadmin';
  return 'customer';
}
export async function GET(request) {
  const { searchParams, origin } = new URL(request.url);
  const roleHint = requestedRole(searchParams);
  let failurePath = ['affiliate', 'affiliater'].includes(roleHint)
    ? '/signin/affiliater?error=auth-failed'
    : '/signin?error=auth-failed';

  const fail = () => NextResponse.redirect(
    new URL(failurePath, origin)
  );
  const code = searchParams.get('code');
  if (!code) return fail();
  const db = (await createClient());
  try {
    const { data, error } = await db.auth.exchangeCodeForSession(code);
    if (error) return fail();
    const account = await getAccount(db);
    const role = requestedRole(searchParams);
    const affiliate = role === 'affiliate' || role === 'affiliater';
    if ((affiliate || role === 'vendor') && (!data?.user?.id || account?.id !== data.user.id)) {
      if (
        affiliate &&
        typeof data?.user?.role === 'string' &&
        data.user.role !== 'authenticated'
      ) {
        failurePath = '/signin/affiliater?error=account-unavailable';
      }
      throw new Error('Identity mismatch');
    }
    if (affiliate && ['google', 'google-signup'].includes(searchParams.get('flow'))) {
      const newApplicant =
        isActiveCustomer(account) &&
        !hasRole(account, 'affiliate') &&
        !hasRole(account, 'superadmin');
      if (
        !nativeAuthEnabled(process.env) ||
        (!eligibleAccount(account) && !newApplicant) ||
        !await verifiedGoogleSessionId(
          db,
          data.user,
          data.session,
          process.env.NEXT_PUBLIC_SUPABASE_URL + '/auth/v1'
        )
      ) throw new Error('Affiliate Google session not verified');

      return NextResponse.redirect(
        new URL(
          newApplicant && !eligibleAccount(account)
            ? '/signin/affiliater?google=1&register=1'
            : '/signin/affiliater?google=1',
          origin
        )
      );
    }

    // Email confirmation alone is not affiliate login proof.
    if (affiliate) {
      const logout = await db.auth.signOut({
        scope: 'local'
      });

      if (!logout || logout.error) {
        throw new Error('Unable to close confirmation session');
      }

      return NextResponse.redirect(
        new URL('/signin/affiliater', origin)
      );
    }

    const destination = role === 'vendor'
      ? await verificationDestination(db, account, 'vendor', { authorizedDestination, isActiveCustomer, hasRole })
      : await authorizedDestination(db, account, role);
    if (destination) return NextResponse.redirect(new URL(destination, origin));
  } catch { /* Deny access on errors. */ }
  try { await db.auth.signOut({ scope: 'local' }); } catch {}
  return fail();
}
