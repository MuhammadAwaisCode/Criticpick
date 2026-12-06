'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { getAccount, authorizedDestination } from '@/lib/permissions.js';
import { createClient } from '@/lib/supabase/client';

const UserContext = createContext(undefined);
const initial = { user:null, role:null, loading:true, error:null };
export function UserProvider({ children }) {
  const [state,setState] = useState(initial);
  useEffect(() => {
    const supabase = createClient();
    let active = true, revision = 0, timer;
    async function load(version) {
      try {
        const { data,error } = await supabase.auth.getUser();
        if (!active || version !== revision) return;
        if (!data?.user && (!error || error.name === 'AuthSessionMissingError')) {
          setState({ user:null, role:'guest', loading:false,error:null }); return;
        }
        if (error || !data?.user?.id) throw Error('Session unavailable');
        const user = data.user;
        const account = await getAccount(supabase);
        const destination = account?.id === user.id ? await authorizedDestination(supabase, account, account.role) : null;
        if (!active || version !== revision) return;
        const role = destination && destination !== '/account/mfa' ? account.role : null;
        setState({ user,role,loading:false,error:role ? null : 'Account role unavailable.' });
      } catch { if (active && version === revision) setState({ user:null,role:null,loading:false,error:'Session verification unavailable.' }); }
    }
    const { data:{ subscription } } = supabase.auth.onAuthStateChange(event => {
      const version = ++revision;
      clearTimeout(timer);
      if (event === 'SIGNED_OUT') { setState({ user:null,role:'guest',loading:false,error:null }); return; }
      setState(initial);
      timer = setTimeout(() => load(version),0);
    });
    const version = ++revision;
    load(version);
    return () => { active = false; revision++; clearTimeout(timer); subscription.unsubscribe(); };
  }, []);
  return <UserContext.Provider value={state}>{children}</UserContext.Provider>;
}
export function useUser() {
  const state = useContext(UserContext);
  if (!state) throw new Error('useUser must be used within a UserProvider');
  return state;
}
