import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxy } from './proxy';

const request = (method: string, headers: Record<string, string> = {}, path = '/api/venues') =>
  new NextRequest(`https://cal.example.com${path}`, {
    method,
    headers: { host: 'cal.example.com', ...headers },
  });
const basic = (password: string) => `Basic ${btoa(`me:${password}`)}`;

afterEach(() => vi.unstubAllEnvs());

describe('proxy', () => {
  it('asks for the password when one is set', () => {
    vi.stubEnv('APP_PASSWORD', 'hunter2-long-password');
    expect(proxy(request('GET', {}, '/')).status).toBe(401);
    expect(proxy(request('GET', { authorization: basic('wrong') }, '/')).status).toBe(401);
    expect(
      proxy(request('GET', { authorization: basic('hunter2-long-password') }, '/')).headers.get(
        'x-middleware-next',
      ),
    ).toBe('1');
  });

  it('lets the feed and cron routes check their own secrets', () => {
    vi.stubEnv('APP_PASSWORD', 'hunter2-long-password');
    expect(
      proxy(request('GET', {}, '/api/calendar/token.ics')).headers.get('x-middleware-next'),
    ).toBe('1');
    expect(proxy(request('GET', {}, '/api/cron/ingest')).headers.get('x-middleware-next')).toBe(
      '1',
    );
  });

  it('refuses cross-site changes even with valid credentials', () => {
    vi.stubEnv('APP_PASSWORD', 'hunter2-long-password');
    const auth = { authorization: basic('hunter2-long-password') };
    expect(proxy(request('POST', { ...auth, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect(proxy(request('POST', { ...auth, origin: 'https://evil.example' })).status).toBe(403);
    expect(
      proxy(request('POST', { ...auth, 'sec-fetch-site': 'same-origin' })).headers.get(
        'x-middleware-next',
      ),
    ).toBe('1');
    expect(
      proxy(request('POST', { ...auth, origin: 'https://cal.example.com' })).headers.get(
        'x-middleware-next',
      ),
    ).toBe('1');
  });

  it('fails closed on Vercel without a password', () => {
    vi.stubEnv('APP_PASSWORD', '');
    vi.stubEnv('VERCEL', '1');
    expect(proxy(request('GET', {}, '/')).status).toBe(503);
  });
});
