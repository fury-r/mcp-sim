/**
 * Tests for AgentTransport (error injection, latency, call counting)
 * and assertion helper functions.
 */

import { AgentTransport } from '../mock-agent/agentTransport';
import { MockAgent } from '../mock-agent/mockAgent';
import {
  assertAgentPassed,
  assertAgentFailed,
  assertToolCalled,
  assertToolNotCalled,
  assertToolCallCount,
  assertToolCalledWith,
  assertCallSequence,
  assertCallSubsequence,
  assertNthCall,
  assertContextValue,
  getCallsForTool,
} from '../mock-agent/assertions';
import type { McpTransport, McpToolCallResult } from '../transport/index';
import type { AgentRunResult } from '../mock-agent/schema';

// ── Transport helpers ─────────────────────────────────────────────────────────

function makeInner(
  responses: Record<string, McpToolCallResult> = {}
): McpTransport {
  return {
    callTool: jest.fn(async (name: string) => {
      if (name in responses) return responses[name];
      return { content: { ok: true } };
    }),
    close: jest.fn(async () => {}),
  };
}

// ── AgentTransport – error injection ─────────────────────────────────────────

describe('AgentTransport – error injection', () => {
  it('injects an error on every call when onCallNumbers is omitted', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner, {
      errors: [{ tool: 'my_tool', message: 'always fails' }],
    });

    await expect(
      transport.callTool('my_tool', {})
    ).rejects.toThrow('always fails');
  });

  it('injects error only on specified call numbers', async () => {
    const inner = makeInner({ my_tool: { content: { ok: true } } });
    const transport = new AgentTransport(inner, {
      errors: [{ tool: 'my_tool', message: 'first call fails', onCallNumbers: [1] }],
    });

    // first call should fail
    await expect(transport.callTool('my_tool', {})).rejects.toThrow(
      'first call fails'
    );
    // second call should succeed
    const result = await transport.callTool('my_tool', {});
    expect(result.content).toEqual({ ok: true });
  });

  it('does not inject error on non-matching call numbers', async () => {
    const inner = makeInner({ t: { content: { v: 1 } } });
    const transport = new AgentTransport(inner, {
      errors: [{ tool: 't', message: 'fail on 2 and 3', onCallNumbers: [2, 3] }],
    });

    // call 1: no error
    await expect(transport.callTool('t', {})).resolves.toBeDefined();
    // call 2: error
    await expect(transport.callTool('t', {})).rejects.toThrow('fail on 2 and 3');
    // call 3: error
    await expect(transport.callTool('t', {})).rejects.toThrow('fail on 2 and 3');
    // call 4: no error
    await expect(transport.callTool('t', {})).resolves.toBeDefined();
  });

  it('wildcard "*" tool matches all tools', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner, {
      errors: [{ tool: '*', message: 'server down' }],
    });

    await expect(transport.callTool('tool_a', {})).rejects.toThrow('server down');
    await expect(transport.callTool('tool_b', {})).rejects.toThrow('server down');
  });

  it('tool-specific error takes precedence over wildcard', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner, {
      errors: [
        { tool: 'special', message: 'specific error' },
        { tool: '*', message: 'generic error' },
      ],
    });

    await expect(transport.callTool('special', {})).rejects.toThrow(
      'specific error'
    );
    await expect(transport.callTool('other', {})).rejects.toThrow('generic error');
  });

  it('does not inject error for unrelated tools', async () => {
    const inner = makeInner({ unrelated: { content: { data: 'ok' } } });
    const transport = new AgentTransport(inner, {
      errors: [{ tool: 'some_tool', message: 'fails' }],
    });

    const result = await transport.callTool('unrelated', {});
    expect(result.content).toEqual({ data: 'ok' });
  });
});

// ── AgentTransport – latency simulation ──────────────────────────────────────

