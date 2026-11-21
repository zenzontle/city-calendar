import { fail, handle, json, readBody } from '@/lib/api';
import { preferencesSchema } from '@/lib/events/model';
import { getStore } from '@/lib/store';
import { isValidTimeZone } from '@/lib/time';

// Learned weights change only through feedback.
const editable = preferencesSchema.omit({ learned: true });

export const dynamic = 'force-dynamic';

export function GET() {
  return handle(async () => json(await getStore().getPreferences()));
}

export function PUT(request: Request) {
  return handle(async () => {
    const parsed = await readBody(request, editable);
    if ('response' in parsed) return parsed.response;
    if (!isValidTimeZone(parsed.data.timezone)) return fail('Unknown time zone.');
    const store = getStore();
    const current = await store.getPreferences();
    const next = { ...parsed.data, learned: current.learned };
    await store.savePreferences(next);
    return json(next);
  });
}
