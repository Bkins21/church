import { createClient } from '@supabase/supabase-js';

const DEFUNCT_SUPABASE_HOST = 'hnunflpzqxkwkzjhnbpz.supabase.co';

// Resolve and sanitize Supabase credentials from environment variables only
const resolveSupabaseCredentials = () => {
  let envUrl = ((import.meta as any).env?.VITE_SUPABASE_URL || '').trim();
  let envKey = ((import.meta as any).env?.VITE_SUPABASE_ANON_KEY || '').trim();

  // If URL looks like a key and Key looks like a URL, swap them
  if ((envUrl.startsWith('sb_') || envUrl.startsWith('eyJ')) && (envKey.includes('http') || envKey.includes('supabase.co'))) {
    const temp = envUrl;
    envUrl = envKey;
    envKey = temp;
  }

  // Normalize URL protocol if a bare hostname was supplied
  if (envUrl && !envUrl.startsWith('http://') && !envUrl.startsWith('https://')) {
    if (envUrl.includes('supabase.co')) {
      envUrl = `https://${envUrl}`;
    } else {
      envUrl = '';
    }
  }

  // Never connect to defunct/unreachable Supabase host
  if (!envUrl || envUrl.includes(DEFUNCT_SUPABASE_HOST) || !envKey || envKey.includes('http')) {
    return { url: '', key: '' };
  }

  return { url: envUrl, key: envKey };
};

// Clear any stale auth tokens from the defunct Supabase project so auto-refresh cannot fire
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem('sb-hnunflpzqxkwkzjhnbpz-auth-token');
  }
} catch {
  // Ignore storage errors
}

const { url: supabaseUrl, key: supabaseAnonKey } = resolveSupabaseCredentials();

let clientInstance: any = null;
let configured = false;

if (supabaseUrl && supabaseAnonKey) {
  try {
    clientInstance = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
    configured = true;
  } catch (err) {
    console.error('Failed to initialize Supabase client:', err);
    clientInstance = null;
    configured = false;
  }
}

export const isSupabaseConfigured = configured;
export const supabase: any = clientInstance;

// Helper to check if user has admin role in database.
export async function checkIfAdmin(userId: string): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', userId)
      .single();
    
    if (error) {
      const { data: adminData, error: adminErr } = await supabase
        .from('admins')
        .select('*')
        .eq('id', userId)
        .single();
      
      if (!adminErr && adminData) return true;
      return false;
    }
    
    return (data as any)?.role === 'admin';
  } catch (err) {
    console.error('Error checking admin status:', err);
    return false;
  }
}

