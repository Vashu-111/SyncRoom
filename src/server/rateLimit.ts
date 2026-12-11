interface RateBucket {
  timestamps: number[];
  blockedUntil?: number;
}

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, RateBucket>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly penaltyMs = 0,
  ) {}

  consume(key: string): { allowed: boolean; retryAfterMs: number } {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      this.buckets.set(key, bucket);
    }

    if (bucket.blockedUntil && bucket.blockedUntil > now) {
      return { allowed: false, retryAfterMs: bucket.blockedUntil - now };
    }

    const cutoff = now - this.windowMs;
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

    if (bucket.timestamps.length >= this.maxRequests) {
      if (this.penaltyMs > 0) {
        bucket.blockedUntil = now + this.penaltyMs;
      }
      const oldest = bucket.timestamps[0] ?? now;
      return {
        allowed: false,
        retryAfterMs: Math.max(1000, oldest + this.windowMs - now),
      };
    }

    bucket.timestamps.push(now);

    // Occasional cleanup to prevent unbounded memory growth
    if (this.buckets.size > 5000) {
      for (const [k, b] of this.buckets.entries()) {
        if (
          b.timestamps.length === 0 ||
          b.timestamps[b.timestamps.length - 1] < now - this.windowMs * 2
        ) {
          this.buckets.delete(k);
        }
      }
    }

    return { allowed: true, retryAfterMs: 0 };
  }
}

export const roomCreateLimiter = new SlidingWindowRateLimiter(10, 60_000, 30_000);
export const roomLookupLimiter = new SlidingWindowRateLimiter(25, 60_000, 45_000);
export const chatLimiter = new SlidingWindowRateLimiter(15, 10_000);
export const commentLimiter = new SlidingWindowRateLimiter(10, 30_000);
export const reactionLimiter = new SlidingWindowRateLimiter(10, 5_000);
export const playbackCommandLimiter = new SlidingWindowRateLimiter(25, 5_000);
export const searchLimiter = new SlidingWindowRateLimiter(20, 60_000);
export const pollLimiter = new SlidingWindowRateLimiter(6, 60_000);
