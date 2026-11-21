import { fail, handle, json } from '@/lib/api';
import { runIngest } from '@/lib/run-ingest';

export const maxDuration = 60;

/** "Refresh now" from the app. The proxy has already checked the app password. */
export function POST() {
  return handle(async () => {
    try {
      return json(await runIngest());
    } catch (error) {
      if (/home location/.test((error as Error).message))
        return fail((error as Error).message, 409);
      throw error;
    }
  });
}
