# Review guide

Guidance for AI and human reviewers of pull requests in this repository. It decides what is worth flagging; it does not change the output format of any review tool.

City Calendar is a single-user app: one password (`APP_PASSWORD`, checked in `src/proxy.ts`) guards every page and API route except the calendar feed and the cron route, which check their own secrets.

## What counts as a finding

Flag a change only when it can cause one of these:

- **Broken access control.** A route that skips the proxy's password check without its own secret, a calendar or cron secret compared without `safeEqual`/`cronAuthorized`, a weak or missing-token path that serves data, or the proxy matcher no longer covering a route.
- **Leaked secrets.** API keys, the Supabase secret key, `CALENDAR_TOKEN` or `CRON_SECRET` reaching client components, `NEXT_PUBLIC_` names, logs, error messages or responses. Source adapters put keys in request URLs, so their errors must never include the URL.
- **Server-side request forgery.** Fetching a user-supplied URL (venue websites, iCal feeds) without `publicOnly: true`, or following redirects without re-checking the host.
- **Unsafe content from sources.** Feed data rendered as HTML, or links that are not filtered through `safeUrl` (http/https only).
- **Quota overruns.** Changes that can make SerpApi exceed `SERPAPI_MONTHLY_CAP`, run more often than `SERPAPI_MIN_INTERVAL_MS`, or record usage incorrectly; unbounded paging against Ticketmaster, SeatGeek or Eventbrite; more than one Nominatim request per second.
- **Wrong times.** Event times converted with the server's local zone instead of the event's or home zone, all-day events shifting a day, or DST mistakes. All stored instants are UTC ISO strings; all-day events are midnight UTC of the local date.
- **Data loss.** Dedup that drops a source link, merges events that are not the same, changes a stored event's id (stars, feedback and calendar UIDs depend on it), or pruning that deletes starred events.
- **Unsafe migrations.** Migrations that drop or rewrite data without a backfill, tables without row level security, or edits to a migration that has already shipped (changes belong in a new file).
- **Regressions** in behavior described in `README.md`, including accessibility (keyboard access, labels, focus) and the mobile list/map toggle.
- **Missing tests** for a behavior change in `src/lib` or `src/app/api`. Source adapters need a fixture-based test.

For bug fixes, check that the change addresses the root cause, and that other instances of the same bug class are fixed too.

## What not to flag

- Formatting and lint issues. Prettier and ESLint run in CI.
- Type errors, failing tests and build failures. CI runs `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm e2e`.
- Naming, style or refactoring preferences that don't affect behavior.
- Problems that already existed before the PR, unless the PR makes them worse.
- Issues already raised in an earlier review round of the same PR.

## Ignored paths

- `pnpm-lock.yaml`, `next-env.d.ts`
- `.next/`, `coverage/`, `.data/`, `.codegraph/`
- `src/lib/sources/fixtures/` (recorded responses; review the tests that use them instead)

## Paths that need extra care

These changes always need a human reviewer, even if AI review passes. `.github/CODEOWNERS` enforces this.

- `.github/` (CI and merge gates) and `REVIEW.md`
- `.claude/commands/pr-review.md` (the CI review command the merge gate depends on)
- `src/proxy.ts`, `src/lib/utils/` and `src/app/api/` (access control and secrets)
- `supabase/` (schema and RLS), `vercel.json` (cron), and dependency files
