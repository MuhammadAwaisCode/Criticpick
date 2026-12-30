'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import Link from 'next/link';
import { isValidAuthEmail, authErrorMessage } from '@/lib/auth-errors.mjs';
import {
  requestAffiliateEmailOtp,
  confirmAffiliateEmailOtp,
  clearAffiliateLoginSession,
  requestAffiliateGoogleOtp,
  confirmAffiliateGoogleOtp
} from '@/actions/affiliateNativeAuthActions';
import {
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  Share2,
  LogIn,
} from 'lucide-react';

function AffiliaterSignInForm() {
  const searchParams = useSearchParams();
  const googleMode = searchParams.get('google') === '1';
  const busy = useRef(false);
  const [otpStage, setOtpStage] = useState(false);
  const [sessionConflict, setSessionConflict] = useState(false);
  const [otp, setOtp] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;

    const timer = setTimeout(() => {
      setCooldown(value => Math.max(0, value - 1));
    }, 1000);

    return () => clearTimeout(timer);
  }, [cooldown]);

  // State variables
  const [formValues, setFormValues] = useState({ identifier: '', password: '' });
  const [errors, setErrors] = useState({});
  const [authError, setAuthError] = useState(
    searchParams.get('error') === 'account-unavailable'
      ? 'This account cannot be used for affiliate registration or sign-in. Please use another account.'
      : searchParams.get('error') === 'auth-failed'
        ? 'Authentication could not be verified. Please use your registered account or contact support.'
        : ''
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  // UI States
  const [showPassword, setShowPassword] = useState(false);
  const avatarLetter = formValues.identifier.trim().charAt(0).toUpperCase() || '?';

  // Input fields change handler
  function handleFieldChange(field, value) {
    setFormValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    setAuthError('');

  }

  function validate() {
    const nextErrors = {};
    if (!formValues.identifier.trim()) {
      nextErrors.identifier = 'Email address is required';
    } else if (!isValidAuthEmail(formValues.identifier)) {
      nextErrors.identifier = 'Enter a valid email address';
    }
    if (!formValues.password) nextErrors.password = 'Password is required';
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function runAuth(operation) {
    if (busy.current) return;

    busy.current = true;
    setIsSubmitting(true);
    setAuthError('');

    try {
      await operation();
    } catch {
      setAuthError(
        'Unable to complete verification. Please try again.'
      );
    } finally {
      busy.current = false;
      setIsSubmitting(false);
    }
  }

  async function sendCode() {
    let registration = null;

    if (googleMode && searchParams.get('register') === '1') {
      registration = { sponsorHint: null };

      try {
        const raw = sessionStorage.getItem(
          'cp-affiliate-google-registration'
        );

        if (raw) {
          const draft = JSON.parse(raw);

          if (
            Number.isSafeInteger(draft.createdAt) &&
            Date.now() >= draft.createdAt &&
            Date.now() - draft.createdAt <= 900000
          ) registration = { sponsorHint: draft.sponsorHint ?? null };
        }
      } catch {}
    }

    const result = googleMode
      ? await requestAffiliateGoogleOtp(registration)
      : await requestAffiliateEmailOtp(
          formValues.identifier.trim(),
          formValues.password
        );

    if (result?.ok !== true) {
      setSessionConflict(
        result?.reason === 'session_unavailable'
      );
      setAuthError(
        googleMode
          ? 'Unable to request Google verification. Please restart login or try again later.'
          : 'Unable to request a verification code. Check your credentials or try again later.'
      );
      return;
    }

    setSessionConflict(false);
    if (googleMode) {
      try {
        sessionStorage.removeItem('cp-affiliate-google-registration');
      } catch {}
    }

    if (googleMode && result.email) {
      setFormValues({
        identifier: result.email,
        password: ''
      });
    }
    setOtpStage(true);
    setShowPassword(false);
    setOtp('');
    setCooldown(60);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (busy.current || (!googleMode && !validate())) return;

    if (otpStage && !/^[0-9]{6,10}$/.test(otp)) {
      setAuthError('Enter a valid email verification code.');
      return;
    }

    await runAuth(async () => {
      if (!otpStage) {
        await sendCode();
        return;
      }

      const result = googleMode
        ? await confirmAffiliateGoogleOtp(otp)
        : await confirmAffiliateEmailOtp(
            formValues.identifier.trim(),
            formValues.password,
            otp
          );

      if (
        result?.ok !== true ||
        ![
          '/affiliate-application',
          '/affiliaterdashboard'
        ].includes(result.destination)
      ) {
        setAuthError(
          'Verification failed or access is unavailable. Check the code and try again.'
        );
        return;
      }

      setOtp('');
      setFormValues({ identifier: '', password: '' });
      window.location.replace(
        result.destination === '/affiliaterdashboard'
          ? '/affiliaterdashboard/profile'
          : result.destination
      );
    });
  }

  async function handleResend() {
    if (!otpStage || cooldown > 0 || busy.current) {
      return;
    }

    await runAuth(sendCode);
  }

  async function handleClearSession() {
    await runAuth(async () => {
      const result = await clearAffiliateLoginSession();

      if (result?.ok !== true) {
        setAuthError('Unable to sign out. Please try again.');
        return;
      }

      if (googleMode) {
        window.location.replace('/signin/affiliater');
        return;
      }

      setSessionConflict(false);
      setOtpStage(false);
      setOtp('');
      setCooldown(0);
      setFormValues(previous => ({
        ...previous,
        password: ''
      }));
    });
  }

  function restartLogin() {
    if (busy.current) return;

    if (googleMode) {
      void handleClearSession();
      return;
    }

    setOtpStage(false);
    setOtp('');
    setCooldown(0);
    setAuthError('');
    setErrors({});
    setFormValues(previous => ({
      ...previous,
      password: ''
    }));
  }

  async function handleGoogleSignIn() {
    if (busy.current || googleMode || otpStage) return;

    busy.current = true;
    setIsSubmitting(true);
    setAuthError('');

    let redirecting = false;

    try {
      const supabase = createClient();
      const current = await supabase.auth.getSession();

      if (current.error) throw current.error;

      if (current.data?.session) {
        setSessionConflict(true);
        setAuthError('Sign out before starting another Google login.');
        return;
      }

      try {
        sessionStorage.removeItem('cp-affiliate-google-registration');
      } catch {}

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin +
            '/auth/callback?role=affiliate&flow=google'
        }
      });

      if (error) throw error;
      redirecting = true;
    } catch (error) {
      setAuthError(authErrorMessage(error, 'google'));
    } finally {
      if (!redirecting) {
        busy.current = false;
        setIsSubmitting(false);
      }
    }
  }

  const isEmailInput = formValues.identifier.includes('@');

  return (
    <div className="bg-stone-50 min-h-[calc(100vh-120px)] flex items-center justify-center px-4 py-8 w-full">
      <div className="bg-white p-5 sm:p-7 rounded-lg shadow-sm w-full max-w-md border border-purple-200">
        
        {/* Header */}
        <div className="flex flex-col items-center mb-3">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 text-xs font-semibold mb-3 border border-purple-200">
            <Share2 className="w-3 h-3 text-purple-700" />
            Affiliate Portal Login
          </span>

          <div className="w-14 h-14 rounded-full bg-purple-50 border-2 border-purple-300 flex items-center justify-center overflow-hidden text-purple-900 font-bold text-xl shadow-inner">
            <span>{avatarLetter}</span>
          </div>
        </div>

        <h2 className="text-xl font-bold text-center text-purple-950">Welcome Back</h2>
        <p className="text-[11px] text-center text-purple-600 mb-4">
          Sign in to track your referrals & commissions
        </p>

        {/* Error Alert */}
        {authError && (
          <div className="mb-4 p-2.5 bg-red-50 border border-red-300 text-red-700 text-xs rounded-lg flex items-start gap-2 shadow-sm">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span className="leading-snug font-medium">{authError}</span>
          </div>
        )}

        {sessionConflict && (
          <div className="mb-3 text-xs text-purple-900">
            <p className="mb-2">
              An existing session may be preventing login.
              Sign out before starting a new login.
            </p>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleClearSession}
              className="font-semibold text-purple-700 hover:underline disabled:opacity-50"
            >
              Sign out of current session
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          
          {/* Email / Username Input */}
          <div className="mb-3">
            <label className="block text-xs font-semibold text-purple-900 mb-1">Email Address</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-400">
                {isEmailInput ? <Mail className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
              </div>
              <input
                type="text"
                id="login-identifier"
                autoComplete="email"
                value={formValues.identifier}
                onChange={(e) => handleFieldChange('identifier', e.target.value)}
                placeholder={googleMode ? "Google account email" : "email@domain.com"}
                disabled={isSubmitting || otpStage || googleMode}
                className={`w-full pl-9 pr-3 py-2 text-xs sm:text-sm border rounded-lg text-purple-950 placeholder-purple-300 focus:outline-none focus:border-purple-600 transition-all disabled:bg-gray-50 ${
                  errors.identifier ? 'border-red-400 bg-red-50/20' : 'border-purple-200'
                }`}
              />
            </div>
            {errors.identifier && (
              <span className="text-[11px] text-red-500 pt-0.5 block font-medium">
                {errors.identifier}
              </span>
            )}
          </div>

          {!googleMode && (<>
          {/* Password Input */}
          <div className="mb-1.5">
            <label className="block text-xs font-semibold text-purple-900 mb-1">Password</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-400">
                <Lock className="w-3.5 h-3.5" />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                id="login-password"
                autoComplete="current-password"
                value={formValues.password}
                onChange={(e) => handleFieldChange('password', e.target.value)}
                placeholder="••••••••"
                disabled={isSubmitting || otpStage}
                className={`w-full pl-9 pr-9 py-2 text-xs sm:text-sm border rounded-lg text-purple-950 placeholder-purple-300 focus:outline-none focus:border-purple-600 transition-all disabled:bg-gray-50 ${
                  errors.password ? 'border-red-400 bg-red-50/20' : 'border-purple-200'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                disabled={isSubmitting || otpStage}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-purple-400 hover:text-purple-700 transition"
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            {errors.password && (
              <span className="text-[11px] text-red-500 pt-0.5 block font-medium">
                {errors.password}
              </span>
            )}
          </div>

          {/* Forgot Password */}
          <div className="mb-4 text-right">
            <Link
              href="/forgot-password"
              className="text-xs font-semibold text-purple-700 hover:text-purple-950 hover:underline transition"
            >
              Forgot Password?
            </Link>
            <Link href="/verify-email/affiliate" className="block text-xs font-semibold text-purple-700 hover:underline">Verify email</Link>
          </div>

          </>)}

          {googleMode && !otpStage && (
            <p className="mb-4 text-xs text-purple-700">
              Request a verification code for your Google account.
            </p>
          )}

          {otpStage && (
            <div className="mb-4">
              <p
                role="status"
                className="text-xs text-purple-700 mb-2"
              >
                Verification code requested.
                Check your email inbox.
              </p>

              <label
                htmlFor="affiliate-login-otp"
                className="block text-xs font-semibold text-purple-900 mb-1"
              >
                Email Verification Code
              </label>

              <input
                id="affiliate-login-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                value={otp}
                disabled={isSubmitting}
                onChange={(event) => {
                  setOtp(
                    event.target.value.replace(/[^0-9]/g, '')
                  );
                  setAuthError('');
                }}
                placeholder="Enter verification code"
                className="w-full px-3 py-2 text-xs sm:text-sm border border-purple-200 rounded-lg text-purple-950 focus:outline-none focus:border-purple-600 disabled:bg-gray-50"
              />

              <div className="mt-2 flex justify-between gap-2">
                <button
                  type="button"
                  onClick={restartLogin}
                  disabled={isSubmitting}
                  className="text-xs font-semibold text-purple-700 hover:underline disabled:opacity-50"
                >
                  Change login details
                </button>

                <button
                  type="button"
                  onClick={handleResend}
                  disabled={isSubmitting || cooldown > 0}
                  className="text-xs font-semibold text-purple-700 hover:underline disabled:opacity-50"
                >
                  {cooldown > 0
                    ? `Resend in ${cooldown}s`
                    : 'Resend code'}
                </button>
              </div>
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full bg-purple-700 text-white py-2.5 px-4 rounded-lg hover:bg-purple-800 transition-all font-semibold shadow-sm border border-purple-700 disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-2 text-xs sm:text-sm"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Authenticating...</span>
              </>
            ) : (
              <>
                <LogIn className="w-3.5 h-3.5" />
                <span>
                  {otpStage
                    ? 'Verify & Login'
                    : googleMode ? 'Send verification code' : 'Login to Portal'}
                </span>
              </>
            )}
          </button>
        </form>

        <div className="relative my-4">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-purple-200"></div>
          </div>
          <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
            <span className="px-2.5 bg-white text-purple-400 font-semibold">Or continue with</span>
          </div>
        </div>

        {/* Google Login */}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isSubmitting || otpStage || googleMode}
          className="w-full flex items-center justify-center gap-2 bg-white hover:bg-purple-50/50 text-gray-700 py-2 px-4 rounded-lg transition-all font-semibold border border-purple-200 disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed text-xs shadow-sm"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
              Sign in with Google
        </button>

        <p className="mt-4 text-center text-[11px] text-purple-800 font-medium">
          Do not have an affiliate account?{' '}
          <Link href="/signup/affiliater" className="text-purple-950 font-bold hover:underline">
            Register here
          </Link>
        </p>

      </div>
    </div>
  );
}

export default function AffiliaterSignIn() {
  return (
    <Suspense fallback={null}>
      <AffiliaterSignInForm />
    </Suspense>
  );
}
