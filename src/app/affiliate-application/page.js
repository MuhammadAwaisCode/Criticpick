import Link from 'next/link';
import { redirect } from 'next/navigation';
import { submitAffiliateApplication } from '@/actions/affiliateApplicationActions';
import { applicationEnabled, eligibleApplicant } from '@/services/affiliate/application';
import { createClient } from '@/lib/supabase/server';
import * as permissions from '@/lib/permissions.js';
import { affiliateApplicationStatus, verificationDestination } from '@/lib/email-verification';

export const dynamic = 'force-dynamic';

const messages = {
  pending: 'Your recorded application is pending. Affiliate dashboard access requires approval.',
  rejected: 'Your recorded application was rejected. Contact support for assistance.',
  approved: 'Approval is recorded, but affiliate access could not be confirmed. Contact support.',
  unverified: 'An affiliate application record could not be confirmed. Registration and approval may still require further steps. Contact support.'
};

export default async function AffiliateApplicationPage({ searchParams }) {
  const db = createClient();
  const account = await permissions.getAccount(db);
  const destination = await verificationDestination(db, account, 'affiliate', permissions);
  if (!destination) redirect('/signin/affiliater');
  if (destination === '/affiliaterdashboard') redirect(destination);
  const status = await affiliateApplicationStatus(db, account);
  const canSubmit = status === 'unverified' && applicationEnabled(process.env) && eligibleApplicant(account);
  const submissionFailed = ['unavailable', 'denied', 'invalid', 'unconfirmed'].includes(searchParams?.submission);
  return (
    <main className="min-h-[calc(100vh-120px)] flex items-center justify-center px-4 py-8 bg-[linear-gradient(135deg,_#f1e1e6_0%,_#d1a3c7_50%,_#7a6fb0_100%)]">
      <section className="w-full max-w-[380px] rounded-2xl bg-white border border-purple-200 shadow-xl p-6 space-y-4">
        <h1 className="text-xl font-bold text-purple-950">Affiliate application</h1>
        <p className="text-sm text-gray-600">Your email is confirmed. Mobile ownership verification and application approval are separate steps.</p>
        <p role="status" className="rounded-lg border border-purple-200 bg-purple-50 p-3 text-sm text-purple-900">{messages[status] || messages.unverified}</p>
        {submissionFailed && <p role="alert" className="text-sm text-purple-900">Application submission was not confirmed. Check your status before retrying.</p>}
        {canSubmit && (
          <form action={submitAffiliateApplication} className="space-y-3">
            <label className="block text-sm text-gray-700">Sponsor code (optional)
              <input name="sponsorCode" maxLength={128} autoComplete="off" className="mt-1 block w-full rounded-lg border border-purple-200 p-2" />
            </label>
            <p className="text-xs text-gray-600">Your sponsor choice cannot be changed after submission. A purchase referral does not change your sponsor.</p>
            <label className="flex items-start gap-2 text-sm text-gray-700"><input type="checkbox" name="terms" value="accepted" required /> <span>I accept the <Link href="/terms" className="underline text-purple-800">terms</Link> and request affiliate review.</span></label>
            <button type="submit" className="block w-full text-center bg-purple-700 text-white rounded-lg p-2 font-semibold">Submit application</button>
          </form>
        )}
        {/* Full reload intentionally obtains a fresh server authorization and status check. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/affiliate-application" className="block w-full text-center bg-purple-700 text-white rounded-lg p-2 font-semibold">Check status again</a>
        <Link href="/contact" className="text-sm text-purple-800 underline">Contact support</Link>
      </section>
    </main>
  );
}
