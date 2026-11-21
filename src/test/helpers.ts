import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import type { Preferences } from '@/lib/events/model';
import { defaultPreferences } from '@/lib/events/model';
import { FileStore } from '@/lib/store/file-store';

/** Fixed clock for tests: Friday 2026-11-20, noon in Austin. */
export const NOW = new Date('2026-11-20T18:00:00Z');

export const AUSTIN = { lat: 30.2672, lon: -97.7431, label: 'Austin, Texas' };

export const austinPrefs = (overrides: Partial<Preferences> = {}): Preferences => ({
  ...defaultPreferences(),
  home: AUSTIN,
  timezone: 'America/Chicago',
  radiusKm: 40,
  daysAhead: 30,
  ...overrides,
});

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

export async function tempStore(): Promise<FileStore> {
  const dir = await mkdtemp(join(tmpdir(), 'city-calendar-'));
  dirs.push(dir);
  return new FileStore(join(dir, 'store.json'));
}
