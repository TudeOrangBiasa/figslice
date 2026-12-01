import { afterEach, describe, expect, it, vi } from "vitest";
import { LeaderElection } from "../src/index.js";

describe("LeaderElection", () => {
  afterEach(() => {
    vi.useRealTimers();
    LeaderElection.resetForTests();
  });

  it("grants the first acquirer and rejects a rival", () => {
    expect(LeaderElection.acquire("a")).toBe(true);
    expect(LeaderElection.acquire("b")).toBe(false);
    expect(LeaderElection.current()).toBe("a");
  });

  it("hands over on release", () => {
    LeaderElection.acquire("a");
    LeaderElection.release("a");
    expect(LeaderElection.acquire("b")).toBe(true);
  });

  it("expires a stale holder", () => {
    vi.useFakeTimers();
    LeaderElection.acquire("a", 20);
    vi.advanceTimersByTime(60);
    expect(LeaderElection.acquire("b", 20)).toBe(true);
  });

  it("lets the same id re-acquire and refresh", () => {
    expect(LeaderElection.acquire("a")).toBe(true);
    LeaderElection.heartbeat("a");
    expect(LeaderElection.acquire("a")).toBe(true);
  });
});