describe('AgentTransport – latency simulation', () => {
  it('adds at least fixedMs of latency to a matching tool', async () => {
    const inner = makeInner({ slow: { content: {} } });
    const transport = new AgentTransport(inner, {
      latencies: [{ tool: 'slow', fixedMs: 50 }],
    });

    const start = Date.now();
    await transport.callTool('slow', {});
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(40); // allow a little OS jitter
  });

  it('does not add latency to non-matching tools', async () => {
    const inner = makeInner({ fast: { content: {} } });
    const transport = new AgentTransport(inner, {
      latencies: [{ tool: 'slow_tool', fixedMs: 500 }],
    });

    const start = Date.now();
    await transport.callTool('fast', {});
    expect(Date.now() - start).toBeLessThan(200);
  });

  it('wildcard latency applies to all tools', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner, {
      latencies: [{ tool: '*', fixedMs: 50 }],
    });

    const start = Date.now();
    await transport.callTool('any_tool', {});
    expect(Date.now() - start).toBeGreaterThanOrEqual(40);
  });

  it('specific tool latency overrides wildcard', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner, {
      latencies: [
        { tool: 'special', fixedMs: 50 },
        { tool: '*', fixedMs: 500 },
      ],
    });

    const start = Date.now();
    await transport.callTool('special', {});
    expect(Date.now() - start).toBeLessThan(400); // should use 50ms, not 500ms
  });
});

// ── AgentTransport – call counting ───────────────────────────────────────────

describe('AgentTransport – call counting', () => {
  it('starts with count of 0 for all tools', () => {
    const transport = new AgentTransport(makeInner());
    expect(transport.getCallCount('any')).toBe(0);
  });

  it('increments count per tool independently', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner);

    await transport.callTool('a', {});
    await transport.callTool('a', {});
    await transport.callTool('b', {});

    expect(transport.getCallCount('a')).toBe(2);
    expect(transport.getCallCount('b')).toBe(1);
  });

  it('counts calls even when errors are injected', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner, {
      errors: [{ tool: 'fail', message: 'err' }],
    });

    try { await transport.callTool('fail', {}); } catch { /* expected */ }
    try { await transport.callTool('fail', {}); } catch { /* expected */ }

    expect(transport.getCallCount('fail')).toBe(2);
  });

  it('getAllCallCounts returns a snapshot of all tools', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner);

    await transport.callTool('x', {});
    await transport.callTool('y', {});
    await transport.callTool('x', {});

    expect(transport.getAllCallCounts()).toEqual({ x: 2, y: 1 });
  });

  it('resetCallCounts clears all counters', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner);

    await transport.callTool('t', {});
    transport.resetCallCounts();

    expect(transport.getCallCount('t')).toBe(0);
  });

  it('forwards close() to the inner transport', async () => {
    const inner = makeInner();
    const transport = new AgentTransport(inner);
    await transport.close();
    expect(inner.close).toHaveBeenCalledTimes(1);
  });
});

// ── AgentTransport – integration with MockAgent ───────────────────────────────

describe('AgentTransport – integration with MockAgent', () => {
  it('retrying agent succeeds after transient error injection', async () => {
    // Inner transport always returns success
    const inner = makeInner({ fragile: { content: { data: 'ok' } } });
    // Inject error only on first call
    const agentTransport = new AgentTransport(inner, {
      errors: [{ tool: 'fragile', message: 'transient', onCallNumbers: [1] }],
    });

    // Build a scripted agent that tries fragile, gets error, then succeeds on retry
    // (We simulate retry by calling twice manually in the scenario)
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 'fragile', args: {} }, // call 1 – injected error
        { tool: 'fragile', args: {} }, // call 2 – succeeds
      ],
    });

    const result = await agent.run(agentTransport);
    expect(result.calls[0].isError).toBe(true);
    expect(result.calls[1].isError).toBe(false);
    expect(agentTransport.getCallCount('fragile')).toBe(2);
  });
});

// ── Assertion helpers – assertAgentPassed / assertAgentFailed ────────────────

