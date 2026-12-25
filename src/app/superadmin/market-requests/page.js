import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getAccount } from '@/lib/permissions';
import { filters, readMarketPage, pageSize } from '@/services/admin/market-requests.mjs';
import MarketQueue from './MarketQueue';

export const dynamic = 'force-dynamic';
const label = state => state==='requested'?'Pending':state.charAt(0).toUpperCase()+state.slice(1);
const link = params => '/superadmin/market-requests?'+new URLSearchParams(params);
const linkClass = 'rounded-xl px-3 py-2 text-sm font-semibold text-purple-800 hover:bg-purple-50';
function pageNumber(value) {
  return value===undefined ? 1 : typeof value==='string' && /^[1-9]\d{0,5}$/.test(value) ? Number(value) : NaN;
}
export default async function MarketRequests({searchParams: queryPromise}) {
  const searchParams = await queryPromise;
  const {state='requested',vendor,market} = searchParams;
  const history = vendor!==undefined || market!==undefined;
  const queuePage = pageNumber(searchParams.page);
  const page = history ? pageNumber(searchParams.historyPage) : queuePage;
  const db = await createClient();
  const account = await getAccount(db);
  const result = await readMarketPage(db,account,{state,page,vendor,market});
  const queueParams = {state,page:String(queuePage)};
  const pageLink = n => link(history?{...queueParams,vendor,market,historyPage:String(n)}:{state,page:String(n)});
  return <main className="mx-auto max-w-5xl p-4 sm:p-8 space-y-5 text-slate-900">
    <Link className={linkClass} href="/superadmin">← Super Admin</Link>
    <h1 className="text-2xl font-black">{history?'Market review history':'Market requests'}</h1>
    {history ? <Link className={linkClass} href={link(queueParams)}>← Market requests</Link> :
      <nav aria-label="Market status" className="flex flex-wrap gap-1">{filters.map(s=><Link className={linkClass+(s===state?' bg-purple-100':'')} aria-current={s===state?'page':undefined} key={s} href={link({state:s})}>{label(s)}</Link>)}</nav>}
    {!result.ok ? <p role="alert" className="text-red-700">{result.error}</p> : <>
      {history ? <section className="space-y-3">
        <p className="break-words">Vendor {vendor} · {market}</p>
        {!result.rows.length && <p>No reviews on this page.</p>}
        {result.rows.map(row=><article key={row.id} className="rounded-2xl border bg-white p-5 space-y-1 break-words">
          <h2 className="font-bold">{label(row.previousState)} → {label(row.decision)}</h2>
          <p>{row.reason}</p><p className="text-sm">Reviewed by {row.actorId} · {row.createdAt}</p>
        </article>)}
      </section> : <MarketQueue key={state+page} rows={result.rows} page={page} state={state} actorId={account.id}/>}
      <nav aria-label="Pagination" className="flex items-center gap-3">
        {page>1 && <Link className={linkClass} href={pageLink(page-1)}>Previous</Link>}
        <span>Page {page}</span>
        {result.hasMore && page*pageSize<=1000000 && <Link className={linkClass} href={pageLink(page+1)}>Next</Link>}
      </nav>
    </>}
  </main>;
}
