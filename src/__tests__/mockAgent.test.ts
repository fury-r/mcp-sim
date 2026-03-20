/**
 * Tests for MockAgent – scripted and rule-based behavioural modes.
 */

import { MockAgent } from '../mock-agent/mockAgent';
import type { McpTransport, McpToolCallResult } from '../transport/index';
import type { BehaviorConfig } from '../mock-agent/schema';

// ── Test transport helpers ────────────────────────────────────────────────────

/** Build a transport that returns a fixed response for each named tool. */
function makeTransport(
  responses: Record<string, McpToolCallResult>
): McpTransport {
  return {
    callTool: jest.fn(async (name: string) => {
      if (name in responses) return responses[name];
      return { content: null, isError: true };
    }),
    close: jest.fn(async () => {}),
  };
}

/** Build a transport whose callTool always throws. */
function makeThrowingTransport(message = 'transport error'): McpTransport {
  return {
    callTool: jest.fn(async () => {
      throw new Error(message);
    }),
    close: jest.fn(async () => {}),
  };
}

// ── Scripted agent – basic execution ─────────────────────────────────────────

describe('MockAgent – scripted – basic execution', () => {
  it('returns pass=true with no actions', async () => {
    const agent = new MockAgent({ type: 'scripted', actions: [] });
    const transport = makeTransport({});
    const result = await agent.run(transport);
    expect(result.pass).toBe(true);
    expect(result.calls).toHaveLength(0);
    expect(result.failures).toHaveLength(0);
  });

  it('calls the correct tool and records the response', async () => {
    const transport = makeTransport({
      get_user: { content: { id: 1, name: 'Alice' } },
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [{ tool: 'get_user', args: { id: 1 } }],
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(true);
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].tool).toBe('get_user');
    expect(result.calls[0].response).toEqual({ id: 1, name: 'Alice' });
    expect(result.calls[0].isError).toBe(false);
  });

  it('executes multiple actions in order', async () => {
    const transport = makeTransport({
      tool_a: { content: { ok: true } },
      tool_b: { content: { done: true } },
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 'tool_a', args: {} },
        { tool: 'tool_b', args: {} },
      ],
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(true);
    expect(result.calls[0].tool).toBe('tool_a');
    expect(result.calls[1].tool).toBe('tool_b');
  });

  it('records call numbers starting at 1', async () => {
    const transport = makeTransport({ t: { content: {} } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [{ tool: 't', args: {} }, { tool: 't', args: {} }],
    });
    const result = await agent.run(transport);
    expect(result.calls[0].callNumber).toBe(1);
    expect(result.calls[1].callNumber).toBe(2);
  });

  it('records the action name when provided', async () => {
    const transport = makeTransport({ my_tool: { content: {} } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [{ name: 'step one', tool: 'my_tool', args: {} }],
    });
    const result = await agent.run(transport);
    expect(result.calls[0].name).toBe('step one');
  });

  it('captures transport errors without rejecting', async () => {
    const agent = new MockAgent({
      type: 'scripted',
      actions: [{ tool: 'bad', args: {} }],
    });
    const result = await agent.run(makeThrowingTransport('boom'));
    expect(result.pass).toBe(false);
    expect(result.calls[0].isError).toBe(true);
    expect(result.calls[0].response).toEqual({ error: 'boom' });
    expect(result.failures[0]).toContain('boom');
  });

  it('captures isError=true responses without rejecting', async () => {
    const transport = makeTransport({
      bad_tool: { content: 'not found', isError: true },
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [{ tool: 'bad_tool', args: {} }],
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(false);
    expect(result.calls[0].isError).toBe(true);
    expect(result.failures[0]).toContain('bad_tool');
  });

  it('continues executing remaining actions after an error', async () => {
    let callCount = 0;
    const mixedTransport: McpTransport = {
      callTool: jest.fn(async (name) => {
        callCount++;
        if (name === 'fail') throw new Error('oops');
        return { content: { ok: true } };
      }),
      close: jest.fn(async () => {}),
    };
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 'fail', args: {} },
        { tool: 'good', args: {} },
      ],
    });
    const result = await agent.run(mixedTransport);
    expect(callCount).toBe(2);
    expect(result.calls).toHaveLength(2);
    expect(result.calls[0].isError).toBe(true);
    expect(result.calls[1].isError).toBe(false);
  });
});