describe('assertion helpers – assertAgentPassed / assertAgentFailed', () => {
  function makeResult(pass: boolean, failures: string[] = []): AgentRunResult {
    return {
      pass,
      durationMs: 0,
      calls: [],
      failures,
      finalContext: {},
    };
  }

  it('assertAgentPassed does not throw on pass', () => {
    expect(() => assertAgentPassed(makeResult(true))).not.toThrow();
  });

  it('assertAgentPassed throws with failure messages on fail', () => {
    expect(() =>
      assertAgentPassed(makeResult(false, ['assertion A failed', 'assertion B failed']))
    ).toThrow(/assertion A failed/);
  });

  it('assertAgentFailed does not throw on fail', () => {
    expect(() => assertAgentFailed(makeResult(false))).not.toThrow();
  });

  it('assertAgentFailed throws when run passed', () => {
    expect(() => assertAgentFailed(makeResult(true))).toThrow(
      /Expected agent run to fail/
    );
  });
});

// ── Assertion helpers – call-level assertions ────────────────────────────────

function makeResultWithCalls(
  toolSequence: string[],
  argsList?: Record<string, unknown>[]
): AgentRunResult {
  return {
    pass: true,
    durationMs: 0,
    failures: [],
    finalContext: { myVar: 42 },
    calls: toolSequence.map((tool, i) => ({
      callNumber: i + 1,
      tool,
      args: argsList?.[i] ?? {},
      response: {},
      isError: false,
      durationMs: 0,
      timestamp: new Date().toISOString(),
      assertions: [],
    })),
  };
}

describe('assertion helpers – assertToolCalled', () => {
  it('does not throw when tool was called', () => {
    const r = makeResultWithCalls(['list', 'get']);
    expect(() => assertToolCalled(r, 'list')).not.toThrow();
  });

  it('throws when tool was not called', () => {
    const r = makeResultWithCalls(['list']);
    expect(() => assertToolCalled(r, 'delete')).toThrow(/delete/);
  });
});

describe('assertion helpers – assertToolNotCalled', () => {
  it('does not throw when tool was never called', () => {
    const r = makeResultWithCalls(['list']);
    expect(() => assertToolNotCalled(r, 'delete')).not.toThrow();
  });

  it('throws when tool was called', () => {
    const r = makeResultWithCalls(['delete']);
    expect(() => assertToolNotCalled(r, 'delete')).toThrow(/delete/);
  });
});

describe('assertion helpers – assertToolCallCount', () => {
  it('passes with exact call count', () => {
    const r = makeResultWithCalls(['get', 'get', 'get']);
    expect(() => assertToolCallCount(r, 'get', 3)).not.toThrow();
  });

  it('throws when count is wrong', () => {
    const r = makeResultWithCalls(['get', 'get']);
    expect(() => assertToolCallCount(r, 'get', 3)).toThrow(/2 time/);
  });

  it('passes with count of 0 when tool was never called', () => {
    const r = makeResultWithCalls(['list']);
    expect(() => assertToolCallCount(r, 'delete', 0)).not.toThrow();
  });
});

describe('assertion helpers – assertToolCalledWith', () => {
  it('passes when any call matches the expected args (partial)', () => {
    const r = makeResultWithCalls(
      ['get', 'get'],
      [{ id: 1, extra: 'ignore' }, { id: 2 }]
    );
    expect(() => assertToolCalledWith(r, 'get', { id: 1 })).not.toThrow();
  });

  it('throws when no call matches', () => {
    const r = makeResultWithCalls(['get'], [{ id: 99 }]);
    expect(() => assertToolCalledWith(r, 'get', { id: 1 })).toThrow(/99/);
  });

  it('throws when tool was never called', () => {
    const r = makeResultWithCalls(['list']);
    expect(() => assertToolCalledWith(r, 'get', { id: 1 })).toThrow(/get/);
  });
});

