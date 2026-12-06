'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { LogOut, Loader2 } from 'lucide-react';

const signInPaths = {
  customer: '/signin/customer', vendor: '/signin/vendor', affiliate: '/signin/affiliater'
};

export default function LogoutButton({ className = '', portal = 'customer' }) {
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  const handleLogout = async () => {
    if (pending.current) return;
    pending.current = true;
    setIsLoading(true);
    setError('');
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      const destination = Object.hasOwn(signInPaths, portal) ? signInPaths[portal] : signInPaths.customer;
      router.replace(destination);
      router.refresh();
    } catch {
      setError('Unable to log out. Please try again.');
    } finally {
      pending.current = false;
      setIsLoading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleLogout}
        disabled={isLoading}
        className={`flex items-center gap-2 px-3 py-2 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-all disabled:opacity-50 cursor-pointer ${className}`}
      >
        {isLoading ? (
          <><Loader2 className="w-3.5 h-3.5 animate-spin" /><span>Logging out...</span></>
        ) : (
          <><LogOut className="w-3.5 h-3.5" /><span>Logout</span></>
        )}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-red-600 break-words">{error}</p>}
    </>
  );
}
