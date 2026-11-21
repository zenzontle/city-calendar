import { z } from 'zod';
import { fail, handle, json, readBody } from '@/lib/api';
import { venueSourceSchema } from '@/lib/events/model';
import { getStore } from '@/lib/store';

const patch = z.object({
  followed: z.boolean().optional(),
  sources: z.array(venueSourceSchema).max(10).optional(),
});

export function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const parsed = await readBody(request, patch);
    if ('response' in parsed) return parsed.response;
    const { id } = await params;
    const store = getStore();
    const venue = await store.getVenue(id);
    if (!venue) return fail('Venue not found.', 404);
    const next = { ...venue, ...parsed.data };
    await store.saveVenues([next]);
    return json({ venue: next });
  });
}

export function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const store = getStore();
    if (!(await store.getVenue(id))) return fail('Venue not found.', 404);
    await store.deleteVenue(id);
    return json({ id, deleted: true });
  });
}
