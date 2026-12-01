/**
 * In-process single-leader election for the loopback relay.
 * Cross-process exclusion comes from the port bind itself: a second
 * `serve` gets EADDRINUSE and exits instead of becoming a second leader.
 */
export class LeaderElection {
  private static holder: { id: string; ts: number } | null = null;

  static acquire(id: string, staleAfterMs = 10000): boolean {
    const now = Date.now();
    const current = LeaderElection.holder;
    if (current !== null && current.id !== id && now - current.ts < staleAfterMs) return false;
    LeaderElection.holder = { id, ts: now };
    return true;
  }

  static heartbeat(id: string): void {
    if (LeaderElection.holder?.id === id) LeaderElection.holder.ts = Date.now();
  }

  static release(id: string): void {
    if (LeaderElection.holder?.id === id) LeaderElection.holder = null;
  }

  static current(): string | null {
    return LeaderElection.holder?.id ?? null;
  }

  static resetForTests(): void {
    LeaderElection.holder = null;
  }
}
