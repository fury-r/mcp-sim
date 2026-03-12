import { runScenario } from '../runner/runScenario';
import type { McpTransport, McpToolCallResult } from '../transport/index';
import type { Scenario } from '../scenario/schema';

/** Creates a simple mock transport that returns pre-defined responses */
function makeMockTransport(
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

const BASE_SCENARIO: Scenario = {
  version: '1',
  name: 'Test run',
  steps: [],
};

describe('runScenario – basic execution', () => {
  it('returns pass=true with no steps', async () => {
    const transport = makeMockTransport({});
    const result = await runScenario({ ...BASE_SCENARIO, steps: [] }, transport);
    expect(result.pass).toBe(true);
    expect(result.steps).toHaveLength(0);
  });

  it('calls the correct tool and returns pass for matched expectation', async () => {
    const transport = makeMockTransport({
      my_tool: { content: { status: 'ok', id: 42 } },
    });

    const scenario: Scenario = {
      ...BASE_SCENARIO,
      steps: [
        {
          name: 'call my_tool',
          tool: 'my_tool',
          input: {},
          expect: [{ strategy: 'partial', value: { status: 'ok' } }],
        },
      ],
    };

    const result = await runScenario(scenario, transport);
    expect(result.pass).toBe(true);
    expect(result.steps[0].pass).toBe(true);
    expect(transport.callTool).toHaveBeenCalledWith('my_tool', {}, 30000);
  });

  it('marks step failed when expectation does not match', async () => {
    const transport = makeMockTransport({
      my_tool: { content: { status: 'error' } },
    });

    const scenario: Scenario = {
      ...BASE_SCENARIO,
      steps: [
        {
          name: 'failing step',
          tool: 'my_tool',
          input: {},
          expect: [{ strategy: 'exact', value: { status: 'ok' } }],
        },
      ],
    };

    const result = await runScenario(scenario, transport);
    expect(result.pass).toBe(false);
    expect(result.steps[0].pass).toBe(false);
  });
});

describe('runScenario – variable interpolation', () => {
  it('interpolates vars in input', async () => {
    const transport = makeMockTransport({
      get_issue: { content: { id: 7, title: 'Bug' } },
    });

    const scenario: Scenario = {
      ...BASE_SCENARIO,
      vars: { issueId: '7' },
      steps: [
        {
          name: 'get issue',
          tool: 'get_issue',
          input: { id: '${vars.issueId}' },
        },
      ],
    };

    const result = await runScenario(scenario, transport);
    expect(result.pass).toBe(true);
    expect(transport.callTool).toHaveBeenCalledWith(
      'get_issue',
      { id: '7' },
      30000
    );
  });

  it('saves a value from the response for later steps', async () => {
    const transport = makeMockTransport({
      create: { content: { id: 99, title: 'New' } },
      fetch: { content: { id: 99, title: 'New', state: 'open' } },
    });

    const scenario: Scenario = {
      ...BASE_SCENARIO,
      steps: [
        {
          name: 'create',
          tool: 'create',
          input: {},
          save_as: { createdId: '/id' },
        },
        {
          name: 'fetch',
          tool: 'fetch',
          input: { id: '${vars.createdId}' },
          expect: [{ strategy: 'partial', value: { id: 99 } }],
        },
      ],
    };

    const result = await runScenario(scenario, transport);
    expect(result.pass).toBe(true);
    expect(transport.callTool).toHaveBeenNthCalledWith(2, 'fetch', { id: '99' }, 30000);
  });
});

describe('runScenario – retries', () => {
  it('retries on transport error and succeeds on second attempt', async () => {
    let calls = 0;
    const transport: McpTransport = {
      callTool: jest.fn(async () => {
        calls++;
        if (calls < 2) throw new Error('transient error');
        return { content: { ok: true } };
      }),
      close: jest.fn(async () => {}),
    };

    const scenario: Scenario = {
      ...BASE_SCENARIO,
      steps: [
        {
          name: 'retry step',
          tool: 'flaky_tool',
          input: {},
          retries: 2,
        },
      ],
    };

    const result = await runScenario(scenario, transport);
    expect(result.pass).toBe(true);
    expect(calls).toBe(2);
    expect(result.steps[0].retries).toBe(1);
  });

  it('fails after exhausting all retries', async () => {
    const transport: McpTransport = {
      callTool: jest.fn(async () => {
        throw new Error('always fails');
      }),
      close: jest.fn(async () => {}),
    };

    const scenario: Scenario = {
      ...BASE_SCENARIO,
      steps: [
        {
          name: 'always fails',
          tool: 'bad_tool',
          input: {},
          retries: 1,
        },
      ],
    };

    const result = await runScenario(scenario, transport);
    expect(result.pass).toBe(false);
    expect(result.steps[0].error).toContain('always fails');
  });
});

describe('runScenario – continues on step failure', () => {
  it('runs all steps even when one fails', async () => {
    const transport = makeMockTransport({
      tool_a: { content: null, isError: true },
      tool_b: { content: { ok: true } },
    });

    const scenario: Scenario = {
      ...BASE_SCENARIO,
      steps: [
        {
          name: 'step A',
          tool: 'tool_a',
          input: {},
          expect: [{ strategy: 'exact', value: { ok: true } }],
        },
        {
          name: 'step B',
          tool: 'tool_b',
          input: {},
          expect: [{ strategy: 'exact', value: { ok: true } }],
        },
      ],
    };

    const result = await runScenario(scenario, transport);
    expect(result.pass).toBe(false);
    expect(result.steps).toHaveLength(2);
    expect(result.steps[0].pass).toBe(false);
    expect(result.steps[1].pass).toBe(true);
  });
});
