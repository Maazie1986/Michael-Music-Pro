/**
 * Server-side utilities for quota/rate-limit detection, bounded LRU track PCM caching,
 * and upstream cooldown tracking so playback continues seamlessly without wasting quota.
 */

export interface CachePrompt {
  text?: string;
  weight?: number;
}

export interface CacheConfigLike {
  temperature?: number;
  topK?: number;
  guidance?: number;
  bpm?: number;
  density?: number;
  brightness?: number;
  seed?: number;
  musicGenerationMode?: string;
}

export interface CachedTrackEntry {
  key: string;
  chunks: Buffer[];
  totalBytes: number;
  createdAt: number;
  lastAccessedAt: number;
  hits: number;
}

export interface TrackCacheOptions {
  maxEntries?: number;
  maxTotalBytes?: number;
  maxBytesPerTrack?: number;
  ttlMs?: number;
}

export type FallbackReason = 'quota' | 'rate_limit' | 'unavailable';

export function isRateLimitError(message: string): boolean {
  const lower = (message || '').toLowerCase();
  return (
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('too many requests') ||
    /\b429\b/.test(lower)
  );
}

export function isQuotaOrRateLimitError(message: string): boolean {
  const lower = (message || '').toLowerCase();
  return (
    isRateLimitError(lower) ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('exhausted') ||
    lower.includes('limit exceeded') ||
    lower.includes('exceeded your current') ||
    lower.includes('billing')
  );
}

export function classifyFallbackReason(message: string): FallbackReason {
  if (isRateLimitError(message)) return 'rate_limit';
  if (isQuotaOrRateLimitError(message)) return 'quota';
  return 'unavailable';
}

export function buildCacheKey(
  prompts: readonly CachePrompt[],
  config: CacheConfigLike = {}
): string {
  const normalizedPrompts = prompts
    .filter((p) => p && typeof p.text === 'string' && Number.isFinite(p.weight) && p.weight > 0)
    .map((p) => ({
      text: p.text.trim().toLowerCase().slice(0, 120),
      weight: Math.round(p.weight * 100) / 100,
    }))
    .sort((a, b) => a.text.localeCompare(b.text) || a.weight - b.weight);

  const normalizedConfig = {
    mode: typeof config.musicGenerationMode === 'string' ? config.musicGenerationMode : 'QUALITY',
    bpm: typeof config.bpm === 'number' && Number.isFinite(config.bpm) ? Math.round(config.bpm) : null,
    density:
      typeof config.density === 'number' && Number.isFinite(config.density)
        ? Math.round(config.density * 20) / 20
        : null,
    brightness:
      typeof config.brightness === 'number' && Number.isFinite(config.brightness)
        ? Math.round(config.brightness * 20) / 20
        : null,
    seed: typeof config.seed === 'number' && Number.isFinite(config.seed) ? Math.trunc(config.seed) : 0,
  };

  return JSON.stringify({ p: normalizedPrompts, c: normalizedConfig });
}

export class TrackAudioCache {
  private readonly entries = new Map<string, CachedTrackEntry>();
  private readonly maxEntries: number;
  private readonly maxTotalBytes: number;
  private readonly maxBytesPerTrack: number;
  private readonly ttlMs: number;
  private totalBytes = 0;

  constructor(options: TrackCacheOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? 24);
    this.maxTotalBytes = Math.max(64 * 1024, options.maxTotalBytes ?? 48 * 1024 * 1024);
    this.maxBytesPerTrack = Math.max(16 * 1024, options.maxBytesPerTrack ?? 4 * 1024 * 1024);
    this.ttlMs = Math.max(1000, options.ttlMs ?? 30 * 60 * 1000);
  }

  get size(): number {
    return this.entries.size;
  }

  getTotalBytes(): number {
    return this.totalBytes;
  }

  get(key: string, now = Date.now()): CachedTrackEntry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (now - entry.createdAt > this.ttlMs) {
      this.delete(key);
      return null;
    }
    entry.lastAccessedAt = now;
    entry.hits += 1;
    // Refresh insertion order for O(1) LRU eviction
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  set(key: string, chunks: readonly Buffer[], now = Date.now()): boolean {
    if (!key || chunks.length === 0) return false;

    const kept: Buffer[] = [];
    let bytes = 0;
    for (const chunk of chunks) {
      if (!chunk || chunk.byteLength === 0) continue;
      if (bytes + chunk.byteLength > this.maxBytesPerTrack) break;
      kept.push(Buffer.from(chunk));
      bytes += chunk.byteLength;
    }
    if (kept.length === 0 || bytes === 0) return false;

    this.delete(key);
    this.pruneExpired(now);

    while (
      (this.entries.size >= this.maxEntries || this.totalBytes + bytes > this.maxTotalBytes) &&
      this.entries.size > 0
    ) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.delete(oldestKey);
    }

    this.entries.set(key, {
      key,
      chunks: kept,
      totalBytes: bytes,
      createdAt: now,
      lastAccessedAt: now,
      hits: 0,
    });
    this.totalBytes += bytes;
    return true;
  }

  delete(key: string): boolean {
    const existing = this.entries.get(key);
    if (!existing) return false;
    this.totalBytes = Math.max(0, this.totalBytes - existing.totalBytes);
    this.entries.delete(key);
    return true;
  }

  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (now - entry.createdAt > this.ttlMs) {
        this.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  getStats(): { entries: number; totalBytes: number } {
    return { entries: this.entries.size, totalBytes: this.totalBytes };
  }
}

export class FallbackCooldownTracker {
  private blockedUntil = 0;
  private lastReason: FallbackReason | null = null;
  private lastMessage = '';

  constructor(private readonly defaultCooldownMs = 60_000) {}

  markFailure(reason: FallbackReason, message: string, cooldownMs?: number, now = Date.now()): void {
    const duration = Math.max(1000, cooldownMs ?? (reason === 'rate_limit' ? 30_000 : this.defaultCooldownMs));
    this.blockedUntil = Math.max(this.blockedUntil, now + duration);
    this.lastReason = reason;
    this.lastMessage = message;
  }

  clear(): void {
    this.blockedUntil = 0;
    this.lastReason = null;
    this.lastMessage = '';
  }

  getStatus(now = Date.now()): {
    active: boolean;
    retryAfterMs: number;
    reason: FallbackReason;
    message: string;
  } {
    const remaining = Math.max(0, this.blockedUntil - now);
    return {
      active: remaining > 0,
      retryAfterMs: remaining,
      reason: this.lastReason ?? 'unavailable',
      message: this.lastMessage,
    };
  }
}