// ── Scripted agent – context interpolation ────────────────────────────────────

describe('MockAgent – scripted – context interpolation', () => {
  it('interpolates ${ctx.VAR} in string args', async () => {
    const transport = makeTransport({
      create: { content: { id: 42 } },
      fetch: { content: { id: 42, title: 'Hello' } },
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 'create', args: { title: 'Hello' }, saveAs: { newId: '/id' } },
        { tool: 'fetch', args: { id: '${ctx.newId}' } },
      ],
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(true);
    expect(transport.callTool).toHaveBeenNthCalledWith(
      2,
      'fetch',
      { id: '42' }
    );
  });

  it('interpolates ${ctx.VAR} in nested objects', async () => {
    const transport = makeTransport({
      seed: { content: { token: 'abc123' } },
      use: { content: { ok: true } },
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 'seed', args: {}, saveAs: { tok: '/token' } },
        { tool: 'use', args: { auth: { token: '${ctx.tok}' } } },
      ],
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(true);
    expect(transport.callTool).toHaveBeenNthCalledWith(
      2,
      'use',
      { auth: { token: 'abc123' } }
    );
  });

  it('interpolates ${ctx.VAR} in arrays', async () => {
    const transport = makeTransport({
      prep: { content: { name: 'Alice' } },
      call: { content: {} },
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 'prep', args: {}, saveAs: { n: '/name' } },
        { tool: 'call', args: { items: ['${ctx.n}', 'static'] } },
      ],
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(true);
    expect(transport.callTool).toHaveBeenNthCalledWith(
      2,
      'call',
      { items: ['Alice', 'static'] }
    );
  });

  it('throws on missing context variable', async () => {
    const transport = makeTransport({ tool: { content: {} } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [{ tool: 'tool', args: { id: '${ctx.missing}' } }],
    });
    const result = await agent.run(transport);
    // Error is captured, not thrown
    expect(result.pass).toBe(false);
    expect(result.calls[0].isError).toBe(true);
  });

  it('stores finalContext at end of run', async () => {
    const transport = makeTransport({
      get: { content: { id: 7, status: 'open' } },
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        {
          tool: 'get',
          args: {},
          saveAs: { itemId: '/id', itemStatus: '/status' },
        },
      ],
    });
    const result = await agent.run(transport);
    expect(result.finalContext).toEqual({ itemId: 7, itemStatus: 'open' });
  });

  it('removes context variable when pointer resolves to undefined', async () => {
    const transport = makeTransport({
      step1: { content: { id: 5 } },
      step2: { content: {} }, // no 'id' key
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 'step1', args: {}, saveAs: { myId: '/id' } },
        { tool: 'step2', args: {}, saveAs: { myId: '/id' } }, // pointer won't resolve
      ],
    });
    const result = await agent.run(transport);
    expect(result.finalContext.myId).toBeUndefined();
  });
});

// ── Scripted agent – response assertions ──────────────────────────────────────

