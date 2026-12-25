'use client';
import { useRef, useState } from 'react';
import { submitAffiliateDecision } from './actions';

export default function DecisionForm({ id, status, revision, actions, requestId }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const locked = useRef(false);
  async function submit(event) {
    event.preventDefault();
    if (locked.current) return;
    const form = new FormData(event.currentTarget);
    locked.current = true;
    setBusy(true);
    try { setResult(await submitAffiliateDecision(form)); }
    catch { setResult({ ok: false, code: 'unconfirmed' }); }
    finally { setBusy(false); }
  }
  return <form method="post" onSubmit={submit} className="min-w-56 space-y-2">
    <input type="hidden" name="affiliateId" value={id}/><input type="hidden" name="status" value={status}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="requestId" value={requestId}/>
    <fieldset disabled={busy || result !== null} className="space-y-2 disabled:opacity-60">
      <label className="block text-xs">Decision<select name="decision" required className="block w-full rounded border p-2" defaultValue=""><option value="" disabled>Select decision</option>{actions.map(action => <option key={action} value={action}>{action[0].toUpperCase()+action.slice(1)}</option>)}</select></label>
      <label className="block text-xs">Reason<input name="reason" required minLength={3} maxLength={500} className="block w-full rounded border p-2"/></label>
      <button type="submit" className="rounded bg-purple-800 px-3 py-2 text-white">{busy ? 'Submitting…' : 'Confirm decision'}</button>
    </fieldset>
    {result && <div role="status" className="text-xs"><p>{result.ok ? `Recorded: ${result.status}.` : 'Decision not confirmed. Refresh the recorded state before another attempt.'}</p><button type="button" className="underline" onClick={() => window.location.reload()}>Refresh review</button></div>}
  </form>;
}
