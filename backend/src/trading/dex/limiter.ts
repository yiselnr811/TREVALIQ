/** Token bucket: `ratePerSec` solicitudes/seg con ráfaga `burst`. */
export class RateLimiter {
  private tokens: number; private last: number;
  private ratePerSec: number; private burst: number;
  private now: () => number; private sleep: (ms: number) => Promise<void>;
  constructor(ratePerSec: number, burst: number = ratePerSec, now: () => number = () => Date.now(),
              sleep: (ms: number) => Promise<void> = ms => new Promise<void>(r => setTimeout(r, ms))) {
    this.ratePerSec = ratePerSec; this.burst = burst; this.now = now; this.sleep = sleep;
    this.tokens = burst; this.last = now();
  }
  async take(): Promise<void> {
    for (;;) {
      const t = this.now();
      this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.ratePerSec);
      this.last = t;
      if (this.tokens >= 1) { this.tokens -= 1; return; }
      await this.sleep(Math.ceil(((1 - this.tokens) / this.ratePerSec) * 1000));
    }
  }
}
