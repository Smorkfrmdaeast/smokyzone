import { createClient } from '@supabase/supabase-js';
import { auth } from '../firebase';

const supabaseUrl = (import.meta as any).env?.VITE_SUPABASE_URL as string | undefined;
const supabasePublishableKey = (import.meta as any).env?.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!supabaseUrl || !supabasePublishableKey) {
  console.warn('[SmokyZone Supabase] Project URL or publishable key is not configured.');
}

/**
 * Supabase trusts the existing Firebase project as a third-party JWT issuer.
 * Every Supabase request receives the current Firebase ID token. Firebase
 * remains the sign-in/session authority; do not call supabase.auth sign-in/out.
 */
export const supabase = supabaseUrl && supabasePublishableKey
  ? createClient(supabaseUrl, supabasePublishableKey, {
      accessToken: async () => {
        const user = auth.currentUser;
        return user ? user.getIdToken() : null;
      },
    })
  : null;

export const isSupabaseConfigured = Boolean(supabase);