describe('MockAgent – scripted – response assertions', () => {
  it('passes when all assertions hold', async () => {
    const transport = makeTransport({
      tool: { content: { status: 'ok', count: 5 } },
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        {
          tool: 'tool',
          args: {},
          assertResponse: [
            { pointer: '/status', op: 'eq', expected: 'ok' },
            { pointer: '/count', op: 'gt', expected: 0 },
          ],
        },
      ],
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(true);
    expect(result.calls[0].assertions).toHaveLength(2);
    expect(result.calls[0].assertions.every((a) => a.pass)).toBe(true);
  });

  it('fails when an assertion does not hold', async () => {
    const transport = makeTransport({
      tool: { content: { status: 'error' } },
    });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        {
          tool: 'tool',
          args: {},
          assertResponse: [{ pointer: '/status', op: 'eq', expected: 'ok' }],
        },
      ],
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(false);
    expect(result.failures[0]).toContain('eq failed');
  });

  it('neq – fails when values are equal', async () => {
    const t = makeTransport({ t: { content: { v: 'bad' } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 't', args: {}, assertResponse: [{ pointer: '/v', op: 'neq', expected: 'bad' }] },
      ],
    });
    expect((await agent.run(t)).pass).toBe(false);
  });

  it('neq – passes when values differ', async () => {
    const t = makeTransport({ t: { content: { v: 'good' } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 't', args: {}, assertResponse: [{ pointer: '/v', op: 'neq', expected: 'bad' }] },
      ],
    });
    expect((await agent.run(t)).pass).toBe(true);
  });

  it('lt – passes when value is less', async () => {
    const t = makeTransport({ t: { content: { n: 3 } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 't', args: {}, assertResponse: [{ pointer: '/n', op: 'lt', expected: 10 }] },
      ],
    });
    expect((await agent.run(t)).pass).toBe(true);
  });

  it('lt – fails when value is not less', async () => {
    const t = makeTransport({ t: { content: { n: 10 } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 't', args: {}, assertResponse: [{ pointer: '/n', op: 'lt', expected: 10 }] },
      ],
    });
    expect((await agent.run(t)).pass).toBe(false);
  });

  it('exists – passes when pointer resolves to a value', async () => {
    const t = makeTransport({ t: { content: { id: 0 } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [{ tool: 't', args: {}, assertResponse: [{ pointer: '/id', op: 'exists' }] }],
    });
    expect((await agent.run(t)).pass).toBe(true);
  });

  it('exists – fails when pointer is missing', async () => {
    const t = makeTransport({ t: { content: {} } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [{ tool: 't', args: {}, assertResponse: [{ pointer: '/id', op: 'exists' }] }],
    });
    expect((await agent.run(t)).pass).toBe(false);
  });

  it('not_exists – passes when pointer is absent', async () => {
    const t = makeTransport({ t: { content: {} } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [{ tool: 't', args: {}, assertResponse: [{ pointer: '/err', op: 'not_exists' }] }],
    });
    expect((await agent.run(t)).pass).toBe(true);
  });

  it('contains – string substring', async () => {
    const t = makeTransport({ t: { content: { msg: 'hello world' } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 't', args: {}, assertResponse: [{ pointer: '/msg', op: 'contains', expected: 'world' }] },
      ],
    });
    expect((await agent.run(t)).pass).toBe(true);
  });

  it('contains – array element', async () => {
    const t = makeTransport({ t: { content: { items: [1, 2, 3] } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 't', args: {}, assertResponse: [{ pointer: '/items', op: 'contains', expected: 2 }] },
      ],
    });
    expect((await agent.run(t)).pass).toBe(true);
  });

  it('contains – object subset', async () => {
    const t = makeTransport({ t: { content: { id: 1, name: 'Alice', role: 'admin' } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        {
          tool: 't',
          args: {},
          assertResponse: [{ pointer: '/', op: 'contains', expected: { name: 'Alice' } }],
        },
      ],
    });
    expect((await agent.run(t)).pass).toBe(true);
  });

  it('regex – passes when pattern matches', async () => {
    const t = makeTransport({ t: { content: { msg: 'error: code 404' } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 't', args: {}, assertResponse: [{ pointer: '/msg', op: 'regex', expected: 'code \\d+' }] },
      ],
    });
    expect((await agent.run(t)).pass).toBe(true);
  });

  it('regex – fails when pattern does not match', async () => {
    const t = makeTransport({ t: { content: { msg: 'all good' } } });
    const agent = new MockAgent({
      type: 'scripted',
      actions: [
        { tool: 't', args: {}, assertResponse: [{ pointer: '/msg', op: 'regex', expected: '^error' }] },
      ],
    });
    expect((await agent.run(t)).pass).toBe(false);
  });
});

// ── Rule-based agent ──────────────────────────────────────────────────────────

