import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
    deactivateLocalSqliteSession,
    isLocalSqliteModeActive,
    setActiveAuthUserResolver,
    sqliteDataAdapter
} from './sqliteDataAdapter';

const supabaseUrl =
    import.meta.env.VITE_SUPABASE_URL || 'https://jtkiygoalkrxyqwxwiid.supabase.co';
const supabaseKey =
    import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_-ySODaoNlEVJoy-Fnzh8pQ_u6IDSezm';

export const cloudSupabase: SupabaseClient = createClient(supabaseUrl, supabaseKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
    },
});

setActiveAuthUserResolver(async () => {
    const { data } = await cloudSupabase.auth.getSession();
    return data.session?.user ?? null;
});

const wrappedAuth = new Proxy(cloudSupabase.auth, {
    get(target, prop, receiver) {
        if (prop === 'signOut') {
            return async (...args: Parameters<typeof target.signOut>) => {
                deactivateLocalSqliteSession();
                return target.signOut(...args);
            };
        }
        const value = Reflect.get(target, prop, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
    },
});

export const supabase: SupabaseClient = new Proxy(cloudSupabase, {
    get(target, prop, receiver) {
        if (prop === 'auth') {
            return wrappedAuth;
        }
        const activeClient: any = isLocalSqliteModeActive() ? sqliteDataAdapter : target;
        const value = Reflect.get(activeClient, prop, activeClient === target ? receiver : activeClient);
        return typeof value === 'function' ? value.bind(activeClient) : value;
    },
});
