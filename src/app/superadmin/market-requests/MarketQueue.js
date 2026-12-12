'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { submitMarketReview } from './actions';
import { transitions } from '@/services/admin/market-requests.mjs';

const verbs = {approved:'Approve', rejected:'Reject', suspended:'Suspend'};
export default function MarketQueue({rows, state, page, actorId}) {
  const router = useRouter();
  const locked = useRef(false);
  const [busy,setBusy] = useState(false);
  const [refreshing,startRefresh] = useTransition();
  const [notice,setNotice] = useState(null);
  async function submit(event) {
    event.preventDefault();
    if (locked.current || refreshing) return;
    const form = new FormData(event.currentTarget);
    form.set('decision',event.nativeEvent.submitter?.value || '');
    locked.current = true;
    setBusy(true);
    setNotice(null);
    try {
      setNotice(await submitMarketReview(form));
    } catch {
      setNotice({ok:false,error:'Review could not be confirmed. Check the review history.'});
    } finally {
      startRefresh(() => router.refresh());
      locked.current = false;
      setBusy(false);
    }
  }
  return <div className="space-y-4">
    {notice && <p role={notice.ok?'status':'alert'} className={notice.ok?'text-emerald-700':'text-red-700'}>{notice.message || notice.error}</p>}
    {busy && <p role="status">Submitting review…</p>}
    {!rows.length && <p>No market requests on this page.</p>}
    {rows.map(row => <article className="rounded-2xl border bg-white p-5 space-y-2" key={row.vendorId+row.marketCode+row.updatedAt}>
      <h2 className="font-bold">{row.storeName || 'Vendor'} · {row.marketName} ({row.marketCode})</h2>
      <p className="text-sm break-words">{row.storeSlug && row.storeSlug+' · '}Vendor ID {row.vendorId}</p>
      <p className="text-sm">{row.state==='requested'?'Pending':row.state} · {row.currency} · Commerce locked</p>
      <p className="text-sm">Updated {row.updatedAt}</p>
      <Link className="text-purple-800 underline" href={'?'+new URLSearchParams({state,page:String(page),vendor:row.vendorId,market:row.marketCode})}>Review history</Link>
      {row.vendorId!==actorId && transitions[row.state].length>0 && <form onSubmit={submit}>
        <input type="hidden" name="vendor" value={row.vendorId}/><input type="hidden" name="market" value={row.marketCode}/>
        <input type="hidden" name="state" value={row.state}/><input type="hidden" name="version" value={row.updatedAt}/>
        <fieldset disabled={busy || refreshing} className="space-y-2 disabled:opacity-60">
          <label className="block text-sm font-semibold">Decision reason
            <input required name="reason" maxLength={500} pattern=".*\S.*" className="block w-full border rounded-xl p-2 mt-1"/>
          </label>
          <div className="flex flex-wrap gap-2">{transitions[row.state].map(decision=><button type="submit" key={decision} value={decision} className="rounded-xl bg-purple-700 text-white px-4 py-2 text-sm font-semibold">{row.state==='suspended'?'Restore':verbs[decision]}</button>)}</div>
        </fieldset>
      </form>}
    </article>)}
  </div>;
}
