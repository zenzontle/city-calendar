import { z } from 'zod';
import { fail, handle, json, readBody } from '@/lib/api';
import { applyFeedback } from '@/lib/relevance';
import { getStore } from '@/lib/store';

const body = z.object({ value: z.union([z.literal(-1), z.literal(0), z.literal(1)]) });

/** 👍 (1), 👎 (-1) or clear (0). Learned weights move by the change from the previous value. */
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const parsed = await readBody(request, body);
    if ('response' in parsed) return parsed.response;
    const { id } = await params;
    const store = getStore();
    const event = await store.getEvent(id);
    if (!event) return fail('Event not found.', 404);
    const previous = (await store.listFeedback()).get(id) ?? 0;
    const delta = parsed.data.value - previous;
    if (delta !== 0) {
      const prefs = await store.getPreferences();
      await store.setFeedback(id, parsed.data.value);
      await store.savePreferences({
        ...prefs,
        learned: applyFeedback(prefs.learned, event, delta),
      });
    }
    return json({ id, value: parsed.data.value });
  });
}
