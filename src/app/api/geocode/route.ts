import { fail, handle, json } from '@/lib/api';
import { sourcesFromEnv } from '@/lib/sources/registry';

export function GET(request: Request) {
  return handle(async () => {
    const q = new URL(request.url).searchParams.get('q')?.trim();
    if (!q || q.length > 200) return fail('Enter a place to search for.');
    try {
      return json({ places: await sourcesFromEnv().geocode(q) });
    } catch (error) {
      return fail((error as Error).message, 502);
    }
  });
}
