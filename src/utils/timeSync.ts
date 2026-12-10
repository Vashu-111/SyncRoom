/**
 * NTP-style client-to-server clock offset estimator.
 * Keeps the lowest-RTT samples in a sliding window to minimize asymmetric network jitter.
 */
export interface ClockSample {
  offsetMs: number;
  rttMs: number;
}

export class ClockSyncEstimator {
  private samples: ClockSample[] = [];
  private readonly maxSamples = 8;

  recordSample(clientSentAt: number, serverTime: number, clientReceivedAt: number): number {
    const rttMs = Math.max(0, clientReceivedAt - clientSentAt);
    const estimatedClientMidpoint = clientSentAt + rttMs / 2;
    const offsetMs = serverTime - estimatedClientMidpoint;

    this.samples.push({ offsetMs, rttMs });
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }

    return this.getOffsetMs();
  }

  getOffsetMs(): number {
    if (this.samples.length === 0) return 0;
    // Use the lowest-RTT half of samples so network spikes do not skew playback clocks
    const sorted = [...this.samples].sort((a, b) => a.rttMs - b.rttMs);
    const bestCount = Math.max(1, Math.ceil(sorted.length / 2));
    const best = sorted.slice(0, bestCount);
    const sum = best.reduce((acc, s) => acc + s.offsetMs, 0);
    return sum / best.length;
  }

  getLastRttMs(): number | null {
    if (this.samples.length === 0) return null;
    return Math.round(this.samples[this.samples.length - 1].rttMs);
  }

  reset(): void {
    this.samples = [];
  }
}

/**
 * Computes expected authoritative media position in seconds at the current instant.
 * P_expected = P_broadcast + ((T_now_server - T_broadcast) / 1000) * playbackRate
 */
export function computeExpectedPosition(
  position: number,
  serverTimestamp: number,
  state: string,
  playbackRate: number,
  serverClockOffsetMs: number,
  duration?: number | null,
): number {
  if (state !== 'playing') {
    return Math.max(0, position);
  }
  const nowServerMs = Date.now() + serverClockOffsetMs;
  const elapsedSec = Math.max(0, (nowServerMs - serverTimestamp) / 1000);
  const expected = Math.max(0, position + elapsedSec * (playbackRate || 1));
  if (duration && Number.isFinite(duration) && duration > 0) {
    return Math.min(expected, duration);
  }
  return expected;
}
