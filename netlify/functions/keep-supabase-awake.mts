import type { Config } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';

export default async () => {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return new Response('Missing Supabase configuration', { status: 500 });

  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc('health_check');
  if (error || data !== true) {
    console.error('Database health check failed', error?.code);
    return new Response('Database unavailable', { status: 502 });
  }
  return new Response('OK');
};

export const config: Config = { schedule: '0 6 * * 1,4' };
