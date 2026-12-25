'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import * as permissions from '@/lib/permissions.js';
import { verificationInput, verificationDestination, affiliateVerificationRedirect } from '@/lib/email-verification';

export default function VerifyEmailForm({ intent }) {
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [until, setUntil] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [verified, setVerified] = useState(false);
  const lock = useRef(false);
  const signin = intent === 'affiliate' ? '/signin/affiliater' : intent === 'vendor' ? '/signin/vendor' : '/signin/customer';
  useEffect(() => {
    if (!until) return;
    const tick = () => setSeconds(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [until]);

  async function perform(resend) {
    if (lock.current || verified || (resend && Date.now() < until)) return;
    const input = verificationInput(email, resend ? undefined : token);
    if (!input) { setError(resend ? 'Enter your registration email.' : 'Enter your registration email and verification code.'); return; }
    lock.current = true;
    setBusy(true); setError(''); setNotice('');
    let confirmed = false;
    try {
      const db = createClient();
      // Session lookup only prevents replacing an existing browser session; authorization uses getAccount below.
      const session = await db.auth.getSession();
      if (session.error) throw session.error;
      if (session.data?.session) { setError('You are already signed in. Sign out before verifying another account.'); return; }
      if (resend) {
        const deadline = Date.now() + 60000;
        setUntil(deadline); setSeconds(60);
        const result = await db.auth.resend({ type: 'signup', email: input.email,
          ...(intent === 'affiliate' ? { options: { emailRedirectTo: affiliateVerificationRedirect(window.location.origin) } } : {}) });
        if (result.error) throw result.error;
        setToken('');
        setNotice('If a new verification code can be sent, check your inbox and use the latest code.');
        return;
      }
      const { data, error: authError } = await db.auth.verifyOtp({ ...input, type: 'email' });
      if (authError) throw authError;
      if (!data?.session || !data?.user?.id) throw new Error('Session not confirmed');
      confirmed = true; setVerified(true); setToken('');

      if (intent === 'affiliate') {
        const logout = await db.auth.signOut({
          scope: 'local'
        });

        if (!logout || logout.error) {
          throw new Error('Unable to close confirmation session');
        }

        window.location.replace(signin);
        return;
      }

      const account = await permissions.getAccount(db);
      const destination = account?.id === data.user.id
        ? await verificationDestination(db, account, intent, permissions) : null;
      if (destination) { window.location.assign(destination); return; }
      setError('Email verification succeeded, but account access could not be confirmed. Sign out and sign in again or contact support.');
    } catch (e) {
      if (confirmed) setError('Email verification succeeded, but account access could not be confirmed. Sign out and sign in again or contact support.');
      else if (e?.status === 429 || ['over_email_send_rate_limit', 'over_request_rate_limit'].includes(e?.code)) setError('Too many requests. Wait before trying again.');
      else if (resend) setError('A new code could not be confirmed. Wait before retrying or contact support.');
      else setError('Verification could not be confirmed. Check the latest code or request a new one.');
    } finally { lock.current = false; setBusy(false); }
  }

  return (
    <main className="min-h-[calc(100vh-120px)] flex items-center justify-center px-4 py-8 bg-stone-50">
      <section className="w-full max-w-md rounded-lg bg-white border border-purple-200 shadow-sm p-6 space-y-4">
        <h1 className="text-xl font-bold text-purple-950">Verify your email</h1>
        <p className="text-sm text-gray-600">Enter the email address you registered with and the latest code from Criticpick.</p>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p>}
        {notice && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-xs text-green-800">{notice}</p>}
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); perform(false); }}>
          <label className="block text-sm text-purple-900">Registration email
            <input required type="email" autoComplete="email" maxLength={254} value={email} disabled={busy || verified} onChange={e => setEmail(e.target.value)} className="block w-full mt-1 p-2 border border-purple-200 rounded-lg" />
          </label>
          <label className="block text-sm text-purple-900">Verification code
            <input required type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" maxLength={10} value={token} disabled={busy || verified} onChange={e => setToken(e.target.value.replace(/[^0-9]/g, ''))} className="block w-full mt-1 p-2 border border-purple-200 rounded-lg tracking-widest" />
          </label>
          <button type="submit" disabled={busy || verified} className="w-full bg-purple-700 text-white rounded-lg p-2 font-semibold disabled:opacity-50">{busy ? 'Please wait…' : 'Verify email'}</button>
          <button type="button" disabled={busy || verified || seconds > 0} onClick={() => perform(true)} className="w-full text-purple-800 text-sm disabled:opacity-50">{seconds > 0 ? `Resend code in ${seconds}s` : 'Resend verification code'}</button>
        </form>
        <Link href={signin} className="text-sm text-purple-800 underline">Back to sign in</Link>
      </section>
    </main>
  );
}
