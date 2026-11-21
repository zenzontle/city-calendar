import { z } from 'zod';
import { fail, handle, json, readBody } from '@/lib/api';
import { getStore } from '@/lib/store';

const body = z.object({ starred: z.boolean() });

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const parsed = await readBody(request, body);
    if ('response' in parsed) return parsed.response;
    const { id } = await params;
    const store = getStore();
    if (!(await store.getEvent(id))) return fail('Event not found.', 404);
    await store.setStarred(id, parsed.data.starred);
    return json({ id, starred: parsed.data.starred });
  });
}
