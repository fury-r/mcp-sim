/**
 * Assertion helpers for AgentRunResult.
 *
 * These functions provide readable, Jest-compatible assertions over the call
 * trace produced by a MockAgent run.  Each function throws a descriptive
 * Error on failure so that test frameworks report a useful message.
 *
 * @example
 * ```ts
 * import { MockAgent } from './mockAgent';
 * import {
 *   assertAgentPassed,
 *   assertToolCalled,
 *   assertToolCalledWith,
 *   assertToolCallCount,
 *   assertCallSequence,
 * } from './assertions';
 *
 * const result = await agent.run(transport);
 *
 * assertAgentPassed(result);
 * assertToolCalled(result, 'list_items');
 * assertToolCalledWith(result, 'get_item', { id: 42 });
 * assertToolCallCount(result, 'get_item', 3);
 * assertCallSequence(result, ['list_items', 'get_item', 'get_item', 'get_item']);
 * ```
 */

import type { AgentCallRecord, AgentRunResult } from './schema';

// ── Internal helpers ──────────────────────────────────────────────────────────

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const keysA = Object.keys(a as object);
    const keysB = Object.keys(b as object);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) =>
      deepEqual(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k]
      )
    );
  }
  return false;
}

/**
 * Partial match: `actual` must contain every key/value in `expected`.
 * Arrays: every element of expected must appear somewhere in actual.
 */
function partialMatch(actual: unknown, expected: unknown): boolean {
  if (deepEqual(actual, expected)) return true;
  if (
    typeof expected !== 'object' ||
    expected === null ||
    typeof actual !== 'object' ||
    actual === null
  ) {
    return false;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return false;
    return (expected as unknown[]).every((item) =>
      (actual as unknown[]).some((a) => partialMatch(a, item))
    );
  }
  return Object.entries(expected as Record<string, unknown>).every(([k, v]) =>
    partialMatch((actual as Record<string, unknown>)[k], v)
  );
}

// ── Public assertion helpers ──────────────────────────────────────────────────

/**
 * Assert that the agent run passed with no failures.
 *
 * @throws Error listing all failure messages if `result.pass` is false.
 */
export function assertAgentPassed(result: AgentRunResult): void {
  if (!result.pass) {
    throw new Error(
      `Agent run failed with ${result.failures.length} failure(s):\n` +
        result.failures.map((f) => `  • ${f}`).join('\n')
    );
  }
}

/**
 * Assert that the agent run failed (at least one failure).
 * Useful for negative tests that expect an error.
 *
 * @throws Error if `result.pass` is true.
 */
export function assertAgentFailed(result: AgentRunResult): void {
  if (result.pass) {
    throw new Error(
      'Expected agent run to fail, but it passed with no failures.'
    );
  }
}

/**
 * Assert that a named tool was called at least once.
 *
 * @throws Error if the tool was never called.
 */
export function assertToolCalled(result: AgentRunResult, tool: string): void {
  const found = result.calls.some((c) => c.tool === tool);
  if (!found) {
    const called = result.calls.map((c) => c.tool).join(', ');
    throw new Error(
      `Expected tool "${tool}" to be called, but it was not.\n` +
        `  Tools called: [${called}]`
    );
  }
}

/**
 * Assert that a named tool was NOT called during the run.
 *
 * @throws Error if the tool was called.
 */
export function assertToolNotCalled(
  result: AgentRunResult,
  tool: string
): void {
  const found = result.calls.some((c) => c.tool === tool);
  if (found) {
    throw new Error(
      `Expected tool "${tool}" NOT to be called, but it was called ` +
        `${result.calls.filter((c) => c.tool === tool).length} time(s).`
    );
  }
}

/**
 * Assert that a tool was called exactly `count` times.
 *
 * @throws Error if the actual call count differs.
 */
export function assertToolCallCount(
  result: AgentRunResult,
  tool: string,
  count: number
): void {
  const actual = result.calls.filter((c) => c.tool === tool).length;
  if (actual !== count) {
    throw new Error(
      `Expected tool "${tool}" to be called ${count} time(s), ` +
        `but it was called ${actual} time(s).`
    );
  }
}

