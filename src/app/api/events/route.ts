import { fail, handle, json } from '@/lib/api';
import { eventQuerySchema, queryEvents } from '@/lib/queries';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return handle(async () => {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const parsed = eventQuerySchema.safeParse(params);
    if (!parsed.success) return fail(`Invalid ${parsed.error.issues[0]?.path.join('.')}.`);
    return json(await queryEvents(parsed.data));
  });
}