describe('assertion helpers – assertCallSequence', () => {
  it('passes when sequence matches exactly', () => {
    const r = makeResultWithCalls(['a', 'b', 'c']);
    expect(() => assertCallSequence(r, ['a', 'b', 'c'])).not.toThrow();
  });

  it('throws when tools differ', () => {
    const r = makeResultWithCalls(['a', 'b', 'c']);
    expect(() => assertCallSequence(r, ['a', 'c', 'b'])).toThrow(/sequence/);
  });

  it('throws when lengths differ', () => {
    const r = makeResultWithCalls(['a', 'b']);
    expect(() => assertCallSequence(r, ['a', 'b', 'c'])).toThrow(/sequence/);
  });
});

describe('assertion helpers – assertCallSubsequence', () => {
  it('passes when subseq appears in order', () => {
    const r = makeResultWithCalls(['init', 'list', 'get', 'done']);
    expect(() => assertCallSubsequence(r, ['list', 'get'])).not.toThrow();
  });

  it('passes for non-consecutive subsequence', () => {
    const r = makeResultWithCalls(['a', 'noise', 'b', 'more', 'c']);
    expect(() => assertCallSubsequence(r, ['a', 'c'])).not.toThrow();
  });

  it('throws when subseq is out of order', () => {
    const r = makeResultWithCalls(['b', 'a']);
    expect(() => assertCallSubsequence(r, ['a', 'b'])).toThrow(/subsequence/);
  });

  it('throws when a subsequence element is missing', () => {
    const r = makeResultWithCalls(['a', 'b']);
    expect(() => assertCallSubsequence(r, ['a', 'c'])).toThrow(/subsequence/);
  });
});

describe('assertion helpers – assertNthCall', () => {
  it('passes when Nth call is the expected tool', () => {
    const r = makeResultWithCalls(['first', 'second', 'third']);
    expect(() => assertNthCall(r, 2, 'second')).not.toThrow();
  });

  it('throws when Nth call is a different tool', () => {
    const r = makeResultWithCalls(['a', 'b']);
    expect(() => assertNthCall(r, 1, 'b')).toThrow(/call #1/);
  });

  it('throws when N exceeds total calls', () => {
    const r = makeResultWithCalls(['a']);
    expect(() => assertNthCall(r, 5, 'a')).toThrow(/5 call/);
  });

  it('passes with matching args', () => {
    const r = makeResultWithCalls(['get'], [{ id: 42 }]);
    expect(() => assertNthCall(r, 1, 'get', { id: 42 })).not.toThrow();
  });

  it('throws when args do not match', () => {
    const r = makeResultWithCalls(['get'], [{ id: 99 }]);
    expect(() => assertNthCall(r, 1, 'get', { id: 1 })).toThrow(/unexpected args/);
  });

  it('throws when call number < 1', () => {
    const r = makeResultWithCalls(['a']);
    expect(() => assertNthCall(r, 0, 'a')).toThrow(/≥ 1/);
  });
});

describe('assertion helpers – assertContextValue', () => {
  it('passes when context value matches', () => {
    const r = makeResultWithCalls([]);
    expect(() => assertContextValue(r, 'myVar', 42)).not.toThrow();
  });

  it('throws when value does not match', () => {
    const r = makeResultWithCalls([]);
    expect(() => assertContextValue(r, 'myVar', 999)).toThrow(/myVar/);
  });

  it('throws for missing context key', () => {
    const r = makeResultWithCalls([]);
    expect(() => assertContextValue(r, 'missing', 'x')).toThrow(/missing/);
  });
});

describe('assertion helpers – getCallsForTool', () => {
  it('returns all records for the given tool', () => {
    const r = makeResultWithCalls(['a', 'b', 'a', 'c']);
    expect(getCallsForTool(r, 'a')).toHaveLength(2);
    expect(getCallsForTool(r, 'b')).toHaveLength(1);
  });

  it('returns empty array when tool was not called', () => {
    const r = makeResultWithCalls(['a']);
    expect(getCallsForTool(r, 'x')).toHaveLength(0);
  });
});
