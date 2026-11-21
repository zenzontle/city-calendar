import { z } from 'zod';
import { fail, handle, json, readBody } from '@/lib/api';
import { sourcesFromEnv } from '@/lib/sources/registry';
import { detectVenueSources } from '@/lib/venues/detect';

const body = z.object({ url: z.string().trim().min(1).max(2000) });

/** Looks at a venue's website for a calendar feed, JSON-LD events, or an Eventbrite organizer. */
export function POST(request: Request) {
  return handle(async () => {
    const parsed = await readBody(request, body);
    if ('response' in parsed) return parsed.response;
    try {
      return json(await detectVenueSources(parsed.data.url, sourcesFromEnv().fetchImpl));
    } catch (error) {
      return fail((error as Error).message, 422);
    }
  });
}
