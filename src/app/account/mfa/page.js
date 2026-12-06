'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { enrollmentQR, factorDecision, validCode } from './mfa-flow';

class MFAError extends Error {}

export default function MFAPage() {
  const [factorId, setFactorId] = useState('');
  const [qrCode, setQrCode] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [verified, setVerified] = useState(false);
  const generation = useRef(0), locked = useRef(false), owner = useRef(null);
  const client = useRef(null);
  useEffect(() => {
    const supabase = createClient();
    client.current = supabase;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user?.id ?? null;
      if (event === 'SIGNED_OUT' || (owner.current && id !== owner.current)) {
        generation.current++; locked.current = false; owner.current = null;
        setFactorId(''); setQrCode(''); setCode(''); setVerified(false); setBusy(false); setError('Session changed. Start again.');
      } else if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') setVerified(false);
    });
    return () => { generation.current++; locked.current = false; subscription.unsubscribe(); client.current = null; };
  }, []);
  async function run(task) {
    if (locked.current || !client.current) return;
    locked.current = true;
    const version = ++generation.current;
    const active = () => version === generation.current;
    setBusy(true); setError(''); setVerified(false);
    try { await task(client.current, active); }
    catch (err) { if (active()) { setError(err instanceof MFAError ? err.message : 'MFA operation unavailable.'); setCode(''); } }
    finally { if (active()) { locked.current = false; setBusy(false); } }
  }
  function startMFA() {
    return run(async (supabase, active) => {
      setFactorId(''); setQrCode(''); setCode('');
      const { data, error } = await supabase.auth.getUser();
      if (!active()) return;
      if (error || !data?.user?.id) throw new MFAError('Please sign in first.');
      owner.current = data.user.id;
      const result = await supabase.auth.mfa.listFactors();
      if (!active()) return;
      if (result.error) throw new MFAError('Unable to retrieve MFA settings.');
      const decision = factorDecision(result.data);
      if (decision.type === 'verify') { setFactorId(decision.id); return; }
      if (decision.type !== 'enroll') throw new MFAError('Existing enrollment needs secure recovery. No factor has been removed.');
      const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp' });
      if (!active()) return;
      const qr = enrollmentQR(enrolled.data?.totp?.qr_code);
      if (enrolled.error || !enrolled.data?.id || !qr) throw new MFAError('MFA enrollment unavailable.');
      setFactorId(enrolled.data.id); setQrCode(qr);
    });
  }
  function verifyMFA(event) {
    event.preventDefault();
    if (!factorId || !validCode(code)) { setError('Enter a valid six-digit code.'); return; }
    return run(async (supabase, active) => {
      const before = await supabase.auth.getUser();
      if (!active()) return;
      if (before.error || !owner.current || before.data?.user?.id !== owner.current) throw new MFAError('Session changed. Sign in again.');
      const result = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (!active()) return;
      if (result.error) throw new MFAError('Verification failed. Check your code.');
      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      const after = await supabase.auth.getUser();
      if (!active()) return;
      if (assurance.error || assurance.data?.currentLevel !== 'aal2' || after.error || after.data?.user?.id !== owner.current) throw new MFAError('Unable to confirm MFA session.');
      setQrCode(''); setCode(''); setFactorId(''); setVerified(true);
    });
  }
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
      <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-lg">
        <h1 className="text-2xl font-bold text-gray-900">Account Security</h1>
        <p className="mt-2 text-sm text-gray-600">Secure your Criticpick account using an authenticator app.</p>
        {error && <p role="alert" className="mt-4 rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {verified ? <div role="status" className="mt-4 rounded bg-green-50 p-4 text-green-800">MFA successfully verified for this session (AAL2). <a className="block underline mt-2" href="/superadmin">Admin portal (authorized administrators only)</a></div> : <>
          {!factorId && <button type="button" onClick={startMFA} disabled={busy} className="mt-6 w-full rounded-lg bg-purple-700 p-3 text-white disabled:opacity-50">{busy ? 'Processing...' : 'Set Up or Verify MFA'}</button>}
          {qrCode && <div className="mt-6 text-center"><p className="mb-3 text-sm text-gray-600">Scan this QR code using your authenticator app. Keep it private.</p><img src={qrCode} alt="Authenticator enrollment QR code" className="mx-auto h-48 w-48" /></div>}
          {factorId && <form onSubmit={verifyMFA} className="mt-6"><label htmlFor="verification-code" className="text-sm font-medium">Authenticator verification code</label><input id="verification-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required disabled={busy} placeholder="000000" className="mt-2 w-full rounded-lg border p-3 text-center text-xl tracking-widest" /><button type="submit" disabled={busy || !validCode(code)} className="mt-4 w-full rounded-lg bg-purple-700 p-3 text-white disabled:opacity-50">{busy ? 'Verifying...' : 'Verify MFA'}</button></form>}
        </>}
      </div>
    </div>
  );
}
