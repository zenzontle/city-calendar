import { fail, handle, json } from '@/lib/api';
import { runIngest } from '@/lib/run-ingest';
import { cronAuthorized } from '@/lib/utils/secrets';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** Daily refresh from Vercel Cron, which sends `Authorization: Bearer $CRON_SECRET`. */
export function GET(request: Request) {
  return handle(async () => {
    if (!cronAuthorized(request.headers.get('authorization'), process.env.CRON_SECRET)) {
      return fail('Unauthorized.', 401);
    }
    try {
      const summary = await runIngest();
      return json({ ok: true, ...summary });
    } catch (error) {
      if (/home location/.test((error as Error).message))
        return json({ ok: false, skipped: 'no home location' });
      throw error;
    }
  });
}
