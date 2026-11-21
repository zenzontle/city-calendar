# City Calendar

A personal web app that collects concerts, shows and other things to do near a location, ranks them by what you like, shows them on a map, and publishes the ones you save as a calendar feed you can subscribe to in Google Calendar.

## Features

- **Discover**: events within your radius from every configured source, as a list beside a clustered map (a List/Map toggle on phones). Filter by date range, category, price and text; sort by best match or date.
- **Relevance**: favorite categories, artists and keywords raise an event's score; followed venues rank highest and show even outside the radius; blocked terms hide events. 👍/👎 on an event adjusts learned weights for its category and genres, and 👎 also hides it. "Show everything" turns scoring off.
- **Venues**: follow venues found through Ticketmaster or SeatGeek, or paste a venue's website. The app finds its iCal feed, schema.org event listings on the page or a linked events page, and its Eventbrite organizer.
- **Saved + Google Calendar**: starred events (and optionally every event at followed venues) are served at `/api/calendar/<CALENDAR_TOKEN>.ics`. Subscribe once with "Open in Google Calendar"; Google refreshes subscribed calendars every few hours. Saved events stay in the feed after they happen.
- **Dedup**: the same show from several sources becomes one event that keeps every source link. Matching uses venue (same name or within 150 m), start within 2 hours, and title similarity.

## Data sources

| Source                                                                                                    | Used for                                                        | Cost / limits                                                                 |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [Ticketmaster Discovery API](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/) | Area search, venue search, followed venues                      | Free, 5,000 calls/day                                                         |
| [SeatGeek API](https://platform.seatgeek.com/)                                                            | Area search, venue search, followed venues                      | Free client id                                                                |
| [SerpApi Google Events](https://serpapi.com/google-events-api)                                            | Broad local coverage (small venues, Eventbrite, listings sites) | Free plan 250/month; the app caps itself at 200 and runs at most every 6 days |
| Venue iCal feeds                                                                                          | Followed venues                                                 | Free                                                                          |
| schema.org `Event` JSON-LD on venue pages                                                                 | Followed venues                                                 | Free                                                                          |
| [Eventbrite API](https://www.eventbrite.com/platform/api)                                                 | Followed organizers only (Eventbrite has no public search)      | Free private token                                                            |
| [Nominatim](https://nominatim.org/release-docs/latest/api/Search/)                                        | Home location and placing Google Events results                 | Free, 1 request/second                                                        |

Each source is optional; the app uses whichever have keys (see `.env.example`).

## Running locally

```sh
pnpm install
cp .env.example .env.local   # add any API keys you have
pnpm dev
```

Without Supabase variables the app stores everything in `.data/store.json`. To try it with no keys at all, set `EVENT_SOURCES_MODE=fixtures` to answer every source from the recorded responses in `src/lib/sources/fixtures/` (Austin, TX sample data).

## Deploying (Vercel + Supabase)

1. Create a Supabase project and run `supabase/migrations/*.sql` (with the Supabase CLI or the SQL editor). Every table has RLS on with no policies, so only the server's secret key can read or write.
2. Create a Vercel project from this repository and set `APP_PASSWORD`, `CALENDAR_TOKEN`, `CRON_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and the source keys you have.
3. `vercel.json` schedules `/api/cron/ingest` daily. Vercel sends `CRON_SECRET` as a bearer token.
4. Open the app, set your home location in Settings, press **Refresh now**, then subscribe to the feed from **Saved**.

On Vercel the app refuses to run without `APP_PASSWORD`, since it has no other sign-in.

## Development

| Command      | What it does                                                                      |
| ------------ | --------------------------------------------------------------------------------- |
| `pnpm check` | Prettier check, ESLint and typecheck                                              |
| `pnpm test`  | Vitest unit tests (adapters against fixtures, dedup, ranking, ICS, ingest)        |
| `pnpm build` | Production build                                                                  |
| `pnpm e2e`   | Playwright against the production build in fixtures mode (run `pnpm build` first) |

CI runs these through the shared [zenzontle/workflows](https://github.com/zenzontle/workflows) `code-quality.yml`, plus Claude review, Codex approval and auto-merge callers. Shared config (Prettier, `.gitattributes`, `.nvmrc`, `pnpm-workspace.yaml`, `.claude/`) comes from that repository's templates; check for drift with `node ../workflows/scripts/sync.mjs . --check`.

### Layout

- `src/lib/sources/`: one adapter per source, each normalizing to `NormalizedEvent` (`src/lib/events/model.ts`). Responses are validated with zod so upstream format changes fail loudly.
- `src/lib/ingest/`: the ingest run and dedup/merge logic.
- `src/lib/relevance.ts`: scoring, filters and feedback weights.
- `src/lib/store/`: the `Store` interface with Supabase and JSON-file implementations.
- `src/lib/calendar/ics.ts`: the subscribed calendar.
- `src/proxy.ts`: the password check.

## License

MIT
