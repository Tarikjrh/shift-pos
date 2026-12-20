import { createClient } from '@supabase/supabase-js';

import { CONFIG } from 'src/global-config';

// ----------------------------------------------------------------------

const { url, key } = CONFIG.supabase;

if (!url || !key) {
  console.warn(
    '[supabase] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set (see .env.example).'
  );
}

export const supabase = createClient(url || 'http://localhost:54321', key || 'missing-anon-key');
