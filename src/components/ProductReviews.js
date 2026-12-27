'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { FiStar, FiEdit3 } from 'react-icons/fi';
import { createClient } from '@/lib/supabase/client';
import { useUser } from '@/context/UserContext';

export const feedbackSources = { customer: 'Customer review', vendor: 'Seller-submitted feedback', staff: 'Staff-submitted feedback' };

export function ReviewStars({ rating }) {
  return <span aria-label={rating + ' out of 5 stars'} role="img" className="inline-flex gap-0.5 text-amber-500">
    {Array.from({ length: 5 }, (_, i) => <FiStar key={i} aria-hidden="true" fill={i < Math.round(rating) ? 'currentColor' : 'none'} />)}
  </span>;
}

export function ReviewForm({ productId, mode = 'customer', onSubmitted }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [rating, setRating] = useState(5);
  const lock = useRef(false);
  const input = 'w-full rounded-md border border-stone-300 bg-white p-2 text-sm';
  async function submit(event) {
    event.preventDefault();
    if (lock.current) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const id = productId ?? String(values.get('product')).trim();
    lock.current = true;
    setBusy(true); setMessage('');
    try {
      const { data, error } = await createClient().rpc('cp_product_feedback_submit_v1', {
        p_product: id, p_rating: rating, p_body: String(values.get('body')).trim(),
        p_display_name: String(values.get('name')).trim(), p_role: mode,
        p_evidence: mode === 'customer' ? null : String(values.get('evidence')).trim()
      });
      if (error || data?.product_id !== id.toLowerCase() || data?.state !== 'pending_vendor' || typeof data.id !== 'string') throw Error();
      form.reset(); setRating(5);
      setMessage('Submitted. Awaiting vendor and Super Admin approval.');
      onSubmitted?.();
    } catch { setMessage('Submission not confirmed. Check your eligibility or whether you already submitted a review.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={busy} className="space-y-3">
        {!productId && <label className="block space-y-1 text-sm font-semibold">Product ID<input name="product" required pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" className={input} /></label>}
        <label className="block space-y-1 text-sm font-semibold">Display name<input name="name" required maxLength={80} className={input}/></label>
        <label className="block space-y-1 text-sm font-semibold">Rating<select value={rating} onChange={e => setRating(Number(e.target.value))} className={input}>{[5,4,3,2,1].map(value => <option key={value} value={value}>{value} / 5</option>)}</select></label>
        <label className="block space-y-1 text-sm font-semibold">Review<textarea name="body" required minLength={10} maxLength={2000} rows={4} className={input}/></label>
        {mode !== 'customer' && <label className="block space-y-1 text-sm font-semibold">Original feedback source (private)<textarea name="evidence" required minLength={10} maxLength={500} rows={2} className={input} placeholder="Consent and source reference; do not include contact or payment details."/></label>}
        <p className="text-xs text-slate-600">{mode === 'customer' ? 'Write about your actual experience. Your display name and review will be public after approval.' : 'Only submit authentic feedback with permission. Published feedback will be labelled as seller- or staff-submitted.'}</p>
        <button type="submit" className="rounded-lg bg-purple-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Submitting…' : 'Submit for approval'}</button>
      </fieldset>
      {message && <p role="status" className="text-sm text-slate-700">{message}</p>}
    </form>
  );
}

export default function ProductReviews({ productId }) {
  const { role, loading: accountLoading } = useUser();
  const [records, setRecords] = useState(null);
  const [error, setError] = useState(false);
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    let active = true;
    createClient().rpc('cp_product_feedback_public_v1', { p_product: productId, p_offset: offset }).then(({ data, error }) => {
      if (!active) return;
      if (error || data?.product_id !== productId || !Number.isSafeInteger(data.count) || data.count < 0 ||
          !Array.isArray(data.reviews) || data.reviews.length > 20 || data.reviews.some(r =>
            !r?.id || !Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5 || typeof r.body !== 'string' ||
            typeof r.display_name !== 'string' || !Object.hasOwn(feedbackSources, r.source)) ||
          (data.count > 0 && (!Number.isFinite(Number(data.average)) || Number(data.average) < 1 || Number(data.average) > 5))) {
        setError(true); return;
      }
      setRecords(data);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [productId, offset, retry]);

  return <section className="border-t border-stone-300 pt-5">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-extrabold text-slate-950 sm:text-2xl">Customer ratings &amp; reviews</h2>
      {!accountLoading && (role === 'customer' ? <button type="button" onClick={() => setWriting(v => !v)} aria-expanded={writing} className="inline-flex items-center gap-2 rounded-lg bg-purple-800 px-4 py-2.5 text-sm font-bold text-white"><FiEdit3/>{writing ? 'Close review form' : 'Write a Review'}</button> :
        role === 'guest' ? <Link href="/signin/customer" className="inline-flex items-center gap-2 rounded-lg bg-purple-800 px-4 py-2.5 text-sm font-bold text-white"><FiEdit3/>Sign in to review</Link> : null)}
    </div>
    {writing && role === 'customer' && <div className="mb-4 max-w-xl rounded-lg border border-stone-200 bg-white p-4"><ReviewForm productId={productId}/></div>}
    <div className="space-y-3 rounded-lg border border-stone-200 bg-white p-4 sm:p-5">
      {error ? <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600"><p>Reviews temporarily unavailable.</p><button type="button" onClick={() => {setError(false);setRecords(null);setRetry(n => n+1);}} className="font-bold text-purple-800 underline">Retry</button></div>
        : !records ? <p role="status" className="text-sm text-slate-500">Loading reviews…</p>
        : records.count === 0 ? <div className="flex items-center gap-4"><FiStar className="text-4xl text-slate-400" aria-hidden="true"/><div><p className="text-lg font-bold text-slate-950">No reviews yet</p><p className="text-sm text-slate-600">Be the first to review this product.</p></div></div>
        : <>
          <div className="flex flex-wrap items-center gap-3"><strong className="text-2xl">{Number(records.average).toFixed(1)} / 5</strong><ReviewStars rating={Number(records.average)}/><span className="text-sm text-slate-600">({records.count} approved reviews)</span></div>
          {records.reviews.map(r => <article key={r.id} className="space-y-2 border-t border-stone-200 pt-3"><div className="flex flex-wrap items-center gap-3"><ReviewStars rating={r.rating}/><strong className="break-words text-sm">{r.display_name}</strong><span className="text-xs text-slate-500">{feedbackSources[r.source]}</span></div><p dir="auto" className="whitespace-pre-wrap break-words text-sm text-slate-700">{r.body}</p></article>)}
          <div className="flex gap-4 text-sm font-semibold text-purple-800">
            {offset > 0 && <button type="button" onClick={() => {setRecords(null);setOffset(v => Math.max(0,v-20));}}>Previous</button>}
            {offset + 20 < records.count && offset < 10000 && <button type="button" onClick={() => {setRecords(null);setOffset(v => v+20);}}>Next</button>}
          </div>
        </>}
    </div>
  </section>;
}