describe('MockAgent – rule-based – basic flow', () => {
  it('returns pass=true with no initial actions and no rules', async () => {
    const agent = new MockAgent({ type: 'rule-based', rules: [] });
    const result = await agent.run(makeTransport({}));
    expect(result.pass).toBe(true);
    expect(result.calls).toHaveLength(0);
  });

  it('executes initial actions before evaluating rules', async () => {
    const transport = makeTransport({
      seed: { content: { ready: true } },
    });
    const agent = new MockAgent({
      type: 'rule-based',
      initialActions: [{ tool: 'seed', args: {} }],
      rules: [],
    });
    const result = await agent.run(transport);
    expect(result.calls[0].tool).toBe('seed');
  });

  it('fires a rule when all conditions match', async () => {
    const transport = makeTransport({
      list: { content: { id: 10 } },
      get: { content: { id: 10, name: 'Widget' } },
    });
    const agent = new MockAgent({
      type: 'rule-based',
      initialActions: [
        { tool: 'list', args: {}, saveAs: { itemId: '/id' } },
      ],
      rules: [
        {
          name: 'fetch item',
          when: [{ variable: 'itemId', op: 'exists' }],
          then: { tool: 'get', args: { id: '${ctx.itemId}' } },
          maxFires: 1,
        },
      ],
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(true);
    expect(result.calls).toHaveLength(2);
    expect(result.calls[1].tool).toBe('get');
    expect(transport.callTool).toHaveBeenNthCalledWith(2, 'get', { id: '10' });
  });

  it('does not fire a rule when condition is not met', async () => {
    const transport = makeTransport({ list: { content: {} } });
    const agent = new MockAgent({
      type: 'rule-based',
      initialActions: [{ tool: 'list', args: {} }],
      rules: [
        {
          name: 'never fires',
          when: [{ variable: 'nonexistent', op: 'exists' }],
          then: { tool: 'should_not_call', args: {} },
        },
      ],
    });
    const result = await agent.run(transport);
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].tool).toBe('list');
  });

  it('respects maxFires limit per rule', async () => {
    let callCount = 0;
    const transport: McpTransport = {
      callTool: jest.fn(async () => {
        callCount++;
        return { content: { id: callCount } };
      }),
      close: jest.fn(async () => {}),
    };
    const agent = new MockAgent({
      type: 'rule-based',
      initialActions: [
        { tool: 'seed', args: {}, saveAs: { trigger: '/id' } },
      ],
      rules: [
        {
          name: 'fire twice',
          when: [{ variable: 'trigger', op: 'exists' }],
          then: { tool: 'fire', args: {}, saveAs: { trigger: '/id' } },
          maxFires: 2,
        },
      ],
    });
    const result = await agent.run(transport);
    // seed(1) + fire(2) + fire(3) → rule exhausted
    expect(result.calls).toHaveLength(3);
    expect(result.calls.filter((c) => c.tool === 'fire')).toHaveLength(2);
  });

  it('stops when no rules fire', async () => {
    const transport = makeTransport({
      seed: { content: { count: 0 } },
      loop: { content: { count: 0 } },
    });
    const agent = new MockAgent({
      type: 'rule-based',
      initialActions: [
        { tool: 'seed', args: {}, saveAs: { count: '/count' } },
      ],
      rules: [
        {
          name: 'only if count > 0',
          when: [{ variable: 'count', op: 'gt', value: 0 }],
          then: { tool: 'loop', args: {} },
        },
      ],
    });
    const result = await agent.run(transport);
    expect(result.calls).toHaveLength(1); // only seed
  });

  it('enforces maxIterations guard against infinite loops', async () => {
    const transport: McpTransport = {
      callTool: jest.fn(async () => ({ content: { always: true } })),
      close: jest.fn(async () => {}),
    };
    const agent = new MockAgent({
      type: 'rule-based',
      initialActions: [
        { tool: 'seed', args: {}, saveAs: { go: '/always' } },
      ],
      rules: [
        {
          name: 'infinite',
          // never clears ctx.go, so this fires forever
          when: [{ variable: 'go', op: 'exists' }],
          then: { tool: 'loop', args: {}, saveAs: { go: '/always' } },
        },
      ],
      maxIterations: 5,
    });
    const result = await agent.run(transport);
    expect(result.pass).toBe(false);
    expect(result.failures.some((f) => f.includes('maxIterations'))).toBe(true);
    // seed + 5 loop iterations
    expect(result.calls.length).toBe(6);
  });
});