/**
 * Assert that a tool was called with arguments matching the expected object
 * (partial match: actual args must contain all expected key/value pairs).
 *
 * If the tool was called multiple times, the assertion passes if ANY call
 * matches.
 *
 * @throws Error if the tool was never called or no call matches.
 */
export function assertToolCalledWith(
  result: AgentRunResult,
  tool: string,
  expectedArgs: Record<string, unknown>
): void {
  const calls = result.calls.filter((c) => c.tool === tool);
  if (calls.length === 0) {
    throw new Error(
      `Expected tool "${tool}" to be called, but it was not.`
    );
  }
  const anyMatch = calls.some((c) => partialMatch(c.args, expectedArgs));
  if (!anyMatch) {
    const actual = calls.map((c) => JSON.stringify(c.args)).join('\n    ');
    throw new Error(
      `Expected tool "${tool}" to be called with ` +
        `${JSON.stringify(expectedArgs)}, but actual args were:\n    ${actual}`
    );
  }
}

/**
 * Assert that the tool call sequence matches exactly.
 * The array must contain the tool name for every call in the correct order.
 *
 * @throws Error if the sequences differ.
 */
export function assertCallSequence(
  result: AgentRunResult,
  expectedTools: string[]
): void {
  const actual = result.calls.map((c) => c.tool);
  if (!deepEqual(actual, expectedTools)) {
    throw new Error(
      `Call sequence mismatch.\n` +
        `  Expected: [${expectedTools.join(', ')}]\n` +
        `  Actual:   [${actual.join(', ')}]`
    );
  }
}

/**
 * Assert that all elements of `subseq` appear in order somewhere in the
 * call history (not necessarily consecutively).
 *
 * @example
 * // passes if 'list_items' was called before 'get_item'
 * assertCallSubsequence(result, ['list_items', 'get_item']);
 *
 * @throws Error if the subsequence is not found.
 */
export function assertCallSubsequence(
  result: AgentRunResult,
  subseq: string[]
): void {
  const actual = result.calls.map((c) => c.tool);
  let subIdx = 0;
  for (const tool of actual) {
    if (tool === subseq[subIdx]) subIdx++;
    if (subIdx === subseq.length) return; // all found in order
  }
  throw new Error(
    `Call subsequence not found.\n` +
      `  Expected subsequence: [${subseq.join(', ')}]\n` +
      `  Actual calls:         [${actual.join(', ')}]`
  );
}

/**
 * Assert that the N-th call (1-based) was to the specified tool,
 * optionally with matching arguments (partial match).
 *
 * @throws Error if the call number is out of range or the tool/args differ.
 */
export function assertNthCall(
  result: AgentRunResult,
  n: number,
  tool: string,
  expectedArgs?: Record<string, unknown>
): void {
  if (n < 1) {
    throw new Error(`assertNthCall: call number must be ≥ 1, got ${n}`);
  }
  const call = result.calls[n - 1];
  if (!call) {
    throw new Error(
      `Expected at least ${n} call(s), but only ${result.calls.length} were made.`
    );
  }
  if (call.tool !== tool) {
    throw new Error(
      `Expected call #${n} to tool "${tool}", but was "${call.tool}".`
    );
  }
  if (expectedArgs !== undefined && !partialMatch(call.args, expectedArgs)) {
    throw new Error(
      `Call #${n} to "${tool}" had unexpected args.\n` +
        `  Expected (partial): ${JSON.stringify(expectedArgs)}\n` +
        `  Actual:             ${JSON.stringify(call.args)}`
    );
  }
}

/**
 * Assert that the agent context variable `key` equals `expected` (deep equal)
 * at the end of the run.
 *
 * @throws Error if the value does not match.
 */
export function assertContextValue(
  result: AgentRunResult,
  key: string,
  expected: unknown
): void {
  const actual = result.finalContext[key];
  if (!deepEqual(actual, expected)) {
    throw new Error(
      `Context variable "${key}" mismatch.\n` +
        `  Expected: ${JSON.stringify(expected)}\n` +
        `  Actual:   ${JSON.stringify(actual)}`
    );
  }
}

/**
 * Return all call records for a specific tool.
 * Returns an empty array if the tool was never called.
 */
export function getCallsForTool(
  result: AgentRunResult,
  tool: string
): AgentCallRecord[] {
  return result.calls.filter((c) => c.tool === tool);
}
