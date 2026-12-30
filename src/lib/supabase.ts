import { createClient, type Subscription, type User } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const resetPasswordPath = '/reset-password';
export const isPasswordRecoveryPage = window.location.pathname === resetPasswordPath ||
  new URLSearchParams(window.location.search).has('recovery') ||
  new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery';

export const supabase = url && key ? createClient(url, key) : null;

let recoverySubscription: Subscription | undefined;
export const recoveryUser = new Promise<User | null>(resolve => {
  if (!supabase || !isPasswordRecoveryPage) {
    resolve(null);
    return;
  }
  // Subscribe before the recovery page loads so it cannot miss the SDK event.
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') resolve(session?.user ?? null);
    if (event === 'INITIAL_SESSION') setTimeout(() => resolve(null), 0);
  });
  recoverySubscription = data.subscription;
}).finally(() => recoverySubscription?.unsubscribe());
