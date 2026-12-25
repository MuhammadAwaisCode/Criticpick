
import Link from 'next/link';
import { readPolicyQueue } from '@/actions/storePolicyActions';
import PolicyDecision from './PolicyDecision';

export const dynamic = 'force-dynamic';

export default async function StorePolicyReview({ searchParams: queryPromise }) {
  const searchParams = await queryPromise;
  const states = ['pending', 'approved', 'rejected', 'revoked'];
  const state = searchParams.state ?? 'pending';
  const result = await readPolicyQueue(
    state,
    searchParams.after ?? null
  );

  return (
    <main className="max-w-6xl mx-auto p-6 space-y-6">
      <Link href="/superadmin" className="text-sm underline">
        Back to Super Admin
      </Link>

      <h1 className="text-2xl font-bold">
        Store Policy Reviews
      </h1>

      <p className="text-sm text-slate-600">
        Review vendor terms against marketplace policy before publication.
        Eligible returns must retain the mandatory seven-day window.
      </p>

      <nav className="flex flex-wrap gap-3">
        {states.map(value => (
          <Link
            key={value}
            href={`/superadmin/store-policies?state=${value}`}
            className={`border rounded-lg px-4 py-2 capitalize ${
              state === value ? 'bg-slate-900 text-white' : 'bg-white'
            }`}
          >
            {value}
          </Link>
        ))}
      </nav>

      {!result.success ? (
        <p role="alert" className="text-red-700">
          {result.error}
        </p>
      ) : result.rows.length === 0 ? (
        <p className="p-6 border rounded-xl">
          No matching policy records.
        </p>
      ) : (
        result.rows.map(row => (
          <article
            key={`${row.vendor_id}:${row.revision}`}
            className="bg-white border rounded-xl p-5 space-y-4"
          >
            <h2 className="font-bold text-lg">
              {row.store_slug || 'Store URL not configured'}
            </h2>

            <p className="text-xs text-slate-500 break-all">
              Vendor: {row.vendor_id} | Revision: {row.revision}
            </p>

            <p className="text-sm capitalize">
              Status: {row.state}
            </p>

            {[
              ['Return & Refund', 'returnPolicyDetails'],
              ['Warranty', 'warrantyDetails'],
              ['Terms & Conditions', 'termsAndConditions']
            ].map(([label, key]) => (
              <section key={key}>
                <h3 className="font-semibold">{label}</h3>
                <p className="text-sm whitespace-pre-wrap break-words">
                  {row.fields[key] || 'No additional terms supplied.'}
                </p>
              </section>
            ))}

            {row.reason && (
              <p className="text-sm break-words">
                Review reason: {row.reason}
              </p>
            )}

            <PolicyDecision row={row} />
          </article>
        ))
      )}

      {result.success && result.next && (
        <Link
          className="underline"
          href={`/superadmin/store-policies?state=${state}&after=${result.next}`}
        >
          Next page
        </Link>
      )}
    </main>
  );
}
