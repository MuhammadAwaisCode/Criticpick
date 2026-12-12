
'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { decideStorePolicy } from '@/actions/storePolicyActions';

export default function PolicyDecision({ row }) {
  const router = useRouter();
  const lock = useRef(false);
  const [reason, setReason] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  async function submit(decision) {
    if (lock.current) return;

    if (decision === 'approved' && !reviewed) return;

    if (decision !== 'approved' && !reason.trim()) {
      setMessage({
        success: false,
        text: 'A review reason is required.'
      });
      return;
    }

    lock.current = true;
    setBusy(true);
    setMessage(null);

    try {
      const result = await decideStorePolicy(
        row.vendor_id,
        row.revision,
        decision,
        reason
      );

      setMessage({
        success: result.success,
        text: result.success
          ? `Policy ${result.state}.`
          : result.error
      });

      if (result.success) router.refresh();
    } catch {
      setMessage({
        success: false,
        text: 'Decision not confirmed. Refresh before retrying.'
      });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  if (!['pending','approved'].includes(row.state))
    return null;

  return (
    <div className="border-t pt-4 space-y-3">
      <textarea
        aria-label="Review reason"
        maxLength={500}
        value={reason}
        disabled={busy || message?.success}
        onChange={e => setReason(e.target.value)}
        placeholder="Review reason"
        className="border rounded-lg w-full p-3 text-sm"
      />

      {row.state === 'pending' && (
        <label className="flex gap-2 items-start text-sm">
          <input
            type="checkbox"
            checked={reviewed}
            onChange={e => setReviewed(e.target.checked)}
          />
          I have reviewed these terms and confirmed that they
          do not weaken marketplace policies or customer rights.
        </label>
      )}

      <div className="flex gap-3">
        {row.state === 'pending' ? (
          <>
            <button
              type="button"
              disabled={busy || !reviewed || message?.success}
              onClick={() => submit('approved')}
              className="bg-emerald-700 text-white px-4 py-2 rounded-lg disabled:opacity-50"
            >
              Approve & Publish
            </button>

            <button
              type="button"
              disabled={busy || !reason.trim() || message?.success}
              onClick={() => submit('rejected')}
              className="bg-red-700 text-white px-4 py-2 rounded-lg disabled:opacity-50"
            >
              Reject
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy || !reason.trim() || message?.success}
            onClick={() => submit('revoked')}
            className="bg-red-700 text-white px-4 py-2 rounded-lg disabled:opacity-50"
          >
            Revoke Publication
          </button>
        )}
      </div>

      {busy && <p role="status">Processing decision...</p>}

      {message && (
        <p
          role={message.success ? 'status' : 'alert'}
          className={message.success ? 'text-green-700' : 'text-red-700'}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
