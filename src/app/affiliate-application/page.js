import { validateReferralCode } from '@/services/affiliate/master-referral.mjs';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { submitAffiliateApplication } from '@/actions/affiliateApplicationActions';
import { applicationEnabled, eligibleApplicant } from '@/services/affiliate/application';
import { createClient } from '@/lib/supabase/server';
import * as permissions from '@/lib/permissions.js';
import { hasVerifiedAffiliateSession } from '@/services/affiliate/native-session.mjs';
import { affiliateApplicationStatus, verificationDestination } from '@/lib/email-verification';

export const dynamic = 'force-dynamic';

const messages = {
  pending: 'Your recorded application is pending. Affiliate dashboard access requires approval.',
  rejected: 'Your recorded application was rejected. Contact support for assistance.',
  approved: 'Approval is recorded, but affiliate access could not be confirmed. Contact support.',
  suspended: 'Your affiliate access is suspended. Contact support for assistance.',
  not_found: 'No application record is available. If you have already applied, check your status again.',
  unverified: 'Application status could not be verified. Check your status again or contact support.'
};

export default async function AffiliateApplicationPage({ searchParams: queryPromise }) {
  const searchParams = await queryPromise;
  const db = (await createClient());
  const account = await permissions.getAccount(db);

  if (
    !account ||
    !await hasVerifiedAffiliateSession(db)
  ) {
    redirect('/signin/affiliater');
  }
  const destination = await verificationDestination(db, account, 'affiliate', permissions);
  if (!destination) redirect('/signin/affiliater');
  if (destination === '/affiliaterdashboard') redirect(destination);
  const status = await affiliateApplicationStatus(db, account);
  const canSubmit = status === 'not_found' && applicationEnabled(process.env) && eligibleApplicant(account);
  const submissionFailed = ['unavailable', 'denied', 'invalid', 'unconfirmed'].includes(searchParams?.submission);
  return (
    <main className="min-h-[calc(100vh-120px)] flex items-center justify-center px-4 py-8 bg-[linear-gradient(135deg,_#f1e1e6_0%,_#d1a3c7_50%,_#7a6fb0_100%)]">
      <section className="w-full max-w-[380px] rounded-2xl bg-white border border-purple-200 shadow-xl p-6 space-y-4">
        <h1 className="text-xl font-bold text-purple-950">Affiliate application</h1>
        <p className="text-sm text-gray-600">Your email login is verified. Affiliate dashboard access requires application approval.</p>
        <p role="status" className="rounded-lg border border-purple-200 bg-purple-50 p-3 text-sm text-purple-900">{canSubmit ? 'Complete your affiliate application below. Dashboard access requires approval.' : messages[status] || messages.unverified}</p>
        {submissionFailed && <p role="alert" className="text-sm text-purple-900">Application submission was not confirmed. Check your status before retrying.</p>}
        {canSubmit && (
          <form action={submitAffiliateApplication} className="space-y-3">
            <label className="block text-sm text-gray-700">Sponsor code (optional)
              <input name="sponsorCode" defaultValue={validateReferralCode(account.user_metadata?.affiliate_sponsor_hint) ?? ''} maxLength={128} autoComplete="off" className="mt-1 block w-full rounded-lg border border-purple-200 p-2" />
            </label>
            <p className="text-xs text-gray-600">Your sponsor choice cannot be changed after submission. A purchase referral does not change your sponsor.</p>
            <label className="flex items-start gap-2 text-sm text-gray-700"><input type="checkbox" name="terms" value="accepted" required /> <span>I accept the <Link href="/terms" className="underline text-purple-800">terms</Link> and request affiliate review.</span></label>
            <button type="submit" className="block w-full text-center bg-purple-700 text-white rounded-lg p-2 font-semibold">Submit application</button>
          </form>
        )}
        {/* Full reload intentionally obtains a fresh server authorization and status check. */}
        <a href="/affiliate-application" className="block w-full text-center bg-purple-700 text-white rounded-lg p-2 font-semibold">Check status again</a>
        <Link href="/contact" className="text-sm text-purple-800 underline">Contact support</Link>
      </section>
    </main>
  );
}
