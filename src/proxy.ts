import { NextResponse, type NextRequest } from 'next/server';
import { safeEqual } from '@/lib/utils/secrets';

// The calendar feed (secret token in its URL) and cron routes (bearer secret) check their own
// credentials, because Google Calendar and Vercel Cron cannot answer a password prompt.
const SELF_AUTHENTICATED = /^\/api\/(calendar|cron)\//;

function sameOrigin(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none';
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

function unauthorized() {
  return new NextResponse('Sign in to City Calendar.', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="City Calendar", charset="UTF-8"',
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * Single-user lock: HTTP Basic auth with APP_PASSWORD (any user name). Without a password the
 * app is open, which is only allowed off Vercel (local use and CI).
 */
export function proxy(request: NextRequest) {
  if (SELF_AUTHENTICATED.test(request.nextUrl.pathname)) return NextResponse.next();
  // Browsers resend Basic credentials on cross-site form posts, so changes must come from
  // this origin. Non-browser clients send neither header and still need the password.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !sameOrigin(request)) {
    return new NextResponse('Cross-site request refused.', { status: 403 });
  }
  const password = process.env.APP_PASSWORD;
  if (!password) {
    if (process.env.VERCEL) {
      return new NextResponse('Set APP_PASSWORD to use City Calendar on Vercel.', { status: 503 });
    }
    return NextResponse.next();
  }
  const header = request.headers.get('authorization') ?? '';
  const match = /^Basic\s+(.+)$/i.exec(header);
  if (!match) return unauthorized();
  let decoded: string;
  try {
    decoded = new TextDecoder().decode(Uint8Array.from(atob(match[1]), (c) => c.charCodeAt(0)));
  } catch {
    return unauthorized();
  }
  const supplied = decoded.slice(decoded.indexOf(':') + 1);
  return safeEqual(supplied, password) ? NextResponse.next() : unauthorized();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest).*)'],
};
