import { describe, expect, it } from "vitest";

import { createResultCache } from "@/lib/football/cache";

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("createResultCache", () => {
  it("serves a stored result until its ttl ends", async () => {
    const c = clock();
    const cache = createResultCache<string>({ now: c.now });
    let loads = 0;
    const load = async () => ({ result: `v${++loads}`, ttlMs: 60_000 });

    const first = await cache.get("k", load);
    c.advance(59_999);
    const second = await cache.get("k", load);
    c.advance(1);
    const third = await cache.get("k", load);

    expect([first.result, second.result, third.result]).toEqual(["v1", "v1", "v2"]);
    expect(first).toMatchObject({ storedAt: 1_000_000, expiresAt: 1_060_000 });
  });

  it("shares one in-flight load between concurrent callers", async () => {
    const cache = createResultCache<number>({ now: clock().now });
    let loads = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const load = async () => {
      loads += 1;
      await gate;
      return { result: 42, ttlMs: 1_000 };
    };

    const pending = Promise.all([cache.get("k", load), cache.get("k", load), cache.get("k", load)]);
    release();
    const results = await pending;

    expect(loads).toBe(1);
    expect(results.map((r) => r.result)).toEqual([42, 42, 42]);
  });

  it("does not store results with a ttl of zero", async () => {
    const cache = createResultCache<string>({ now: clock().now });
    let loads = 0;
    const load = async () => ({ result: `v${++loads}`, ttlMs: 0 });

    await cache.get("k", load);
    const again = await cache.get("k", load);

    expect(again.result).toBe("v2");
  });

  it("evicts the oldest entry past maxEntries", async () => {
    const cache = createResultCache<string>({ now: clock().now, maxEntries: 2 });
    let loads = 0;
    const load = (key: string) => async () => ({ result: `${key}${++loads}`, ttlMs: 60_000 });

    await cache.get("a", load("a"));
    await cache.get("b", load("b"));
    await cache.get("c", load("c"));
    const a = await cache.get("a", load("a"));

    expect(a.result).toBe("a4");
  });

  it("lets a failed load be retried", async () => {
    const cache = createResultCache<string>({ now: clock().now });
    let calls = 0;
    const load = async () => {
      calls += 1;
      if (calls === 1) throw new Error("boom");
      return { result: "ok", ttlMs: 1_000 };
    };

    await expect(cache.get("k", load)).rejects.toThrow("boom");
    await expect(cache.get("k", load)).resolves.toMatchObject({ result: "ok" });
  });
});
