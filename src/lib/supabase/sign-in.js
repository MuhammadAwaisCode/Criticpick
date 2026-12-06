import { getAccount, authorizedDestination } from '../permissions.js';
export async function signIn(supabase, email, password, expectedRole) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  try {
    const destination = await authorizedDestination(supabase, await getAccount(supabase), expectedRole);
    if (!destination) throw new Error('This account does not have access to this portal.');
    return destination;
  } catch (error) {
    const result = await supabase.auth.signOut({ scope: 'local' });
    if (result?.error) throw new Error('Could not safely finish sign-in. Please sign out and try again.');
    throw error;
  }
}
