interface RequestQueueClock {
  now: () => number;
  wait: (milliseconds: number) => Promise<void>;
}

interface SiteQueue {
  tail: Promise<void>;
  finishedAt: number | null;
}

// Shared across accounts and adapter instances; one request at a time per origin.
export class AnyRouterRequestQueue {
  private readonly sites = new Map<string, SiteQueue>();

  constructor(private readonly clock: RequestQueueClock = {
    now: () => Date.now(),
    wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
  }) {}

  run<T>(siteUrl: string, request: () => Promise<T>): Promise<T> {
    const origin = new URL(siteUrl).origin;
    let site = this.sites.get(origin);
    if (!site) {
      site = { tail: Promise.resolve(), finishedAt: null };
      this.sites.set(origin, site);
    }
    const queue = site;
    const result = queue.tail.then(async () => {
      while (queue.finishedAt != null) {
        const remaining = queue.finishedAt + 5_000 - this.clock.now();
        if (remaining <= 0) break;
        await this.clock.wait(remaining);
      }
      try {
        return await request();
      } finally {
        queue.finishedAt = this.clock.now();
      }
    });
    queue.tail = result.then(() => {}, () => {});
    return result;
  }
}

export const anyRouterRequestQueue = new AnyRouterRequestQueue();
