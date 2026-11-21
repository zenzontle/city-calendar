import 'server-only';
import { join } from 'node:path';
import { FileStore } from './file-store';
import { SupabaseStore } from './supabase-store';
import type { Store } from './types';

const globalStore = globalThis as { __cityCalendarStore?: Store };

/**
 * Supabase when SUPABASE_URL and SUPABASE_SECRET_KEY are set; otherwise a JSON file in
 * DATA_DIR (default `.data/`), which only works where the disk is writable.
 */
export function getStore(): Store {
  if (globalStore.__cityCalendarStore) return globalStore.__cityCalendarStore;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  let store: Store;
  if (url && key) {
    store = new SupabaseStore(url, key);
  } else if (process.env.VERCEL) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY: Vercel has no writable disk.');
  } else {
    const dir = process.env.DATA_DIR || join(process.cwd(), '.data');
    store = new FileStore(join(dir, 'store.json'));
  }
  globalStore.__cityCalendarStore = store;
  return store;
}

export type { Store } from './types';
