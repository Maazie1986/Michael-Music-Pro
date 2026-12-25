import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FallbackCooldownTracker,
  TrackAudioCache,
  buildCacheKey,
  classifyFallbackReason,
  isQuotaOrRateLimitError,
} from './stream-cache.ts';

test('isQuotaOrRateLimitError and classifyFallbackReason detect quota and rate limit errors', () => {
  assert.equal(isQuotaOrRateLimitError('RESOURCE_EXHAUSTED: quota exceeded'), true);
  assert.equal(isQuotaOrRateLimitError('HTTP 429 Too Many Requests'), true);
  assert.equal(isQuotaOrRateLimitError('rate_limit reached'), true);
  assert.equal(isQuotaOrRateLimitError('socket hang up'), false);

  assert.equal(classifyFallbackReason('HTTP 429 rate limit exceeded'), 'rate_limit');
  assert.equal(classifyFallbackReason('Quota exceeded for metric'), 'quota');
  assert.equal(classifyFallbackReason('ECONNREFUSED'), 'unavailable');
});

test('buildCacheKey normalizes prompt order, casing, weights, and config', () => {
  const keyA = buildCacheKey(
    [
      { text: ' Trance ', weight: 1.004 },
      { text: 'Ambient Pads', weight: 0.5 },
    ],
    { musicGenerationMode: 'QUALITY', bpm: 138.2, density: 0.72, brightness: 0.65, seed: 4 }
  );
  const keyB = buildCacheKey(
    [
      { text: 'ambient pads', weight: 0.5 },
      { text: 'trance', weight: 1 },
      { text: 'Ignored Zero', weight: 0 },
    ],
    { musicGenerationMode: 'QUALITY', bpm: 138, density: 0.7, brightness: 0.65, seed: 4 }
  );
  assert.equal(keyA, keyB);
});

test('TrackAudioCache enforces LRU eviction, byte limits, and TTL expiration', () => {
  const cache = new TrackAudioCache({
    maxEntries: 2,
    maxTotalBytes: 128 * 1024,
    maxBytesPerTrack: 64 * 1024,
    ttlMs: 5000,
  });

  const c1 = Buffer.alloc(32 * 1024, 1);
  const c2 = Buffer.alloc(32 * 1024, 2);
  const c3 = Buffer.alloc(32 * 1024, 3);

  assert.equal(cache.set('k1', [c1], 1000), true);
  assert.equal(cache.set('k2', [c2], 1100), true);
  assert.equal(cache.size, 2);

  // Touch k1 so k2 becomes least-recently-used
  assert.ok(cache.get('k1', 1200));
  assert.equal(cache.set('k3', [c3], 1300), true);
  assert.equal(cache.get('k2', 1400), null);
  assert.ok(cache.get('k1', 1400));
  assert.ok(cache.get('k3', 1400));

  // Verify TTL expiration
  assert.equal(cache.get('k1', 7000), null);
});

test('FallbackCooldownTracker tracks active cooldown window and clears cleanly', () => {
  const tracker = new FallbackCooldownTracker(10_000);
  assert.equal(tracker.getStatus(1000).active, false);

  tracker.markFailure('rate_limit', '429 Too Many Requests', 30_000, 1000);
  const during = tracker.getStatus(5000);
  assert.equal(during.active, true);
  assert.equal(during.reason, 'rate_limit');
  assert.equal(during.retryAfterMs, 26_000);

  assert.equal(tracker.getStatus(35_000).active, false);

  tracker.markFailure('quota', 'RESOURCE_EXHAUSTED', 60_000, 40_000);
  assert.equal(tracker.getStatus(41_000).active, true);
  tracker.clear();
  assert.equal(tracker.getStatus(41_000).active, false);
});
