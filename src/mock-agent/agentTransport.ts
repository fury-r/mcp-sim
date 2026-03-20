/**
 * AgentTransport – a McpTransport decorator for testing adverse conditions.
 *
 * Wraps any existing McpTransport and adds three orthogonal capabilities:
 *
 *  1. Error injection  – force specific tool calls to fail with a configured
 *                        error message, optionally only on specific call numbers.
 *  2. Latency simulation – add a fixed delay plus optional random jitter before
 *                          forwarding each call to the inner transport.
 *  3. Call counting    – track how many times each tool has been called; useful
 *                        for assertions in test code.
 *
 * This lets you test how an agent (or scenario runner) reacts to:
 *   - Transient failures        (onCallNumbers: [1])
 *   - Permanent failures        (no onCallNumbers restriction)
 *   - Slow tool responses       (fixedMs / jitterMs)
 *   - Intermittent failures     (onCallNumbers: [1, 3, 5])
 *   - Total server outage       (tool: '*', message: 'server down')
 *
 * @example
 * ```ts
 * const agentTransport = new AgentTransport(realTransport, {
 *   errors: [
 *     // fail the first call to 'fragile_tool', succeed on retries
 *     { tool: 'fragile_tool', message: 'upstream timeout', onCallNumbers: [1] }
 *   ],
 *   latencies: [
 *     // add 50 ms ± 10 ms to every 'slow_query' call
 *     { tool: 'slow_query', fixedMs: 50, jitterMs: 10 }
 *   ]
 * });
 *
 * const result = await agent.run(agentTransport);
 * expect(agentTransport.getCallCount('fragile_tool')).toBe(2); // 1 fail + 1 success
 * ```
 */

import type { McpTransport, McpToolCallResult } from '../transport/index';
import type { ErrorInjection, LatencyConfig } from './schema';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Options for constructing an AgentTransport */
export interface AgentTransportOptions {
  /** Error injections applied before forwarding to the inner transport */
  errors?: ErrorInjection[];
  /** Latency configurations applied to matching tools */
  latencies?: LatencyConfig[];
}

/**
 * A McpTransport decorator that injects errors and latency for test purposes.
 *
 * Error injection precedence:
 *   Tool-specific injections (tool !== '*') are checked before the wildcard
 *   '*' injection.  Within a set of matching candidates the first one found
 *   in declaration order is applied.
 *
 * Latency precedence:
 *   The most-specific match (exact tool name) is preferred over '*'.
 */
export class AgentTransport implements McpTransport {
  /** Per-tool call counters; incremented before latency/error are applied */
  private readonly callCounts = new Map<string, number>();

  constructor(
    private readonly inner: McpTransport,
    private readonly opts: AgentTransportOptions = {}
  ) {}

  // ── McpTransport implementation ────────────────────────────────────────────

  async callTool(
    name: string,
    args: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<McpToolCallResult> {
    // Increment call counter before any side-effects
    const callCount = (this.callCounts.get(name) ?? 0) + 1;
    this.callCounts.set(name, callCount);

    // Apply latency (specific tool first, then wildcard)
    const latency = this._findLatency(name);
    if (latency) {
      const jitter = latency.jitterMs
        ? Math.floor(Math.random() * latency.jitterMs)
        : 0;
      await sleep(latency.fixedMs + jitter);
    }

    // Apply error injection
    const injection = this._findInjection(name, callCount);
    if (injection) {
      if (injection.delayMs) await sleep(injection.delayMs);
      throw new Error(injection.message);
    }

    return this.inner.callTool(name, args, timeoutMs);
  }

  async close(): Promise<void> {
    await this.inner.close();
  }

  // ── Inspection helpers ─────────────────────────────────────────────────────

  /**
   * Return the number of times a specific tool has been called so far.
   * Returns 0 if the tool has never been called.
   */
  getCallCount(tool: string): number {
    return this.callCounts.get(tool) ?? 0;
  }

  /**
   * Return a snapshot of all tool call counts keyed by tool name.
   */
  getAllCallCounts(): Record<string, number> {
    return Object.fromEntries(this.callCounts.entries());
  }

  /**
   * Reset all call counters (useful between test cases that share an instance).
   */
  resetCallCounts(): void {
    this.callCounts.clear();
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private _findLatency(tool: string): LatencyConfig | undefined {
    const latencies = this.opts.latencies ?? [];
    return (
      latencies.find((l) => l.tool === tool) ??
      latencies.find((l) => l.tool === '*')
    );
  }

  private _findInjection(
    tool: string,
    callNumber: number
  ): ErrorInjection | undefined {
    const errors = this.opts.errors ?? [];

    // Tool-specific candidates first, then wildcard
    const candidates = [
      ...errors.filter((e) => e.tool === tool),
      ...errors.filter((e) => e.tool === '*'),
    ];

    for (const inj of candidates) {
      if (inj.onCallNumbers === undefined) return inj; // applies to all calls
      if (inj.onCallNumbers.includes(callNumber)) return inj;
    }

    return undefined;
  }
}
