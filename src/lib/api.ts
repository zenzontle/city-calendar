import 'server-only';
import { NextResponse } from 'next/server';
import type { z } from 'zod';

/** JSON reply that intermediaries must not cache. */
export const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export const fail = (message: string, status = 400) => json({ error: message }, status);

/** Parses a JSON body; returns a 400 response instead of throwing on bad input. */
export async function readBody<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<{ data: z.infer<T> } | { response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { response: fail('Body must be JSON.') };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { response: fail(`Invalid ${issue?.path.join('.') || 'body'}: ${issue?.message}`) };
  }
  return { data: parsed.data };
}

/** Runs a handler, turning unexpected errors into a generic 500 and logging the details. */
export async function handle(run: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await run();
  } catch (error) {
    console.error(error);
    return fail('Something went wrong. Check the server logs.', 500);
  }
}
