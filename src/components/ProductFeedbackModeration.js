'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { ReviewForm, ReviewStars, feedbackSources } from './ProductReviews';

export default function ProductFeedbackModeration({ mode }) {
  const [rows, setRows] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [after, setAfter] = useState(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  function refresh() { setRows(null); setError(false); setAfter(null); setRevision(v => v+1); }
  useEffect(() => {
    let active = true;
    createClient().rpc('cp_product_feedback_queue_v1', { p_role: mode, p_after: after }).then(({ data,error }) => {
      if (!active) return;
      if (error || !Array.isArray(data) || data.length > 51 || data.some(r => r.state !== (mode === 'vendor' ? 'pending_vendor' : 'pending_admin'))) { setError(true); return; }
      setRows(data);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [mode,after,revision]);
  async function decide(id,approve) {
    if (lock.current) return;
    if (!window.confirm(approve ? 'Confirm this moderation approval?' : 'Reject this feedback?')) return;
    lock.current=true;setBusy(true);setMessage('');
    try {
      const {data,error}=await createClient().rpc('cp_product_feedback_decide_v1',{p_id:id,p_role:mode,p_approve:approve});
      const expected = approve ? mode === 'vendor' ? 'pending_admin' : 'published' : 'rejected';
      if(error || data?.id !== id || data.state !== expected) throw Error();
      setMessage('Recorded as ' + expected.replaceAll('_',' ') + '.');
      refresh();
    } catch {setMessage('Decision not confirmed. Refresh the queue before retrying.');}
    finally {lock.current=false;setBusy(false);}
  }
  return <main className="mx-auto max-w-4xl space-y-5 p-4">
    <Link href={mode==='vendor'?'/vendoradmin/reviews':'/superadmin'} className="text-sm font-semibold text-purple-800">← Back to dashboard</Link>
    <h1 className="text-2xl font-bold">Product feedback moderation</h1>
    <details className="rounded-xl border bg-white p-4"><summary className="cursor-pointer font-bold">Add authentic customer feedback</summary><div className="mt-3"><ReviewForm mode={mode} onSubmitted={refresh}/></div></details>
    <section className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex items-center justify-between"><h2 className="font-bold">{mode==='vendor'?'Awaiting vendor approval':'Awaiting Super Admin approval'}</h2><button type="button" className="text-sm font-semibold text-purple-800" onClick={refresh} disabled={busy}>Refresh</button></div>
      {message && <p role="status" className="text-sm">{message}</p>}
      {error ? <p role="alert">Review queue could not be loaded.</p> : !rows ? <p>Loading reviews…</p> : rows.length===0 ? <p>No pending reviews.</p> : rows.slice(0,50).map(r => <article key={r.id} className="space-y-2 border-t pt-3">
        <Link href={'/products/'+r.product_id} className="font-semibold text-purple-800">{r.product_title}</Link>
        <div className="flex flex-wrap items-center gap-2"><ReviewStars rating={r.rating}/><strong>{r.display_name}</strong><span className="text-xs text-slate-500">{feedbackSources[r.source]}</span></div>
        <p dir="auto" className="whitespace-pre-wrap break-words text-sm">{r.body}</p>
        {r.evidence && <p className="break-words text-xs text-slate-600">Private source: {r.evidence}</p>}
        <div className="flex gap-2"><button type="button" disabled={busy} onClick={()=>decide(r.id,true)} className="rounded bg-purple-800 px-3 py-2 text-sm text-white disabled:opacity-50">{mode==='vendor'?'Approve for Super Admin':'Approve and publish'}</button><button type="button" disabled={busy} onClick={()=>decide(r.id,false)} className="rounded border px-3 py-2 text-sm text-red-700 disabled:opacity-50">Reject</button></div>
      </article>)}
      {rows?.length===51 && <button type="button" disabled={busy} onClick={()=>{setRows(null);setAfter(rows[49].id);}} className="text-purple-800">Next page</button>}
    </section>
  </main>;
}
