import { createClient } from '@supabase/supabase-js';

// Resolve and sanitize Supabase credentials from environment variables only
const resolveSupabaseCredentials = () => {
  const env = (import.meta as any).env || {};
  let envUrl = (env.VITE_SUPABASE_URL || '').trim();
  let envKey = (env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();

  // If URL looks like a key and Key looks like a URL, swap them
  if ((envUrl.startsWith('sb_') || envUrl.startsWith('eyJ')) && (envKey.includes('http') || envKey.includes('supabase.co'))) {
    const temp = envUrl;
    envUrl = envKey;
    envKey = temp;
  }

  // Normalize URL protocol if a bare hostname or project ref was supplied
  if (envUrl && !envUrl.startsWith('http://') && !envUrl.startsWith('https://')) {
    if (envUrl.includes('supabase.co')) {
      envUrl = `https://${envUrl}`;
    } else if (/^[a-z0-9-]+$/i.test(envUrl)) {
      envUrl = `https://${envUrl}.supabase.co`;
    } else {
      envUrl = '';
    }
  }

  if (!envUrl || !envKey || envKey.includes('http')) {
    return { url: '', key: '' };
  }

  try {
    const parsed = new URL(envUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { url: '', key: '' };
    }
  } catch {
    return { url: '', key: '' };
  }

  return { url: envUrl, key: envKey };
};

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

