import { randomUUID } from 'node:crypto';
import DecisionForm from './DecisionForm';
import { readDecisionSnapshots } from '@/services/affiliate/admin-decision';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getAccount } from '@/lib/permissions';
import { readAffiliateReview } from '@/services/affiliate/admin-review';

export const dynamic = 'force-dynamic';
const base = '/superadmin/affiliate-applications';
const filters = ['all', 'pending', 'approved', 'rejected', 'suspended'];
const button = 'rounded-lg border px-3 py-2 text-sm disabled:opacity-50';
const href = (status, after) => `${base}?${new URLSearchParams({ status, ...(after ? { after } : {}) })}`;

export default async function AffiliateApplications({ searchParams: queryPromise }) {
  const searchParams = await queryPromise;
  const status = searchParams?.status ?? 'all';
  const after = searchParams?.after ?? null;
  const db = (await createClient());
  const account = await getAccount(db);
  const result = await readAffiliateReview(db, account, { status, after });
  const snapshots = result.ok ? await readDecisionSnapshots(db, account, result.rows, process.env) : null;
  return <main className="max-w-6xl mx-auto p-4 md:p-6 space-y-5">
    <Link href="/superadmin" className="text-sm font-semibold text-purple-800">Back to Super Admin</Link>
    <header><h1 className="text-2xl font-bold text-slate-900">Affiliate applications</h1>
      <p className="text-sm text-slate-600">Review recorded applications and account status. Mobile OTP verification is not enabled. A phone number is not proof of ownership.</p></header>
    <section className="rounded-xl border bg-white p-4 space-y-4">
      <nav aria-label="Affiliate status filters" className="flex flex-wrap gap-2">{filters.map(filter => <Link key={filter} href={href(filter)} aria-current={filter === status ? 'page' : undefined} className={`${button} capitalize ${filter === status ? 'bg-purple-50 text-purple-800' : ''}`}>{filter}</Link>)}</nav>
      {!result.ok ? <p role="alert" className="text-sm text-red-700">Affiliate records could not be verified. No approval is available.</p> : result.rows.length === 0 ? <p className="text-sm text-slate-600">No matching recorded rows on this page.</p> : <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="border-b"><th className="p-2">Applicant</th><th className="p-2">Recorded status</th><th className="p-2">Recorded rank</th><th className="p-2">Created</th><th className="p-2">Review</th></tr></thead><tbody>{result.rows.map(row => <tr key={row.id} className="border-b"><td className="p-2"><strong>{row.name || 'Not recorded'}</strong><div className="text-xs text-slate-500 break-all">{row.id}</div></td><td className="p-2">{row.status}</td><td className="p-2">{row.rank || 'Not recorded'}</td><td className="p-2">{row.createdAt?.slice(0, 10) || 'Not recorded'}</td><td className="p-2 space-y-2">{snapshots?.get(row.id)?.actions.length ? <DecisionForm key={`${row.id}:${snapshots.get(row.id).revision}`} id={row.id} status={row.status} revision={snapshots.get(row.id).revision} actions={snapshots.get(row.id).actions} requestId={randomUUID()}/> : <span className="text-slate-500">No verified decision available</span>}{snapshots?.get(row.id)?.last && <details className="text-xs"><summary>Last recorded decision</summary><p>{snapshots.get(row.id).last.action}: {snapshots.get(row.id).last.reason}</p><p>{snapshots.get(row.id).last.at}</p><p className="break-all">Admin: {snapshots.get(row.id).last.actor_id}</p></details>}</td></tr>)}</tbody></table></div>}
      <div className="flex flex-wrap gap-2">{after !== null && <Link className={button} href={href(filters.includes(status) ? status : 'all')}>First page</Link>}{result.next && <Link className={button} href={href(status, result.next)}>Next page</Link>}</div>
    </section>
    {!snapshots && <p className="text-sm text-slate-600">Decision transaction unavailable. Verify the enabled configuration and database authorization before changing records.</p>}
  </main>;
}
