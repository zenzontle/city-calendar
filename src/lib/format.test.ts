import { describe, expect, it } from 'vitest';
import { formatPrice, formatWhen } from './format';

describe('format', () => {
  it('formats prices and tolerates bad currency codes', () => {
    expect(formatPrice(0, 0)).toBe('Free');
    expect(formatPrice(20, 45, 'usd')).toBe('$20–$45');
    expect(formatPrice(15, undefined, '$')).toBe('From $15');
    expect(formatPrice()).toBeUndefined();
  });

  it('formats times in the event zone and all-day ranges inclusively', () => {
    expect(
      formatWhen(
        { start: '2026-11-24T02:00:00.000Z', allDay: false, timezone: 'America/Chicago' },
        'America/Chicago',
      ),
    ).toBe('Mon, Nov 23 · 8:00 PM');
    expect(
      formatWhen(
        { start: '2026-12-05T00:00:00.000Z', end: '2026-12-08T00:00:00.000Z', allDay: true },
        'UTC',
      ),
    ).toBe('Sat, Dec 5 – Mon, Dec 7');
  });
});
