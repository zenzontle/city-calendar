import { headers } from 'next/headers';
import { CopyButton } from '@/components/copy-button';
import { SavedList } from '@/components/saved-list';
import { getStore } from '@/lib/store';
import { strongSecret } from '@/lib/utils/secrets';

export const dynamic = 'force-dynamic';

async function feedUrl(): Promise<string | null> {
  const token = process.env.CALENDAR_TOKEN;
  if (!strongSecret(token)) return null;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  if (!host) return null;
  const proto =
    h.get('x-forwarded-proto') ?? (/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? 'http' : 'https');
  return `${proto}://${host}/api/calendar/${token}.ics`;
}

export default async function SavedPage() {
  const prefs = await getStore().getPreferences();
  const url = await feedUrl();
  const webcal = url?.replace(/^https?:/, 'webcal:');
  return (
    <>
      <div className="page-head">
        <h1>Saved</h1>
      </div>
      <section className="panel" aria-labelledby="feed-heading">
        <h2 id="feed-heading" style={{ marginTop: 0 }}>
          Google Calendar feed
        </h2>
        {url && webcal ? (
          <>
            <p className="small">
              Subscribe once and saved events appear in Google Calendar
              {prefs.feedIncludesFollowedVenues
                ? ', along with every event at venues you follow'
                : ''}
              . Google refreshes subscribed calendars every few hours. Keep this address private:
              anyone with it can read the feed.
            </p>
            <p className="feed-url" data-testid="feed-url">
              {url}
            </p>
            <div className="row">
              <CopyButton text={url} label="Copy address" />
              <a
                className="button"
                href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open in Google Calendar
              </a>
            </div>
            {/^http:\/\/(localhost|127\.0\.0\.1)/.test(url) && (
              <p className="small muted">
                Google can only subscribe once the app is deployed at a public address.
              </p>
            )}
          </>
        ) : (
          <p className="small">
            Set <code>CALENDAR_TOKEN</code> to a random string of at least 24 characters to turn on
            the feed.
          </p>
        )}
      </section>
      <SavedList prefs={prefs} />
    </>
  );
}
