import { expect, test } from '@playwright/test';
import { CALENDAR_TOKEN } from './support/constants';

test('set home, refresh, browse, save, and get the calendar feed', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome to City Calendar' })).toBeVisible();
  await page.getByRole('link', { name: 'Open Settings' }).click();

  await page.getByPlaceholder('City or address, e.g. Austin, TX').fill('Austin');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await page.getByRole('button', { name: 'Use this', exact: true }).click();
  await page.getByRole('button', { name: 'Music', exact: true }).click();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  await expect(page.getByTestId('home-label')).toContainText('Austin, Travis County');

  await page.getByRole('link', { name: 'Discover' }).click();
  await page.getByRole('button', { name: 'Refresh now' }).click();
  await expect(page.getByRole('status').filter({ hasText: /new, \d+ updated/ })).toBeVisible();

  const list = page.getByRole('list', { name: 'Events' });
  // The same show from Ticketmaster, SeatGeek and Google Events appears once.
  await expect(list.getByRole('heading', { name: /Khruangbin/ })).toHaveCount(1);
  await expect(list.getByText('Ticketmaster, SeatGeek, Google Events')).toBeVisible();
  // Music is a favorite category, so the concert ranks first.
  await expect(list.getByRole('heading').first()).toContainText('Khruangbin');
  await expect(page.locator('.leaflet-container')).toBeVisible();
  await expect(page.locator('.leaflet-marker-icon').first()).toBeVisible();

  // Filtering by category.
  await page
    .getByRole('group', { name: 'Categories' })
    .getByRole('button', { name: 'Sports' })
    .click();
  await expect(list.getByRole('heading')).toHaveText(['Austin FC vs. LA Galaxy']);
  await page
    .getByRole('group', { name: 'Categories' })
    .getByRole('button', { name: 'Sports' })
    .click();

  // 👎 hides an event.
  const comedy = list.getByRole('listitem').filter({ hasText: 'Gabriel Iglesias' });
  await comedy.getByRole('button', { name: 'Not interested' }).click();
  await expect(list.getByText('Gabriel Iglesias')).toHaveCount(0);

  // Save the concert and find it in the feed.
  const concert = list.getByRole('listitem').filter({ hasText: 'Khruangbin' });
  await concert.getByRole('button', { name: '☆ Save' }).click();
  await expect(concert.getByRole('button', { name: '★ Saved' })).toBeVisible();

  await page.getByRole('link', { name: 'Saved' }).click();
  await expect(page.getByRole('list', { name: 'Saved events' }).getByRole('heading')).toHaveText([
    /Khruangbin/,
  ]);
  await expect(page.getByTestId('feed-url')).toContainText(`/api/calendar/${CALENDAR_TOKEN}.ics`);

  const feed = await request.get(`/api/calendar/${CALENDAR_TOKEN}.ics`);
  expect(feed.status()).toBe(200);
  expect(feed.headers()['content-type']).toContain('text/calendar');
  const body = await feed.text();
  expect(body).toContain('SUMMARY:Khruangbin: A LA SALA Tour');
  expect(body).not.toContain('Austin FC');

  expect((await request.get('/api/calendar/wrong-token-0123456789abcdef.ics')).status()).toBe(404);
});

test('follow a venue by its website', async ({ page }) => {
  await page.goto('/venues');
  await page.getByPlaceholder('https://venue.example/events').fill('https://fixtures.example.com/');
  await page.getByRole('button', { name: 'Check site' }).click();
  await expect(
    page.getByText(
      'Found: Calendar feed (fixtures.example.com), Website events (fixtures.example.com), Eventbrite',
    ),
  ).toBeVisible();
  await expect(page.getByLabel('Venue name')).toHaveValue('The Lantern Room');
  await page
    .getByRole('region', { name: 'Add a venue by website' })
    .getByRole('button', { name: 'Follow', exact: true })
    .click();
  const followed = page.getByRole('region', { name: 'Venues you follow' });
  await expect(followed.getByText('The Lantern Room')).toBeVisible();

  await page.getByRole('link', { name: 'Discover' }).click();
  await page.getByRole('button', { name: 'Refresh now' }).click();
  await expect(page.getByRole('status').filter({ hasText: /new, \d+ updated/ })).toBeVisible();
  const list = page.getByRole('list', { name: 'Events' });
  await expect(list.getByRole('heading', { name: 'Midnight Static' })).toBeVisible();
  await expect(list.getByRole('listitem').filter({ hasText: 'Midnight Static' })).toContainText(
    'Followed venue: The Lantern Room',
  );
});

test('cron route needs its secret', async ({ request }) => {
  expect((await request.get('/api/cron/ingest')).status()).toBe(401);
  const ok = await request.get('/api/cron/ingest', {
    headers: { Authorization: 'Bearer e2e-cron-secret' },
  });
  expect(ok.status()).toBe(200);
  expect((await ok.json()).ok).toBe(true);
});