describe('MockAgent – rule-based – multi-condition rules', () => {
  it('fires only when ALL conditions are true', async () => {
    const transport = makeTransport({
      prepare: { content: { a: 1, b: 2 } },
      action: { content: {} },
    });
    const agent = new MockAgent({
      type: 'rule-based',
      initialActions: [
        {
          tool: 'prepare',
          args: {},
          saveAs: { varA: '/a', varB: '/b' },
        },
      ],
      rules: [
        {
          name: 'both set',
          when: [
            { variable: 'varA', op: 'exists' },
            { variable: 'varB', op: 'exists' },
          ],
          then: { tool: 'action', args: {} },
          maxFires: 1,
        },
      ],
    });
    const result = await agent.run(transport);
    expect(result.calls).toHaveLength(2);
    expect(result.calls[1].tool).toBe('action');
  });

  it('does not fire when only one of two conditions is true', async () => {
    const transport = makeTransport({
      partial: { content: { a: 1 } }, // only 'a', no 'b'
    });
    const agent = new MockAgent({
      type: 'rule-based',
      initialActions: [
        { tool: 'partial', args: {}, saveAs: { varA: '/a' } },
      ],
      rules: [
        {
          name: 'needs both',
          when: [
            { variable: 'varA', op: 'exists' },
            { variable: 'varB', op: 'exists' }, // not set
          ],
          then: { tool: 'should_not_fire', args: {} },
        },
      ],
    });
    const result = await agent.run(transport);
    expect(result.calls).toHaveLength(1); // only initial action
  });
});

describe('MockAgent – rule-based – condition operators', () => {
  async function runWithCtx(
    ctxSetup: Record<string, unknown>,
    op: string,
    value: unknown
  ): Promise<boolean> {
    const config: BehaviorConfig = {
      type: 'rule-based',
      initialActions: [
        {
          tool: 'seed',
          args: {},
          saveAs: Object.fromEntries(
            Object.keys(ctxSetup).map((k) => [k, `/${k}`])
          ),
        },
      ],
      rules: [
        {
          name: 'test-rule',
          when: [{ variable: Object.keys(ctxSetup)[0], op: op as never, value }],
          then: { tool: 'fired', args: {} },
          maxFires: 1,
        },
      ],
    };

    const transport: McpTransport = {
      callTool: jest.fn(async (name) => {
        if (name === 'seed') return { content: ctxSetup };
        return { content: {} };
      }),
      close: jest.fn(async () => {}),
    };

    const agent = new MockAgent(config);
    const result = await agent.run(transport);
    return result.calls.some((c) => c.tool === 'fired');
  }

  it('eq condition fires when equal', async () => {
    expect(await runWithCtx({ x: 'hello' }, 'eq', 'hello')).toBe(true);
  });

  it('eq condition does not fire when not equal', async () => {
    expect(await runWithCtx({ x: 'hello' }, 'eq', 'world')).toBe(false);
  });

  it('neq condition fires when not equal', async () => {
    expect(await runWithCtx({ x: 'a' }, 'neq', 'b')).toBe(true);
  });

  it('gt condition fires when value is greater', async () => {
    expect(await runWithCtx({ n: 10 }, 'gt', 5)).toBe(true);
  });

  it('lt condition fires when value is less', async () => {
    expect(await runWithCtx({ n: 2 }, 'lt', 5)).toBe(true);
  });

  it('contains condition fires for substring', async () => {
    expect(await runWithCtx({ s: 'hello world' }, 'contains', 'world')).toBe(true);
  });

  it('regex condition fires when pattern matches', async () => {
    expect(await runWithCtx({ s: 'abc123' }, 'regex', '\\d+')).toBe(true);
  });

  it('not_exists fires when variable is absent from context', async () => {
    const transport = makeTransport({ seed: { content: {} } });
    const agent = new MockAgent({
      type: 'rule-based',
      initialActions: [{ tool: 'seed', args: {} }],
      rules: [
        {
          name: 'not set',
          when: [{ variable: 'missing', op: 'not_exists' }],
          then: { tool: 'fired', args: {} },
          maxFires: 1,
        },
      ],
    });
    const result = await agent.run(transport);
    expect(result.calls.some((c) => c.tool === 'fired')).toBe(true);
  });
});
