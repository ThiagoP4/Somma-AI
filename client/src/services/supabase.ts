import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl =
    import.meta.env.VITE_SUPABASE_URL || 'https://jtkiygoalkrxyqwxwiid.supabase.co';
const supabaseKey =
    import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_-ySODaoNlEVJoy-Fnzh8pQ_u6IDSezm';

export const supabase: SupabaseClient = createClient(supabaseUrl, supabaseKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
    },
});
