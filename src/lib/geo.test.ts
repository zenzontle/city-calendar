import { describe, expect, it } from 'vitest';
import { distanceKm, geohash } from './geo';

describe('geo', () => {
  it('computes great-circle distance', () => {
    // Austin to Dallas is about 293 km.
    expect(distanceKm({ lat: 30.2672, lon: -97.7431 }, { lat: 32.7767, lon: -96.797 })).toBeCloseTo(
      293,
      -1,
    );
    expect(distanceKm({ lat: 1, lon: 1 }, { lat: 1, lon: 1 })).toBe(0);
  });

  it('encodes standard geohashes', () => {
    expect(geohash({ lat: 57.64911, lon: 10.40744 }, 11)).toBe('u4pruydqqvj');
    expect(geohash({ lat: 30.2672, lon: -97.7431 }, 5)).toBe('9v6kp');
  });
});
